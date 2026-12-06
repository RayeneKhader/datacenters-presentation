/* « L'autre Terre » : la Terre vue de l'espace, éclairée par le Soleil,
   avec 1 000 000 de satellites-data centers (projet Starmind de SpaceX) en orbite.
   Les orbites sont calculées dans le shader : un seul appel de dessin pour le million. */
window.SpaceScene = (world, dc) => {
  'use strict';
  const PI = Math.PI, TAU = PI * 2, D2R = PI / 180;
  const N = 1000000;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 500);
  const sun = new THREE.Vector3(1, 0.22, 0.32).normalize();
  const sunAz = Math.atan2(sun.x, sun.z);
  const rnd = (a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; })(42);

  // ---------- textures : jour (continents) et nuit (les data centers d'aujourd'hui)
  const TW = 2048, TH = 1024;
  const feats = topojson.feature(world, world.objects.countries).features;
  const land = new Path2D();
  for (const f of feats) {
    const g = f.geometry; if (!g) continue;
    for (const poly of (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)) for (const ring of poly) {
      ring.forEach(([lo, la], i) => { const x = (lo + 180) / 360 * TW, y = (90 - la) / 180 * TH; i ? land.lineTo(x, y) : land.moveTo(x, y); });
      land.closePath();
    }
  }
  const day = document.createElement('canvas'); day.width = TW; day.height = TH;
  const d = day.getContext('2d');
  const sea = d.createLinearGradient(0, 0, 0, TH);
  [[0, '#1d3550'], [.25, '#0f3558'], [.5, '#0b3f69'], [.75, '#0f3558'], [1, '#1d3550']].forEach(([o, c]) => sea.addColorStop(o, c));
  d.fillStyle = sea; d.fillRect(0, 0, TW, TH);
  d.save(); d.clip(land, 'evenodd');
  const lg = d.createLinearGradient(0, 0, 0, TH);
  [[0, '#e9eff3'], [.1, '#a9b3ae'], [.2, '#55704a'], [.3, '#6e7c4c'], [.37, '#b39c6b'], [.43, '#9a8a5c'], [.5, '#3f6a3b'], [.57, '#8f845a'],
    [.63, '#a99466'], [.7, '#5d7547'], [.82, '#8f9a92'], [.9, '#e5ecf0'], [1, '#f2f6f8']].forEach(([o, c]) => lg.addColorStop(o, c));
  d.fillStyle = lg; d.fillRect(0, 0, TW, TH); d.restore();
  // quelques nuages
  d.save(); d.filter = 'blur(7px)';
  for (let i = 0; i < 420; i++) {
    const y = TH * (0.12 + 0.76 * rnd()), x = TW * rnd(), w = 30 + rnd() * 160;
    d.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.12})`;
    d.beginPath(); d.ellipse(x, y, w, w * (0.18 + rnd() * 0.25), (rnd() - .5) * .6, 0, TAU); d.fill();
  }
  d.restore();

  const night = document.createElement('canvas'); night.width = TW; night.height = TH;
  const nx = night.getContext('2d');
  nx.fillStyle = '#000'; nx.fillRect(0, 0, TW, TH);
  nx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < dc.n; i++) {
    const x = (dc.lon[i] + 180) / 360 * TW, y = (90 - dc.lat[i]) / 180 * TH;
    const g = nx.createRadialGradient(x, y, 0, x, y, 3.2);
    g.addColorStop(0, 'rgba(255,190,120,0.55)'); g.addColorStop(1, 'rgba(255,140,60,0)');
    nx.fillStyle = g; nx.fillRect(x - 4, y - 4, 8, 8);
  }
  const tDay = new THREE.CanvasTexture(day), tNight = new THREE.CanvasTexture(night);

  // ---------- Terre
  const earthU = { uDay: { value: tDay }, uNight: { value: tNight }, uSun: { value: sun } };
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), new THREE.ShaderMaterial({
    uniforms: earthU,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vP;
      void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D uDay; uniform sampler2D uNight; uniform vec3 uSun;
      varying vec2 vUv; varying vec3 vN; varying vec3 vP;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
        float l = dot(n, uSun), lit = smoothstep(-0.12, 0.22, l);
        vec3 tex = texture2D(uDay, vUv).rgb;
        vec3 c = tex * (0.06 + 1.05 * max(l, 0.0));
        float ocean = step(tex.r + 0.06, tex.b);
        vec3 h = normalize(uSun + v);
        c += vec3(1.0, 0.92, 0.8) * pow(max(dot(n, h), 0.0), 60.0) * 0.55 * ocean * lit;
        c += texture2D(uNight, vUv).rgb * (1.0 - lit) * 1.6;
        float rim = pow(1.0 - max(dot(n, v), 0.0), 2.6);
        c += vec3(0.3, 0.55, 1.0) * rim * (0.12 + 0.9 * lit);
        gl_FragColor = vec4(c, 1.0);
      }`
  }));
  earth.rotation.y = -1.2;
  scene.add(earth);

  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.045, 96, 48), new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sun } }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vP;
      void main(){ vec3 v = normalize(cameraPosition - vP); float a = smoothstep(0.0, 0.55, -dot(normalize(vN), v));
        float lit = 0.15 + 0.85 * smoothstep(-0.35, 0.5, dot(normalize(vP), uSun));
        gl_FragColor = vec4(0.35, 0.62, 1.0, a * a * 0.9 * lit); }`
  })));

  // ---------- Soleil + étoiles
  const sc = document.createElement('canvas'); sc.width = sc.height = 256;
  const sx = sc.getContext('2d'), sg = sx.createRadialGradient(128, 128, 0, 128, 128, 128);
  [[0, 'rgba(255,255,245,1)'], [.08, 'rgba(255,244,214,.95)'], [.2, 'rgba(255,214,150,.35)'], [.5, 'rgba(255,170,90,.08)'], [1, 'rgba(255,150,80,0)']].forEach(([o, c]) => sg.addColorStop(o, c));
  sx.fillStyle = sg; sx.fillRect(0, 0, 256, 256);
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(sc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sunSprite.position.copy(sun).multiplyScalar(120); sunSprite.scale.set(34, 34, 1);
  scene.add(sunSprite);
  const sp = [];
  for (let i = 0; i < 2500; i++) { const u = rnd() * 2 - 1, t = rnd() * TAU, r = Math.sqrt(1 - u * u); sp.push(r * Math.cos(t) * 200, u * 200, r * Math.sin(t) * 200); }
  const stars = new THREE.BufferGeometry(); stars.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0x9aa8c0, size: 1.2, sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false })));

  // ---------- 1 000 000 de satellites
  // Coquilles de 50 km entre 500 et 1 000 km. Moitié en orbite héliosynchrone « aube-crépuscule »
  // (toujours au soleil, le long de la frontière jour/nuit), moitié inclinée à 30°.
  const orb = new Float32Array(N * 4), meta = new Float32Array(N * 2);
  const SSO_I = 97.6 * D2R, LOW_I = 30 * D2R, P_SSO = 36, P_LOW = 90;
  for (let i = 0; i < N; i++) {
    const sso = rnd() < 0.5, shell = Math.floor(rnd() * 11);
    const r = 1 + (500 + shell * 50) / 6371;
    const plane = Math.floor(rnd() * (sso ? P_SSO : P_LOW));
    const raan = sso ? sunAz + (plane / (P_SSO - 1) - 0.5) * 0.55 + shell * 0.004 : plane / P_LOW * TAU + shell * 0.37;
    orb[i * 4] = r; orb[i * 4 + 1] = sso ? SSO_I : LOW_I; orb[i * 4 + 2] = raan; orb[i * 4 + 3] = rnd() * TAU;
    meta[i * 2] = rnd(); meta[i * 2 + 1] = sso ? 1 : 0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('orb', new THREE.BufferAttribute(orb, 4));
  geo.setAttribute('meta', new THREE.BufferAttribute(meta, 2));
  const satU = { uTime: { value: 0 }, uReveal: { value: 0 }, uSun: { value: sun }, uPix: { value: 1 } };
  const sats = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: satU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec4 orb; attribute vec2 meta;
      uniform float uTime; uniform float uReveal; uniform vec3 uSun; uniform float uPix;
      varying float vA; varying float vType;
      void main(){
        float k = meta.x;
        if (k > uReveal) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        float rise = smoothstep(k, k + 0.12, uReveal);
        float r = mix(1.0, orb.x, rise);
        float u = orb.w + uTime * 0.16 * pow(orb.x, -1.5);
        float ci = cos(orb.y), si = sin(orb.y), cO = cos(orb.z), sO = sin(orb.z);
        vec3 p = vec3(cos(u), 0.0, sin(u)) * r;
        p = vec3(p.x, -p.z * si, p.z * ci);
        p = vec3(p.x * cO + p.z * sO, p.y, -p.x * sO + p.z * cO);
        float along = dot(p, uSun);
        float shadow = (along < 0.0 && length(p - along * uSun) < 1.0) ? 0.18 : 1.0;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPix * clamp(9.0 / -mv.z, 1.1, 2.6);
        vA = shadow * (0.35 + 0.65 * rise);
        vType = meta.y;
      }`,
    fragmentShader: `
      varying float vA; varying float vType;
      void main(){
        float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard;
        vec3 c = mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.74, 0.36), vType);
        gl_FragColor = vec4(c, smoothstep(0.5, 0.1, r) * 0.3 * vA);
      }`
  }));
  sats.frustumCulled = false;
  scene.add(sats);

  // quelques orbites dessinées pour lire la structure
  const lineMat = new THREE.LineBasicMaterial({ color: 0x9fc8ff, transparent: true, opacity: 0.13, depthWrite: false });
  const ring = (inc, raan, r) => {
    const pts = [];
    for (let k = 0; k <= 160; k++) {
      const u = k / 160 * TAU; let x = Math.cos(u) * r, z = Math.sin(u) * r;
      const y = -z * Math.sin(inc); z = z * Math.cos(inc);
      pts.push(new THREE.Vector3(x * Math.cos(raan) + z * Math.sin(raan), y, -x * Math.sin(raan) + z * Math.cos(raan)));
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  };
  for (let k = 0; k < 5; k++) ring(SSO_I, sunAz + (k / 4 - 0.5) * 0.55, 1.12);
  for (let k = 0; k < 8; k++) ring(LOW_I, k / 8 * TAU, 1.1);

  // ---------- caméra
  const cam = { az: sunAz - 1.15, el: 0.28, dist: 7.6, x: 0.28 };
  let t0 = 0, revealFrom = 0, revealStart = -1, revealDur = 4200;

  return {
    scene, camera,
    deploy(now) { revealFrom = 0; revealStart = now; satU.uReveal.value = 0; },
    revealed: () => satU.uReveal.value,
    setX(x) { cam.x = x; },
    drag(dx, dy) { cam.az -= dx * 0.005; cam.el = Math.max(-1.2, Math.min(1.2, cam.el + dy * 0.004)); },
    zoom(f) { cam.dist = Math.max(3.2, Math.min(14, cam.dist / f)); },
    update(dt, now, W, H, pr, auto) {
      t0 += dt;
      satU.uTime.value = t0; satU.uPix.value = pr;
      if (revealStart >= 0) {
        const p = Math.min(1, (now - revealStart) / revealDur);
        satU.uReveal.value = 1 - Math.pow(1 - p, 2.2);
        if (p >= 1) revealStart = -1;
      }
      earth.rotation.y += dt * 0.012;
      if (auto) cam.az += dt * 0.025;
      const ce = Math.cos(cam.el);
      camera.position.set(Math.sin(cam.az) * ce * cam.dist, Math.sin(cam.el) * cam.dist, Math.cos(cam.az) * ce * cam.dist);
      camera.lookAt(0, 0, 0);
      camera.aspect = W / H;
      camera.setViewOffset(W, H, -cam.x * W, 0, W, H);
      camera.updateProjectionMatrix();
    }
  };
};
