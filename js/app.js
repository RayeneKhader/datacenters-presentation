/* Présentation : navigation par scènes (molette, flèches, télécommande, swipe) + contenu calculé. */
{
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const nf = (x, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DC = window.DC;

  let regionFR = null; try { regionFR = new Intl.DisplayNames(['fr'], { type: 'region' }); } catch (e) { /* vieux navigateur */ }
  const countryName = c => { try { if (c.iso2 && regionFR) return regionFR.of(c.iso2); } catch (e) { } return c.name; };
  window.countryName = countryName;
  const idx = {}; DC.countries.forEach((c, i) => { if (c.iso2 && idx[c.iso2] == null) idx[c.iso2] = i; });

  // ---------- couleurs
  const rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const impact = t => t < .5 ? mix('#5fc8ff', '#efe6cf', t * 2) : mix('#efe6cf', '#ff5233', (t - .5) * 2); // 0 = favorable, 1 = défavorable
  const LAND = Globe.colors.land, HOT = '#ff5b3a', COOL = '#6fd0ff';
  const tint = (c, k = .75) => mix(LAND, c, k);

  // ---------- chiffres tirés des données
  const total = DC.n;
  const ranked = DC.countries.map((c, i) => ({ ...c, i })).filter(c => c.n > 0).sort((a, b) => b.n - a.n);
  const maxN = ranked[0].n, us = ranked.find(c => c.iso2 === 'US');
  const hav = (la1, lo1, la2, lo2) => { const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
  let nAsh = 0; for (let i = 0; i < total; i++) if (hav(39.0438, -77.4874, DC.lat[i], DC.lon[i]) < 30) nAsh++;

  // ---------- cas d'étude : 1 MW IT pendant 1 an
  const E_IT = 8760; // MWh
  const PAYS = [
    { iso: 'NO', nom: 'Norvège', art: 'la Norvège', lon: 9.5, lat: 61.5, fe: 30, pue: 1.15, wue: 0.1, prix: 55, stress: 'faible', dx: 26, dy: -40 },
    { iso: 'FR', nom: 'France', art: 'la France', lon: 2.4, lat: 46.6, fe: 40, pue: 1.35, wue: 0.4, prix: 110, stress: 'moyen', dx: -18, dy: 46, side: 'l' },
    { iso: 'IE', nom: 'Irlande', art: 'l’Irlande', lon: -8, lat: 53.2, fe: 270, pue: 1.25, wue: 0.2, prix: 190, stress: 'faible', dx: -34, dy: -26, side: 'l' },
    { iso: 'DE', nom: 'Allemagne', art: 'l’Allemagne', lon: 10.4, lat: 51.1, fe: 350, pue: 1.3, wue: 0.35, prix: 170, stress: 'moyen', dx: 46, dy: 16 },
    { iso: 'US', nom: 'États-Unis', art: 'les États-Unis', lon: -98, lat: 39.5, fe: 380, pue: 1.4, wue: 0.55, prix: 75, stress: 'moyen', dx: 30, dy: -46 },
    { iso: 'CN', nom: 'Chine', art: 'la Chine', lon: 104, lat: 35, fe: 560, pue: 1.45, wue: 0.8, prix: 80, stress: 'élevé', dx: 36, dy: -34 },
    { iso: 'SG', nom: 'Singapour', art: 'Singapour', lon: 103.8, lat: 1.35, fe: 490, pue: 1.55, wue: 1.1, prix: 190, stress: 'élevé', dx: 22, dy: 18 }
  ];
  PAYS.forEach(p => { p.ener = E_IT * p.pue; p.co2 = p.ener * p.fe / 1000; p.eau = E_IT * p.wue; p.cout = p.ener * p.prix / 1000; p.ci = idx[p.iso]; });
  const range = k => { const v = PAYS.map(p => p[k]); return [Math.min(...v), Math.max(...v)]; };
  const [c0, c1] = range('co2'), [e0, e1] = range('ener');
  const ratio = Math.round(c1 / c0);

  const METRICS = {
    co2: { unit: 't CO₂e', sub: p => `${nf(p.fe)} g/kWh · PUE ${nf(p.pue, 2)}`,
      note: 'Facteurs d’émission 2024 en cycle de vie (Ember, Electricity Maps). PUE : valeur typique d’un site récent selon le climat (hypothèse).' },
    eau: { unit: 'm³', sub: p => `WUE ${nf(p.wue, 2)} L/kWh · stress ${p.stress}`,
      note: 'Eau évaporée sur site pour refroidir. WUE selon le climat (hypothèse) ; stress hydrique d’après WRI Aqueduct. L’eau des centrales électriques n’est pas comptée.' },
    cout: { unit: 'k€', sub: p => `${nf(p.prix)} €/MWh`,
      note: 'Prix de l’électricité pour un gros consommateur industriel, 2024, hors TVA : ordres de grandeur (Eurostat, EIA).' },
    ener: { unit: 'MWh', sub: p => `PUE ${nf(p.pue, 2)}`,
      note: `Même charge IT partout : le climat seul fait varier l’énergie consommée de ${Math.round((e1 / e0 - 1) * 100)} %.` }
  };
  let metric = 'co2';

  // ---------- score multicritère
  const CRIT = [
    { nom: 'Carbone', c: '#ff6a4d' }, { nom: 'Eau', c: '#5cc8ff' }, { nom: 'Coût de l’énergie', c: '#ffd166' },
    { nom: 'Foncier et réseau', c: '#b48cff' }, { nom: 'Proximité de l’Europe', c: '#7ee0b0' }, { nom: 'Souveraineté (RGPD)', c: '#f28cc0' }
  ];
  const NOTES = { NO: [5, 5, 5, 4, 3, 4], FR: [5, 3, 3, 3, 5, 5], IE: [3, 5, 2, 1, 4, 4], DE: [2, 3, 2, 3, 5, 5], US: [2, 3, 4, 3, 2, 2], CN: [1, 2, 4, 4, 1, 1], SG: [1, 1, 1, 1, 1, 3] };
  const PRESETS = { train: [6, 3, 6, 3, 1, 1], infer: [4, 2, 3, 2, 5, 4], equal: [5, 5, 5, 5, 5, 5] };
  const LEAD = { train: 'Pour entraîner un modèle', infer: 'Pour servir l’Europe', equal: 'À poids égaux' };
  let weights = PRESETS.train.slice();
  const scoreOf = p => { const sw = weights.reduce((a, b) => a + b, 0) || 1; return NOTES[p.iso].reduce((a, s, k) => a + s * weights[k], 0) / sw; };

  // ---------- rendu des panneaux
  $$('[data-k]').forEach(el => {
    const v = { total: nf(total), usPct: nf(us.n / total * 100), nAsh: nf(nAsh), ratio: '×' + ratio, ratio2: ratio, built: 'extraction du ' + new Date(DC.built + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) }[el.dataset.k];
    if (v != null) el.textContent = v;
  });

  $('#topBars').innerHTML = ranked.slice(0, 10).map(c => `
    <div class="row${c.iso2 === 'US' ? ' us' : ''}"><span class="nm">${esc(countryName(c))}</span>
    <span class="tr"><i style="width:${(c.n / maxN * 100).toFixed(1)}%;background:${c.iso2 === 'US' ? HOT : '#8a5a4f'}"></i></span>
    <span class="v">${nf(c.n)}</span></div>`).join('');

  function drawCompare() {
    const m = METRICS[metric], [lo, hi] = range(metric);
    const rows = PAYS.slice().sort((a, b) => a[metric] - b[metric]);
    $('#cmpBars').innerHTML = rows.map(p => {
      const t = (p[metric] - lo) / (hi - lo || 1);
      return `<div class="row"><span class="nm">${esc(p.nom)}<small>${esc(m.sub(p))}</small></span>
        <span class="tr"><i style="width:${(p[metric] / hi * 100).toFixed(1)}%;background:${impact(t)}"></i></span>
        <span class="v">${nf(p[metric])} <small style="color:var(--mute);font-weight:500">${m.unit}</small></span></div>`;
    }).join('');
    $('#cmpNote').textContent = m.note;
    $$('#cmpTabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === metric));
  }

  $('#weights').innerHTML = CRIT.map((c, k) => `
    <div class="w" style="--c:${c.c}"><label for="w${k}"><i></i>${esc(c.nom)}</label>
    <input type="range" id="w${k}" min="0" max="10" step="1" value="${weights[k]}"><output id="o${k}">${weights[k]}</output></div>`).join('');
  $('#scoreTable').innerHTML = `<thead><tr><th>Pays</th>${CRIT.map(c => `<th>${esc(c.nom.split(' ')[0])}</th>`).join('')}</tr></thead>` +
    `<tbody>${PAYS.map(p => `<tr><td>${esc(p.nom)}</td>${NOTES[p.iso].map(s => `<td>${s}</td>`).join('')}</tr>`).join('')}</tbody>`;

  function drawScore() {
    const sw = weights.reduce((a, b) => a + b, 0) || 1;
    const rows = PAYS.map(p => ({ p, s: scoreOf(p) })).sort((a, b) => b.s - a.s);
    $('#scoreBars').innerHTML = rows.map((r, n) => `<div class="row${n === 0 ? ' win' : ''}"><span class="nm">${esc(r.p.nom)}</span>
      <span class="tr">${NOTES[r.p.iso].map((s, k) => `<i style="width:${(s * weights[k] / sw / 5 * 100).toFixed(2)}%;background:${CRIT[k].c}"></i>`).join('')}</span>
      <span class="v">${nf(r.s, 1)}<small style="color:var(--mute);font-weight:500">/5</small></span></div>`).join('');
    const preset = Object.keys(PRESETS).find(k => PRESETS[k].every((v, i) => v === weights[i]));
    $$('#presets button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === preset));
    const w = rows[0].p, verb = w.iso === 'US' ? 'arrivent' : 'arrive';
    $('#scoreTitle').textContent = `${preset ? LEAD[preset] : 'Avec ces poids'}, ${w.art} ${verb} en tête`;
    weights.forEach((v, k) => { const inp = $('#w' + k); inp.value = v; inp.style.setProperty('--p', v * 10 + '%'); $('#o' + k).textContent = v; });
    if (SC[cur] && SC[cur].id === 'score') sceneFX.score();
  }

  // ---------- ce que fait le globe dans chaque scène
  const setOf = list => { const s = new Set(list.map(iso => idx[iso]).filter(i => i != null)); return i => s.has(DC.c[i]); };
  const sevenSet = setOf(PAYS.map(p => p.iso));
  const nordic = ['NO', 'SE', 'FI', 'IS', 'DK'];
  const sceneFX = {
    titre() { Globe.paint(null); Globe.setLabels([]); Globe.highlight(null); },
    concentration() {
      const L = Math.log(1 + maxN);
      Globe.paint(i => DC.countries[i].n ? mix(LAND, HOT, 0.05 + 0.6 * (Math.log(1 + DC.countries[i].n) / L) ** 2.2) : null);
      Globe.setLabels([{ lon: -98, lat: 39.5, text: 'États-Unis', sub: nf(us.n) + ' sites', color: HOT, dx: -40, dy: 64, side: 'l' }]);
      Globe.highlight(null);
    },
    'etats-unis'() {
      Globe.paint(i => i === us.i ? tint(HOT, .12) : null);
      Globe.setLabels([{ lon: -77.49, lat: 39.04, text: 'Ashburn', sub: 'Data Center Alley', color: HOT, dx: 70, dy: -60 },
        { lon: -77.04, lat: 38.9, text: 'Washington', color: '#ffffff', dx: 60, dy: 40 }]);
      Globe.highlight(null);
    },
    criteres() { Globe.paint(null); Globe.setLabels([]); Globe.highlight(null); },
    comparaison() {
      const [lo, hi] = range(metric), m = METRICS[metric];
      const byCi = new Map(PAYS.map(p => [p.ci, impact((p[metric] - lo) / (hi - lo || 1))]));
      Globe.paint(i => byCi.has(i) ? tint(byCi.get(i), .7) : null);
      Globe.setLabels(PAYS.map(p => ({ lon: p.lon, lat: p.lat, text: p.nom, sub: `${nf(p[metric])} ${m.unit}`, color: impact((p[metric] - lo) / (hi - lo || 1)), dx: p.dx, dy: p.dy, side: p.side })));
      Globe.highlight(sevenSet);
    },
    saturation() {
      const hot = new Set(['IE', 'NL', 'SG', 'US'].map(k => idx[k])), cn = idx.CN;
      Globe.paint(i => hot.has(i) ? tint(HOT, .45) : i === cn ? tint(COOL, .4) : null);
      Globe.setLabels([
        { lon: -77.49, lat: 39.04, text: 'Virginie', sub: 'raccordements gelés', color: HOT, dx: 26, dy: 46 },
        { lon: -6.26, lat: 53.35, text: 'Dublin', sub: '22 % de l’électricité', color: HOT, dx: -30, dy: -30, side: 'l' },
        { lon: 4.9, lat: 52.37, text: 'Amsterdam', sub: 'moratoire 2019', color: HOT, dx: 30, dy: -34 },
        { lon: 103.82, lat: 1.35, text: 'Singapour', sub: 'moratoire 2019-2022', color: HOT, dx: 26, dy: 26 },
        { lon: 106.63, lat: 26.65, text: 'Guizhou', sub: 'le calcul part à l’ouest', color: COOL, dx: -30, dy: -34, side: 'l' }
      ]);
      Globe.highlight(null);
    },
    score() {
      const col = p => impact(1 - (scoreOf(p) - 1) / 4);
      const byCi = new Map(PAYS.map(p => [p.ci, col(p)]));
      Globe.paint(i => byCi.has(i) ? tint(byCi.get(i), .7) : null);
      Globe.setLabels(PAYS.map(p => ({ lon: p.lon, lat: p.lat, text: p.nom, sub: nf(scoreOf(p), 1) + ' / 5', color: col(p), dx: p.dx, dy: p.dy, side: p.side })));
      Globe.highlight(sevenSet);
    },
    conclusion() {
      const s = new Set([...nordic, 'FR'].map(k => idx[k]));
      Globe.paint(i => s.has(i) ? tint(COOL, .5) : null);
      Globe.setLabels([
        { lon: -18.6, lat: 64.9, text: 'Islande', color: COOL, dx: -24, dy: -20, side: 'l' },
        { lon: 9, lat: 61.3, text: 'Norvège', color: COOL, dx: -40, dy: -46, side: 'l' },
        { lon: 15.5, lat: 62.5, text: 'Suède', color: COOL, dx: 10, dy: -56 },
        { lon: 26, lat: 63.5, text: 'Finlande', color: COOL, dx: 40, dy: -10 },
        { lon: 2.4, lat: 46.6, text: 'France', sub: 'servir l’Europe', color: COOL, dx: 40, dy: 30 }
      ]);
      Globe.highlight(setOf([...nordic, 'FR']));
    },
    orbite() { Globe.setLabels([]); },
    'bilan-orbite'() { Globe.setLabels([]); }
  };

  // compteur de satellites synchronisé avec le déploiement à l'écran
  let cntRAF = 0;
  function runCounter() {
    cancelAnimationFrame(cntRAF);
    const el = $('#satCount');
    const tick = () => {
      const v = Globe.satellitesShown();
      el.textContent = nf(Math.round(v * 1e6));
      if (SC[cur].id === 'orbite' && v < 1) cntRAF = requestAnimationFrame(tick); else el.textContent = nf(1e6);
    };
    tick();
  }

  const SC = [
    { id: 'titre', v: { lon: -20, lat: 24, zoom: 1 }, m: 0, auto: true },
    { id: 'concentration', v: { lon: -45, lat: 36, zoom: 1.2 }, m: 0 },
    { id: 'etats-unis', v: { lon: -77.6, lat: 38.9, zoom: 10 }, m: 0 },
    { id: 'criteres', v: { lon: 15, lat: 28, zoom: 1 }, m: 0, auto: true },
    { id: 'comparaison', v: { lon: 15, lat: 20, zoom: 1 }, m: 1 },
    { id: 'saturation', v: { lon: 15, lat: 20, zoom: 1 }, m: 1 },
    { id: 'score', v: { lon: 15, lat: 20, zoom: 1 }, m: 1 },
    { id: 'conclusion', v: { lon: 6, lat: 55, zoom: 2.4 }, m: 0 },
    { id: 'orbite', space: true, sx: 0.3 },
    { id: 'bilan-orbite', space: true, sx: 0.22 }
  ];

  // ---------- navigation
  const scenes = $$('.scene');
  const dots = $('#dots');
  dots.innerHTML = scenes.map((s, k) => `<button aria-label="${esc(s.getAttribute('aria-label'))}" title="${esc(s.getAttribute('aria-label'))}" data-i="${k}"></button>`).join('');
  let cur = -1;
  const narrow = () => innerWidth <= 820;
  const viewFor = s => narrow() ? { ...s.v, x: 0, y: 0.22, zoom: s.v.zoom * 0.9 } : { ...s.v, x: 0.21, y: 0 };

  function go(i, force) {
    i = Math.max(0, Math.min(scenes.length - 1, i));
    if (i === cur && !force) return;
    cur = i;
    scenes.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.toggle('before', k < i); s.inert = k !== i; s.setAttribute('aria-hidden', k !== i); if (k === i) s.scrollTop = 0; });
    $$('button', dots).forEach((b, k) => b.setAttribute('aria-current', k === i));
    const sc = SC[i];
    document.body.dataset.scene = sc.id;
    if (sc.space) {
      const was = Globe.mode() === 'space';
      Globe.setMode('space'); Globe.spaceX(narrow() ? 0 : sc.sx); Globe.autoRotate(false);
      if (sc.id === 'orbite') { if (was) $('#satCount').textContent = nf(1e6); else { $('#satCount').textContent = '0'; setTimeout(runCounter, 520); } }
    } else {
      Globe.setMode('earth');
      Globe.view(viewFor(sc));
      if (sc.m != null) Globe.setMorph(sc.m);
      Globe.autoRotate(!!sc.auto);
    }
    sceneFX[sc.id]();
    try { history.replaceState(null, '', '#' + sc.id); } catch (e) { /* file:// */ }
  }
  const next = () => go(cur + 1), prev = () => go(cur - 1);

  // molette : un cran = une scène (sauf si le panneau a lui-même du texte à faire défiler)
  let acc = 0, lock = 0, lastWheel = 0;
  const canScroll = (el, dy) => el && el.scrollHeight > el.clientHeight + 2 && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 2 : el.scrollTop > 0);
  addEventListener('wheel', e => {
    if (e.ctrlKey || exploring) {
      if (exploring && e.target.closest && e.target.closest('.explore')) return;
      e.preventDefault(); Globe.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12); return;
    }
    if (canScroll(e.target.closest && e.target.closest('.scene'), e.deltaY)) return;
    e.preventDefault();
    const now = performance.now();
    if (now < lock) { lock = Math.max(lock, now + 160); return; }
    if (now - lastWheel > 300) acc = 0;
    lastWheel = now; acc += e.deltaY;
    if (Math.abs(acc) > 40) { acc > 0 ? next() : prev(); acc = 0; lock = now + 850; }
  }, { passive: false });

  addEventListener('keydown', e => {
    const t = e.target, typing = t.matches && t.matches('input, textarea, select');
    if (typing && /Arrow/.test(e.key)) return;
    if ((e.key === ' ' || e.key === 'Enter') && t.matches && t.matches('button, summary, input')) return;
    const k = e.key;
    if (exploring) {
      if (k === 'Escape' || k === 'e' || k === 'E') setExplore(false);
      else if (k === 'ArrowLeft') Globe.nudge(-12, 0);
      else if (k === 'ArrowRight') Globe.nudge(12, 0);
      else if (k === 'ArrowUp') { e.preventDefault(); Globe.nudge(0, 8); }
      else if (k === 'ArrowDown') { e.preventDefault(); Globe.nudge(0, -8); }
      else if (k === 'm' || k === 'M') Globe.toggleMorph();
      else if (k === 'f' || k === 'F') fullscreen();
      else if (k === '+' || k === '=') Globe.zoomBy(1.4);
      else if (k === '-' || k === '_') Globe.zoomBy(1 / 1.4);
      return;
    }
    if (k === 'e' || k === 'E') { setExplore(true); return; }
    if (['ArrowDown', 'ArrowRight', 'PageDown', ' '].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'Home') go(0);
    else if (k === 'End') go(scenes.length - 1);
    else if (k === 'm' || k === 'M') Globe.toggleMorph();
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === '+' || k === '=') Globe.zoomBy(1.4);
    else if (k === '-' || k === '_') Globe.zoomBy(1 / 1.4);
  });

  // swipe sur le texte (sur le globe, le doigt fait tourner la Terre)
  let ty = null;
  addEventListener('touchstart', e => { ty = e.target.id === 'gl' ? null : e.touches[0].clientY; }, { passive: true });
  addEventListener('touchend', e => {
    if (ty == null || exploring) return;
    const dy = ty - e.changedTouches[0].clientY; ty = null;
    if (Math.abs(dy) > 60 && !canScroll(e.target.closest && e.target.closest('.scene'), dy)) dy > 0 ? next() : prev();
  }, { passive: true });

  dots.addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(+b.dataset.i); });
  $('#vGlobe').onclick = () => Globe.setMorph(0);
  $('#vFlat').onclick = () => Globe.setMorph(1);
  $('#zIn').onclick = () => Globe.zoomBy(1.4);
  $('#zOut').onclick = () => Globe.zoomBy(1 / 1.4);
  $('#fs').onclick = () => fullscreen();
  function fullscreen() {
    try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
  }

  $('#cmpTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; metric = b.dataset.m; drawCompare(); sceneFX.comparaison(); });
  $('#presets').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; weights = PRESETS[b.dataset.p].slice(); drawScore(); });
  $('#weights').addEventListener('input', e => { const k = +e.target.id.slice(1); if (!isNaN(k)) { weights[k] = +e.target.value; drawScore(); } });

  let rsz; addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (exploring) Globe.view(exView()); else if (cur >= 0) go(cur, true); }, 150); });


  // ---------- mode exploration : planète plein écran + filtres
  const R = Math.PI / 180;
  const feats = topojson.feature(window.WORLD, window.WORLD.objects.countries).features;
  const ringArea = ring => { let a = 0; for (let k = 0; k < ring.length - 1; k++) { const [l1, p1] = ring[k], [l2, p2] = ring[k + 1]; a += (l2 - l1) * R * (2 + Math.sin(p1 * R) + Math.sin(p2 * R)); } return Math.abs(a) * 6371 * 6371 / 2; };
  const area = feats.map(f => { const g = f.geometry; if (!g) return 0; return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).reduce((s, poly) => s + ringArea(poly[0]) - poly.slice(1).reduce((h, r) => h + ringArea(r), 0), 0); });
  const dens = DC.countries.map((c, i) => c.n >= 5 && area[i] > 0 ? c.n / area[i] * 1e5 : 0); // au moins 5 sites, sinon une île minuscule écrase l'échelle
  const cen = DC.countries.map(() => [0, 0, 0]);
  for (let i = 0; i < total; i++) { const c = cen[DC.c[i]]; if (!c) continue; const la = DC.lat[i] * R, lo = DC.lon[i] * R; c[0] += Math.cos(la) * Math.cos(lo); c[1] += Math.cos(la) * Math.sin(lo); c[2] += Math.sin(la); }
  const centroid = i => { const [x, y, z] = cen[i]; return { lon: Math.atan2(y, x) / R, lat: Math.atan2(z, Math.hypot(x, y)) / R }; };

  // intensité carbone de l'électricité, ordre de grandeur (g CO2e/kWh, cycle de vie, Ember 2023-2024)
  const CI = { NO: 30, SE: 40, IS: 30, FR: 45, CH: 45, FI: 70, AT: 110, DK: 140, BE: 150, ES: 140, PT: 130, GB: 210, IE: 280, NL: 260, DE: 360, IT: 300, GR: 330, PL: 650, CZ: 430, SK: 110, HU: 200, RO: 240, BG: 380, HR: 210, SI: 230, RS: 600, EE: 400, LV: 130, LT: 170, UA: 250, RU: 440, TR: 440, BY: 430,
    US: 370, CA: 170, MX: 420, BR: 100, AR: 340, CL: 280, CO: 170, PE: 250, UY: 120, PY: 25, CR: 40, EC: 180, VE: 200, PA: 200,
    CN: 560, IN: 710, JP: 480, KR: 430, TW: 560, HK: 620, SG: 470, MY: 600, TH: 500, VN: 470, ID: 680, PH: 600, PK: 390, BD: 570, KZ: 800, LK: 480,
    AU: 520, NZ: 110, ZA: 700, EG: 560, MA: 620, NG: 520, KE: 80, ET: 25, GH: 480, DZ: 500, TN: 480, SA: 560, AE: 480, IL: 550, IR: 640, QA: 480, KW: 580, OM: 540 };
  const BINS = [[100, '< 100 g', impact(0)], [300, '100 à 300 g', impact(.4)], [500, '300 à 500 g', impact(.72)], [1e9, '> 500 g', impact(1)]];
  const ciCol = ci => { const v = CI[DC.countries[ci]?.iso2]; return v == null ? null : BINS.find(b => v < b[0])[2]; };

  const ex = { zones: 'none', source: 'all', color: '#ff7a52', size: 1, country: '', labels: false, spin: false };
  let exploring = false;
  const exView = () => narrow() ? { x: 0, y: 0.2 } : { x: 0.1, y: 0 };

  const opts = DC.countries.map((c, i) => ({ c, i })).filter(o => o.c.n >= 3).map(o => ({ ...o, nom: countryName(o.c) })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  $('#fCountry').insertAdjacentHTML('beforeend', opts.map(o => `<option value="${o.i}">${esc(o.nom)} (${nf(o.c.n)})</option>`).join(''));

  function legend() {
    const L = $('#fLegend');
    if (ex.zones === 'count') L.innerHTML = `<div class="bar" style="background:linear-gradient(90deg,${mix(LAND, HOT, .08)},${mix(LAND, HOT, .65)})"></div><div class="ends"><span>1 site</span><span>${nf(maxN)} sites</span></div>`;
    else if (ex.zones === 'density') {
      const top = dens.map((d, i) => ({ d, i })).sort((a, b) => b.d - a.d).slice(0, 3).map(o => countryName(DC.countries[o.i])).join(', ');
      L.innerHTML = `<div class="bar" style="background:linear-gradient(90deg,${mix(LAND, '#b48cff', .1)},${mix(LAND, '#b48cff', .85)})"></div><div class="ends"><span>faible</span><span>forte</span></div><div>Les plus denses : ${esc(top)}</div>`;
    }
    else if (ex.zones === 'carbon') L.innerHTML = `<div class="bins">${BINS.map(b => `<span><i style="--c:${b[2]}"></i>${b[1]}</span>`).join('')}</div><div style="margin-top:4px;color:var(--mute)">g CO₂e par kWh, ordre de grandeur (Ember 2023-2024). Gris : pas de donnée.</div>`;
    else if (ex.zones === 'seven') L.innerHTML = `<div class="bins"><span><i style="--c:${tint(COOL, .7)}"></i>Pays comparés dans l’exposé</span></div>`;
    else L.innerHTML = '';
  }

  function applyExplore() {
    const seven = new Set(PAYS.map(p => p.ci));
    const Lc = Math.log(1 + maxN), dmax = Math.log(1 + Math.max(...dens));
    const fills = {
      none: null,
      count: i => DC.countries[i].n ? mix(LAND, HOT, 0.05 + 0.6 * (Math.log(1 + DC.countries[i].n) / Lc) ** 2.2) : null,
      density: i => dens[i] ? mix(LAND, '#b48cff', 0.08 + 0.8 * Math.log(1 + dens[i]) / dmax) : null,
      carbon: i => { const c = ciCol(i); return c ? tint(c, .62) : '#232a34'; },
      seven: i => seven.has(i) ? tint(COOL, .55) : null
    };
    Globe.paint(fills[ex.zones]);
    legend();
    const src = ex.source === 'all' ? null : ex.source === 'none' ? () => false : (i => DC.s[i] === +ex.source);
    const cty = ex.country !== '' ? (i => DC.c[i] === +ex.country) : null;
    Globe.highlight(src || cty ? (i => (!src || src(i)) && (!cty || cty(i))) : null, cty ? 0.1 : 0);
    Globe.setPointColor(ex.color === 'source' ? (i => DC.s[i] ? '#6fd0ff' : '#ff7a52') : ex.color === 'carbon' ? (i => ciCol(DC.c[i]) || '#8a93a3') : ex.color);
    Globe.pointSize(ex.size);
    Globe.autoRotate(ex.spin);
    Globe.setLabels(ex.labels ? ranked.slice(0, 10).map(c => ({ ...centroid(c.i), text: countryName(c), sub: nf(c.n) + ' sites', color: '#ffffff' })) : []);
    $$('#fColor button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === ex.color));
  }

  function setExplore(on) {
    exploring = on;
    document.body.classList.toggle('explore', on);
    $('#exBtn').setAttribute('aria-pressed', on);
    if (on) {
      if (Globe.mode() === 'space') Globe.view({ lon: 10, lat: 30, zoom: 1.15 });
      Globe.setMode('earth');
      Globe.view({ ...exView(), zoom: 1.15 });
      applyExplore();
    } else {
      Globe.setPointColor('#ff7a52'); Globe.pointSize(1);
      go(cur, true);
    }
  }

  $('#exBtn').onclick = () => setExplore(!exploring);
  $('#exClose').onclick = () => setExplore(false);
  $('#fZones').onchange = e => { ex.zones = e.target.value; applyExplore(); };
  $('#fSource').onchange = e => { ex.source = e.target.value; applyExplore(); };
  $('#fColor').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ex.color = b.dataset.c; applyExplore(); } });
  $('#fSize').oninput = e => { ex.size = +e.target.value; Globe.pointSize(ex.size); };
  $('#fLabels').onchange = e => { ex.labels = e.target.checked; applyExplore(); };
  $('#fSpin').onchange = e => { ex.spin = e.target.checked; Globe.autoRotate(ex.spin); };
  $('#fCountry').onchange = e => {
    ex.country = e.target.value; applyExplore();
    if (ex.country === '') { Globe.view({ ...exView(), zoom: 1.15 }); return; }
    const i = +ex.country, c = centroid(i);
    Globe.view({ ...exView(), ...c, zoom: Math.max(1.4, Math.min(9, 0.9 * Math.sqrt(17e6 / (area[i] || 1e6)))) });
  };

  // ---------- démarrage
  Globe.init($('#gl'), $('#labels'), $('#tip'), window.WORLD, DC);
  Globe.onMorph(v => { $('#vGlobe').setAttribute('aria-pressed', !v); $('#vFlat').setAttribute('aria-pressed', !!v); });
  drawCompare();
  drawScore();
  const start = SC.findIndex(s => '#' + s.id === location.hash);
  go(start >= 0 ? start : 0);
}
