/* Globe 3D <-> carte plate (three.js r149).
   Un seul maillage : chaque sommet connaît sa longitude/latitude et le shader
   le place soit sur la sphère, soit sur le planisphère (uMorph 0 -> 1). */
window.Globe = (() => {
  'use strict';
  const PI = Math.PI, TAU = PI * 2, D2R = PI / 180, HALF = Math.tan(15 * D2R);
  const TW = 4096, TH = 2048;
  const COL = { ocean: '#0a111b', land: '#1a2431', border: '#2d3a4c', grat: 'rgba(150,180,220,0.07)' };
  const wrap180 = a => ((a + 540) % 360 + 360) % 360 - 180;
  const wrapPi = a => { a = (a + PI) % TAU; if (a < 0) a += TAU; return a - PI; };
  const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const localMorph = (m, rel) => { const x = clamp(m * 1.6 - Math.abs(rel) / PI * 0.6, 0, 1); return x * x * (3 - 2 * x); };

  let renderer, scene, camera, canvas, overlay, tip;
  let earthU, atmoU, ptsU, ptsGeo, hl, pc, tex, ctx, paths = [];
  const DEF_COLOR = '#ff7a52';
  let mode = 'earth', space = null, fading = false;
  let W = 1, H = 1, dirty = true, last = 0;
  const cur = { lon: -30, lat: 25, zoom: 0.45, x: 0, y: 0 };
  const tgt = { lon: -30, lat: 25, zoom: 1, x: 0, y: 0 };
  let morph = 0, mFrom = 0, mTo = 0, mStart = 0, mAnim = false;
  const MORPH_MS = 1700;
  let auto = false, lastTouch = 0, drag = null, vel = { lon: 0, lat: 0 };
  let labels = [], hover = null, data = null, pLon, pLat, onMorph = () => {};
  let U = { lon0: 0, lat0: 0, latF: 0 };

  const GLSL_PLACE = `
    #define PI 3.141592653589793
    uniform float uMorph; uniform float uLon0; uniform float uLat0; uniform float uLatF;
    vec3 placeLL(float rel, float lat, float r, out float facing, out float m) {
      m = clamp(uMorph * 1.6 - abs(rel) / PI * 0.6, 0.0, 1.0); m = m * m * (3.0 - 2.0 * m);
      vec3 s = vec3(cos(lat) * sin(rel), sin(lat), cos(lat) * cos(rel)) * r;
      float c = cos(uLat0), sn = sin(uLat0);
      s = vec3(s.x, s.y * c - s.z * sn, s.y * sn + s.z * c);
      vec3 f = vec3(rel, lat - uLatF, (r - 1.0) * 0.5);
      facing = mix(s.z / r, 1.0, m);
      return mix(s, f, m);
    }`;

  function init(cv, ov, tp, world, dc) {
    canvas = cv; overlay = ov; tip = tp; data = dc;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(0x06080c, 1);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 0.01, 300);

    // --- texture de la Terre dessinée à la main (canvas équirectangulaire)
    const c2 = document.createElement('canvas'); c2.width = TW; c2.height = TH; ctx = c2.getContext('2d');
    const feats = topojson.feature(world, world.objects.countries).features;
    paths = feats.map(f => {
      const p = new Path2D(), g = f.geometry; if (!g) return p;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      for (const poly of polys) for (const ring of poly) {
        ring.forEach(([lo, la], i) => { const x = (lo + 180) / 360 * TW, y = (90 - la) / 180 * TH; i ? p.lineTo(x, y) : p.moveTo(x, y); });
        p.closePath();
      }
      return p;
    });
    tex = new THREE.CanvasTexture(c2);
    tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    paint(null);

    // --- Terre
    earthU = { uMorph: { value: 0 }, uLon0: { value: 0 }, uLat0: { value: 0 }, uLatF: { value: 0 }, uTex: { value: tex } };
    const earth = new THREE.Mesh(new THREE.PlaneGeometry(TAU, PI, 256, 128), new THREE.ShaderMaterial({
      uniforms: earthU, side: THREE.DoubleSide,
      vertexShader: GLSL_PLACE + `
        varying vec2 vUv; varying float vShade; varying float vRim;
        void main() {
          float facing, m;
          vec3 p = placeLL(position.x, position.y, 1.0, facing, m);
          vUv = vec2(uv.x + uLon0 / (2.0 * PI), uv.y);
          float f = max(facing, 0.0);
          vShade = mix(0.45 + 0.55 * pow(f, 0.7), 1.0, m);
          vRim = pow(1.0 - f, 3.0) * (1.0 - m);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec2 vUv; varying float vShade; varying float vRim;
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb * vShade + vec3(0.25, 0.45, 0.75) * vRim * 0.55;
          gl_FragColor = vec4(c, 1.0);
        }`
    }));
    scene.add(earth);

    // --- halo atmosphérique (disparaît en mode carte)
    atmoU = { uA: { value: 1 } };
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.16, 64, 32), new THREE.ShaderMaterial({
      uniforms: atmoU, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vec3 n = normalize(normalMatrix * normal); vD = -dot(n, normalize(-mv.xyz)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uA; varying float vD; void main(){ float a = smoothstep(0.0, 0.6, vD); gl_FragColor = vec4(vec3(0.35,0.6,1.0), a * a * 0.55 * uA); }`
    })));

    // --- étoiles
    const sp = [], rnd = mulberry(7);
    for (let i = 0; i < 1400; i++) { const u = rnd() * 2 - 1, t = rnd() * TAU, r = Math.sqrt(1 - u * u); sp.push(r * Math.cos(t) * 80, u * 80, r * Math.sin(t) * 80 - 20); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8090a8, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false })));

    // --- data centers
    const n = dc.n, ll = new Float32Array(n * 2); hl = new Float32Array(n).fill(1);
    pLon = new Float32Array(n); pLat = new Float32Array(n);
    for (let i = 0; i < n; i++) { pLon[i] = dc.lon[i] * D2R; pLat[i] = dc.lat[i] * D2R; ll[i * 2] = pLon[i]; ll[i * 2 + 1] = pLat[i]; }
    ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    ptsGeo.setAttribute('ll', new THREE.BufferAttribute(ll, 2));
    ptsGeo.setAttribute('hl', new THREE.BufferAttribute(hl, 1));
    pc = new Float32Array(n * 3);
    ptsGeo.setAttribute('pc', new THREE.BufferAttribute(pc, 3));
    setPointColor(DEF_COLOR);
    ptsU = { uMorph: earthU.uMorph, uLon0: earthU.uLon0, uLat0: earthU.uLat0, uLatF: earthU.uLatF,
      uSize: { value: 5 }, uPix: { value: 1 }, uDim: { value: 1 }, uScale: { value: 1 } };
    const pts = new THREE.Points(ptsGeo, new THREE.ShaderMaterial({
      uniforms: ptsU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: GLSL_PLACE + `
        attribute vec2 ll; attribute float hl; attribute vec3 pc;
        uniform float uSize; uniform float uPix; uniform float uDim; uniform float uScale;
        varying float vA; varying vec3 vC;
        void main() {
          float rel = mod(ll.x - uLon0 + PI, 2.0 * PI) - PI;
          float facing, m;
          vec3 p = placeLL(rel, ll.y, 1.004, facing, m);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float k = clamp(pow(4.5 / -mv.z, 0.55), 0.75, 2.3);
          gl_PointSize = uSize * uPix * uScale * k * mix(0.8, 1.15, hl);
          vA = smoothstep(0.0, 0.22, facing) * mix(uDim, 1.0, hl);
          vC = pc;
          if (vA < 0.004) gl_PointSize = 0.0;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          float glow = smoothstep(0.5, 0.0, r), core = smoothstep(0.17, 0.0, r);
          vec3 c = mix(vC, vec3(1.0, 0.94, 0.88), core * 0.75);
          gl_FragColor = vec4(c, (glow * 0.5 + core * 0.65) * vA);
        }`
    }));
    pts.frustumCulled = false;
    scene.add(pts);

    world0 = world;
    resize();
    addEventListener('resize', resize);
    bindPointer();
    requestAnimationFrame(frame);
    // la scène spatiale (1 M de satellites) est préparée en tâche de fond
    setTimeout(() => ensureSpace(), 1500);
  }
  let world0 = null;
  function ensureSpace() { if (!space && window.SpaceScene) space = window.SpaceScene(world0, data); return space; }

  function setPointColor(c) {
    const col = new THREE.Color(), fixed = typeof c === 'string' ? new THREE.Color(c) : null;
    for (let i = 0; i < data.n; i++) { const v = fixed || col.set(c(i)); pc[i * 3] = v.r; pc[i * 3 + 1] = v.g; pc[i * 3 + 2] = v.b; }
    if (ptsGeo) ptsGeo.attributes.pc.needsUpdate = true;
    dirty = true;
  }

  // bascule Terre des data centers <-> Terre orbitale, avec un fondu au noir
  function setMode(m) {
    if (m === 'space') ensureSpace();
    if (m === mode && !fading) return;
    fading = true;
    canvas.style.opacity = 0; overlay.style.opacity = 0; tip.hidden = true;
    setTimeout(() => {
      mode = m; fading = false; dirty = true;
      if (m === 'space') space.deploy(performance.now());
      canvas.style.opacity = 1; overlay.style.opacity = 1;
    }, 450);
  }

  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function paint(fill) {
    ctx.fillStyle = COL.ocean; ctx.fillRect(0, 0, TW, TH);
    ctx.strokeStyle = COL.grat; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let lo = -180; lo <= 180; lo += 30) { const x = (lo + 180) / 360 * TW; ctx.moveTo(x, 0); ctx.lineTo(x, TH); }
    for (let la = -60; la <= 60; la += 30) { const y = (90 - la) / 180 * TH; ctx.moveTo(0, y); ctx.lineTo(TW, y); }
    ctx.stroke();
    paths.forEach((p, i) => { ctx.fillStyle = (fill && fill(i)) || COL.land; ctx.fill(p, 'evenodd'); });
    ctx.strokeStyle = COL.border; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    paths.forEach(p => ctx.stroke(p));
    tex.needsUpdate = true; dirty = true;
  }

  function resize() {
    W = innerWidth; H = innerHeight;
    const pr = Math.min(devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
    ptsU.uPix.value = pr * clamp(Math.min(W, H) / 900, 0.7, 1.3);
    camera.aspect = W / H; dirty = true;
  }

  // distance caméra : globe ou planisphère qui tient dans la zone libre de l'écran
  function camDist(z, x) {
    const aspect = W / H;
    const g = (1 + 4 / z) * Math.max(1, 0.95 / aspect);
    const fw = clamp(1 - 2 * Math.abs(x), 0.4, 1);
    const f = Math.max(TAU / (2 * HALF * aspect * fw), PI * 1.08 / (2 * HALF)) / z;
    return g + (f - g) * morph;
  }

  function apply() {
    U.lon0 = cur.lon * D2R; U.lat0 = cur.lat * D2R;
    U.latF = U.lat0 * clamp((cur.zoom - 1) / 1.5, 0, 1);
    earthU.uMorph.value = morph; earthU.uLon0.value = U.lon0; earthU.uLat0.value = U.lat0; earthU.uLatF.value = U.latF;
    atmoU.uA.value = Math.pow(1 - morph, 2);
    camera.position.set(0, 0, camDist(cur.zoom, cur.x));
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(W, H, -cur.x * W, cur.y * H, W, H);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    if (mode === 'space' && space) {
      space.update(dt, t, W, H, renderer.getPixelRatio(), !drag && t - lastTouch > 3000);
      renderer.render(space.scene, space.camera);
      return;
    }
    let moving = false;
    if (mAnim) {
      const p = clamp((t - mStart) / MORPH_MS, 0, 1);
      morph = mFrom + (mTo - mFrom) * easeIO(p);
      if (p >= 1) { mAnim = false; morph = mTo; }
      moving = true;
    }
    if (!drag && (Math.abs(vel.lon) > 0.002 || Math.abs(vel.lat) > 0.002)) {
      tgt.lon = cur.lon = wrap180(cur.lon + vel.lon); tgt.lat = cur.lat = clamp(cur.lat + vel.lat, -75, 80);
      vel.lon *= 0.93; vel.lat *= 0.93; moving = true;
    }
    if (auto && !drag && t - lastTouch > 3000) { tgt.lon = wrap180(tgt.lon + dt * 3.5); moving = true; }
    const k = 1 - Math.exp(-dt * 2.6);
    const dl = wrap180(tgt.lon - cur.lon), da = tgt.lat - cur.lat;
    const dz = Math.log(tgt.zoom / cur.zoom), dx = tgt.x - cur.x, dy = tgt.y - cur.y;
    if (Math.abs(dl) + Math.abs(da) + Math.abs(dz) * 10 + Math.abs(dx) * 100 + Math.abs(dy) * 100 > 0.01) {
      cur.lon = wrap180(cur.lon + dl * k); cur.lat += da * k; cur.zoom *= Math.exp(dz * k); cur.x += dx * k; cur.y += dy * k;
      moving = true;
    }
    if (!moving && !dirty) return;
    dirty = false;
    apply();
    renderer.render(scene, camera);
    placeLabels();
    if (hover) pick();
  }

  // même calcul que le shader, côté JS (étiquettes, survol)
  const v3 = new THREE.Vector3();
  function project(lonR, latR, r) {
    const rel = wrapPi(lonR - U.lon0), m = localMorph(morph, rel);
    const cl = Math.cos(latR), sx = cl * Math.sin(rel) * r, sy0 = Math.sin(latR) * r, sz0 = cl * Math.cos(rel) * r;
    const c = Math.cos(U.lat0), s = Math.sin(U.lat0), sy = sy0 * c - sz0 * s, sz = sy0 * s + sz0 * c;
    v3.set(sx + (rel - sx) * m, sy + (latR - U.latF - sy) * m, sz + ((r - 1) * 0.5 - sz) * m).project(camera);
    return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, facing: sz / r + (1 - sz / r) * m };
  }

  function setLabels(list) {
    overlay.textContent = '';
    labels = (list || []).map(l => {
      const el = document.createElement('div'), t = document.createElement('div');
      const left = l.side === 'l', dx = l.dx ?? (left ? -6 : 6), dy = l.dy ?? 0, len = Math.hypot(dx, dy);
      el.className = 'glabel' + (left ? ' l' : '');
      if (l.color) el.style.setProperty('--c', l.color);
      el.style.setProperty('--dx', dx + 'px'); el.style.setProperty('--dy', dy + 'px');
      if (len > 16) {
        const ln = document.createElement('i'); ln.className = 'ln';
        ln.style.width = (len - 4) + 'px'; ln.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`; el.append(ln);
      }
      t.className = 't';
      const b = document.createElement('b'); b.textContent = l.text; t.append(b);
      if (l.sub) { const s = document.createElement('span'); s.textContent = l.sub; t.append(s); }
      el.append(t); overlay.append(el);
      return { lon: l.lon * D2R, lat: l.lat * D2R, el };
    });
    dirty = true;
  }
  function placeLabels() {
    for (const l of labels) {
      const p = project(l.lon, l.lat, 1.004);
      const o = clamp((p.facing - 0.12) * 5, 0, 1);
      l.el.style.opacity = o;
      l.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
    }
  }

  function pick() {
    let best = -1, bd = 14 * 14;
    for (let i = 0; i < data.n; i++) {
      const p = project(pLon[i], pLat[i], 1.004);
      if (p.facing < 0.2) continue;
      const dx = p.x - hover.x, dy = p.y - hover.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) { tip.hidden = true; return; }
    const c = data.countries[data.c[best]];
    tip.textContent = data.label[best] || 'Data center';
    const s = document.createElement('span'); s.textContent = c ? (window.countryName ? window.countryName(c) : c.name) : ''; tip.append(s);
    tip.hidden = false;
    tip.style.transform = `translate(${Math.min(hover.x + 14, W - 280)}px,${hover.y + 14}px)`;
  }

  function degPerPx() {
    const d = camera.position.z, g = 2 * HALF * Math.max(d - 1, 0.05) / H, f = 2 * HALF * d / H;
    return (g + (f - g) * morph) / D2R;
  }

  function bindPointer() {
    canvas.addEventListener('pointerdown', e => {
      drag = { x: e.clientX, y: e.clientY }; vel.lon = vel.lat = 0; lastTouch = performance.now();
      canvas.setPointerCapture(e.pointerId); tip.hidden = true; hover = null; canvas.classList.add('grab');
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) { if (e.pointerType === 'mouse' && mode === 'earth') { hover = { x: e.clientX, y: e.clientY }; pick(); } return; }
      const k = degPerPx(), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (mode === 'space') { space.drag(dx, dy); lastTouch = performance.now(); return; }
      vel.lon = -dx * k; vel.lat = dy * k;
      tgt.lon = cur.lon = wrap180(cur.lon + vel.lon); tgt.lat = cur.lat = clamp(cur.lat + vel.lat, -75, 80);
      lastTouch = performance.now(); dirty = true;
    });
    const end = () => { drag = null; canvas.classList.remove('grab'); };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; });
    canvas.addEventListener('dblclick', () => zoomBy(1.6));
  }

  function setMorph(v) {
    v = v ? 1 : 0; if (v === mTo && (mAnim || morph === v)) return;
    mFrom = morph; mTo = v; mStart = performance.now(); mAnim = true; onMorph(v);
  }
  function zoomBy(f) { if (mode === 'space') { space.zoom(f); return; } tgt.zoom = clamp(tgt.zoom * f, 0.7, 16); lastTouch = performance.now(); }

  return {
    init, paint, setLabels, setMorph, zoomBy,
    toggleMorph: () => setMorph(mTo ? 0 : 1),
    isFlat: () => mTo === 1,
    view(v) { Object.assign(tgt, v); tgt.lon = wrap180(tgt.lon); vel.lon = vel.lat = 0; },
    autoRotate(b) { auto = b; },
    nudge(dl, da) { tgt.lon = wrap180(tgt.lon + dl); tgt.lat = clamp(tgt.lat + da, -75, 80); vel.lon = vel.lat = 0; lastTouch = performance.now(); },
    highlight(fn, dim) {
      for (let i = 0; i < data.n; i++) hl[i] = fn ? (fn(i) ? 1 : 0) : 1;
      ptsGeo.attributes.hl.needsUpdate = true; ptsU.uDim.value = fn ? (dim ?? 0.22) : 1; dirty = true;
    },
    setPointColor, setMode,
    pointSize(s) { ptsU.uScale.value = s; dirty = true; },
    spaceX(x) { ensureSpace(); space.setX(x); },
    satellitesShown: () => space ? space.revealed() : 0,
    mode: () => mode,
    onMorph(cb) { onMorph = cb; },
    colors: COL
  };
})();
