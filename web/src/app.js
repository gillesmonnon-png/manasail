{
const S = Sim, $ = id => document.getElementById(id);
const fmt = (n, d = 1) => n.toFixed(d).replace('.', ',');
const card = d => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((d % 360) + 360) % 360 / 45) % 8];

// ---------- Scénarios ----------
const SCENARIOS = [
  { id: 'calme', name: 'Calme plat', note: 'Pour prendre en main les deux moteurs', wS: 3, wD: 180, cS: 0, cD: 90, gust: false },
  { id: 'travers', name: 'Vent de travers', note: '12 nd d’ouest, le bateau dérive vers les voisins', wS: 12, wD: 270, cS: 0, cD: 90, gust: true },
  { id: 'terre', name: 'Vent de terre', note: '15 nd du quai, il repousse la poupe vers le large', wS: 15, wD: 0, cS: 0, cD: 90, gust: true },
  { id: 'large', name: 'Vent du large et courant', note: '10 nd vers le quai, courant traversier 0,8 nd', wS: 10, wD: 190, cS: 0.8, cD: 90, gust: true },
];
let cfg = { ...SCENARIOS[0], loaded: false, help: true };
try { const saved = JSON.parse(localStorage.getItem('manasail.cfg') || 'null'); if (saved) cfg = { ...cfg, ...saved }; } catch (e) {}

// ---------- Embarcation ----------
const BOATS = {
  cata: { name: 'Catamaran 42 pi', helm: 'wheel', txt: 'Deux moteurs, une barre à roue : on manœuvre surtout aux moteurs.' },
  roue: { name: 'Monocoque 38 pi, barre à roue', helm: 'wheel', txt: 'Un moteur in-bord à hélice à droite : en marche arrière, l\u2019arrière part à bâbord (effet de pas). Le safran ne travaille qu\u2019avec de la vitesse ou un coup de gaz en avant. Propulseur d\u2019étrave disponible.' },
  franche: { name: 'Monocoque 25 pi, barre franche', helm: 'tiller', txt: 'Barre franche : on pousse la barre du côté opposé à celui où l\u2019on veut aller. Effet de pas marqué en marche arrière.' },
  horsbord: { name: 'Semi-rigide 6 m, hors-bord', helm: 'console', txt: 'Le moteur hors-bord s\u2019oriente avec le volant : il pousse dans la direction où il pointe. Bateau léger qui dérape et part vite au vent.' },
  jetski: { name: 'Jet-ski', helm: 'bars', txt: 'Le jet se dirige au guidon : pas de gaz, pas de direction. Marche arrière faible. Très sensible au vent.' },
};
const BOATKEY = (() => { let k = new URLSearchParams(location.search).get('boat'); if (!k) try { k = JSON.parse(localStorage.getItem('manasail.boat') || '""'); } catch (e) {} return BOATS[k] ? k : 'cata'; })();
const SPEC = S.SPECS[BOATKEY], NE = SPEC.engines.length, HELM = BOATS[BOATKEY].helm;

// ---------- État ----------
const marina = S.makeMarina();
let boat, env, t, phase, events, score, ctrl, trail, lastHit, prep, camera, view = 'boat', paused = true, crew = null, stopped = false;
ctrl = { throttle: [0, 0], lever: [0, 0], rudder: 0 };
// Commande monolevier : point mort, cran embrayé au ralenti, puis accélération
const NEUTRAL = 0.10, CRAN_END = 0.28, CRAN = 0.19, IDLE = 0.10, SHIFT_DELAY = 0.6;
const gear = [0, 0], gearT = [0, 0];
const thrustFrac = a => a < CRAN_END ? IDLE : IDLE + (a - CRAN_END) / (1 - CRAN_END) * (1 - IDLE);
const LEVER_STEPS = (() => { const g = []; for (let v = 0.36; v <= 1.001; v += 0.08) g.push(+v.toFixed(2)); return [...g.map(v => -v).reverse(), -CRAN, 0, CRAN, ...g]; })();
function engineCmd(dt) {
  for (let i = 0; i < NE; i++) {
    const l = ctrl.lever[i], want = Math.abs(l) < NEUTRAL ? 0 : Math.sign(l);
    if (want === 0) { gear[i] = 0; gearT[i] = 0; }
    else if (gear[i] !== want) {
      gear[i] = 0; gearT[i] += dt;
      if (gearT[i] >= SHIFT_DELAY) {
        gear[i] = want; gearT[i] = 0; clunk();
        if (Math.abs(l) > 0.45 && t - (lastHit['inv' + i] ?? -9) > 5) { addEvent('Inverseur ' + (i ? 'tribord' : 'bâbord') + ' embrayé avec les gaz ouverts : passez par le ralenti', -5); toast('Embrayage brutal : repassez par le cran de ralenti', 'bad'); lastHit['inv' + i] = t; }
      }
    }
    ctrl.throttle[i] = gear[i] && gear[i] === want ? gear[i] * thrustFrac(Math.abs(l)) : 0;
  }
}
let coupled = false;
// modes : 'full' (exercice noté complet), 'vhf' (appel à la capitainerie seul), 'libre' (sans points)
let mode = (new URLSearchParams(location.search).get('mode') || '').replace(/[^a-z]/g, '');
if (!['full', 'vhf', 'libre', 'longside', 'depart'].includes(mode)) mode = BOATKEY === 'cata' ? 'full' : 'longside';
if (BOATKEY !== 'cata' && (mode === 'full' || mode === 'vhf')) mode = 'longside'; // pendille et VHF notées : au catamaran
if (BOATKEY === 'jetski' && (mode === 'longside' || mode === 'depart')) mode = 'libre';
// accostage long-side : ponton d'accueil le long du quai, à l'est des voiliers
const LSX = 47, LSBOL = [35, 39, 43, 47, 51, 55, 59];
function lsState() {
  const c = S.corners(boat), hd = ((boat.psi / S.DEG) % 360 + 360) % 360;
  const headingErr = Math.min(Math.abs(norm180(hd - 90)), Math.abs(norm180(hd - 270)));
  const g = S.groundVelocity(boat, env);
  return { gap: marina.quayY - Math.max(...c.map(p => p.y)), headingErr, along: boat.x - LSX, speed: Math.hypot(g.x, g.y), yawRate: Math.abs(boat.r) / S.DEG };
}
const norm180 = a => ((a % 360) + 540) % 360 - 180;
const lsIn = (s, tol = 1) => s.gap > 0.1 && s.gap < 1.6 * tol && s.headingErr < 12 * tol && Math.abs(s.along) < 6 * tol && s.speed < 0.3 && s.yawRate < 2;
// départ sur garde : le bateau part amarré long-side, tribord au quai (cap à l'ouest), vent plaquant du sud.
// Tribord au quai : avec une hélice à droite, l'effet de pas en marche arrière écarte l'arrière du quai.
function setupDepart() {
  Object.assign(boat, { x: LSX, y: -(SPEC.B / 2 + 0.3), psi: 270 * S.DEG, u: 0, v: 0, r: 0 });
  boat.lines = []; const Sp = SPEC, by = Sp.B / 2 - 0.2, L2 = Sp.L / 2;
  const mk = (bx, lead, name, key) => { const w = S.toWorld(boat, bx, by), ax = w.x - lead, ay = marina.quayY; boat.lines.push({ bx, by, ax, ay, rest: Math.hypot(ax - w.x, ay - w.y) + 0.05, k: 25000, name, key }); };
  mk(L2 - 0.4, 3, 'amarre avant', 'av'); mk(-L2 + 0.4, -3, 'amarre arrière', 'ar');
  mk(L2 - 0.8, -Math.min(6, Sp.L * 0.5), 'garde avant', 'gav'); mk(-L2 + 0.8, Math.min(6, Sp.L * 0.5), 'garde arrière', 'gar');
  phase = 'quay'; dep = { cast: [], swung: false, t0: 0 };
}
let dep = null;
const depAngle = () => Math.abs(norm180((boat.psi / S.DEG) - 270)); // angle pris par rapport au quai
function castLine(key) {
  const ln = boat.lines.find(l => l.key === key); if (!ln) return;
  const others = boat.lines.filter(l => l.key !== key);
  if (key === 'gav' && others.length) { addEvent('Garde avant larguée alors que d\u2019autres amarres tiennent encore', -5); }
  if (key === 'gav' && !prep[1]) addEvent('Garde non doublée : l\u2019équipier a dû descendre sur le quai pour la larguer', -5);
  if (key === 'gav' && depAngle() < 18) addEvent('Garde avant larguée trop tôt : l\u2019arrière n\u2019est pas décollé, le vent replaque le bateau', -10);
  if (key === 'gav' && Math.abs(ctrl.lever[0]) >= NEUTRAL && ctrl.lever[0] > 0) addEvent('Garde larguée avec la marche avant engagée : point mort d\u2019abord, puis marche arrière', -5);
  boat.lines = others; dep.cast.push(key); toast(ln.name.charAt(0).toUpperCase() + ln.name.slice(1) + ' larguée', 'good'); beep('ok');
  if (!boat.lines.length) { phase = 'leaving'; setTask('Garde larguée : marche arrière franche pour dégager, puis sortez de la place.'); }
  renderLineBtns();
}
function renderLineBtns() {
  const box = $('lineBtns'); if (mode !== 'depart') { box.innerHTML = ''; return; }
  const key = boat.lines.map(l => l.key).join();
  if (box.dataset.k === key) return; box.dataset.k = key;
  box.innerHTML = boat.lines.map(l => '<button class="act' + (l.key === 'gav' && boat.lines.length === 1 ? ' ready' : '') + '" data-l="' + l.key + '"><span>Larguer l\u2019' + l.name.replace('garde', 'garde').replace(/^amarre/, 'amarre') + '</span><span>⤫</span></button>').join('').replace(/l\u2019garde/g, 'la garde').replace(/l’garde/g, 'la garde');
  for (const b of box.querySelectorAll('[data-l]')) b.onclick = () => castLine(b.dataset.l);
}
function attachLongside() {
  const Sp = SPEC, hd = boat.psi, f = { x: Math.sin(hd), y: Math.cos(hd) };
  const side = (() => { const st = S.toWorld(boat, 0, Sp.B / 2), pt = S.toWorld(boat, 0, -Sp.B / 2); return st.y > pt.y ? 1 : -1; })(); // côté quai : tribord (1) ou bâbord (-1)
  const by = side * (Sp.B / 2 - 0.2);
  const pts = [[Sp.L / 2 - 0.5, 'amarre avant', 3], [-Sp.L / 2 + 0.5, 'amarre arrière', -3], [0.2, 'garde avant', -2.5], [-0.2, 'garde arrière', 2.5]];
  for (const [bx, name, lead] of pts) {
    const w = S.toWorld(boat, bx, by), ax = w.x + f.x * lead, ay = marina.quayY;
    boat.lines.push({ bx, by, ax, ay, rest: Math.hypot(ax - w.x, ay - w.y) + 0.1, k: 20000, name });
  }
}

function newRun() {
  const st = marina.start;
  boat = S.makeBoat(SPEC, { x: st.x, y: st.y, headingDeg: st.headingDeg, u: st.u, loaded: cfg.loaded });
  env = { wind: S.windVector(cfg.wD, cfg.wS), current: S.currentVector(cfg.cD, cfg.cS), gusts: cfg.gust ? 0.35 : 0 };
  if (mode === 'depart') env = { wind: S.windVector(180, Math.max(10, cfg.wS)), current: S.currentVector(90, 0), gusts: 0.25 }; // vent plaquant : il pousse le bateau contre le quai
  t = 0; phase = 'approach'; events = []; score = 100; trail = []; lastHit = {}; crew = null; stopped = false;
  ctrl.throttle = SPEC.engines.map(() => 0); ctrl.lever = [0, 0]; gear.fill(0); gearT.fill(0); ctrl.rudder = 0; ctrl.bow = 0;
  prep = ['p1', 'p2', 'p3'].map(id => !['full', 'longside', 'depart'].includes(mode) || $(id).checked);
  if (mode === 'depart') setupDepart();
  const prepNames = ['Pare-battages non installés', 'Amarres arrière non préparées', 'Pas d’équipier à l’avant'];
  prep.forEach((ok, i) => { if (!ok) addEvent(prepNames[i], -5); });
  $('iScore').textContent = mode === 'libre' ? 'libre' : score;
  camera = null;
  radioReset();
  $('btnReset').hidden = mode !== 'libre';
  if (mode === 'depart') setTask('Vent plaquant : il vous pousse contre le quai. Annoncez votre départ en VHF (canal 9), puis larguez tout sauf la garde avant, un peu de marche avant, barre vers le quai (à tribord) : l\u2019arrière décolle. Point mort, larguez la garde, reculez franchement.');
  else if (mode === 'longside') setTask('Accostez le long du quai, au ponton d\u2019accueil (à l\u2019est, après les voiliers), d\u2019un bord ou de l\u2019autre. Arrivez lentement, en biais, puis remettez-vous parallèle.');
  else if (mode === 'libre') setTask('Navigation libre : aucun point. Entrez, sortez, essayez les places et les moteurs. « Repartir » vous remet à l’entrée.', true);
  else if (mode === 'vhf') setTask('Avant de franchir l’entrée du port, appelez la capitainerie en VHF pour obtenir votre place.');
  else setTask('Avant de franchir l’entrée du port, appelez la capitainerie en VHF pour obtenir votre place (bouton VHF en haut).');
  if (mode === 'vhf') vToggle(true);
  updateButtons();
}
function once(k, cd, fn) { if ((lastHit['once' + k] ?? -1e9) + cd <= t) { lastHit['once' + k] = t; fn(); } }
function addEvent(txt, pts) {
  if (mode === 'libre') pts = 0;
  events.push({ t, txt, pts }); score = Math.max(0, score + pts);
  $('iScore').textContent = mode === 'libre' ? 'libre' : score;
}
// la mission s'affiche puis se replie seule pour libérer la vue ; on la rouvre en la touchant
let taskTimer;
function setTask(s, quick) {
  $('taskTxt').textContent = s; taskMin(false);
  clearTimeout(taskTimer); taskTimer = setTimeout(() => taskMin(true), quick ? 6000 : 9000);
}
function taskMin(m) { $('task').classList.toggle('min', m); $('taskArr').textContent = m ? '▸' : '▾'; }
$('task').onclick = () => { clearTimeout(taskTimer); taskMin(!$('task').classList.contains('min')); };
$('task').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('task').onclick(); } };
let toastTimer;
function toast(msg, kind = '') {
  const el = $('toast'); el.textContent = msg; el.className = 'toast on ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.className = 'toast', 2800);
}

// ---------- Son ----------
const audio = { on: true, ctx: null, eng: [] };
function audioStart() {
  if (audio.ctx || !audio.on) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; audio.ctx = new AC();
    for (let i = 0; i < 2; i++) {
      const o = audio.ctx.createOscillator(), f = audio.ctx.createBiquadFilter(), g = audio.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 34 + i * 3; f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0;
      o.connect(f); f.connect(g); g.connect(audio.ctx.destination); o.start(); audio.eng.push({ o, g });
    }
  } catch (e) { audio.ctx = null; }
}
function audioEngines() {
  if (!audio.ctx) return;
  audio.eng.forEach((e, i) => {
    if (i >= NE) { e.g.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1); return; }
    const la = Math.abs(ctrl.lever[i]), th = boat.fouled[i] || stopped || la < CRAN_END ? 0 : (la - CRAN_END) / (1 - CRAN_END);
    const on = audio.on && !paused && !stopped && !boat.fouled[i];
    e.g.gain.setTargetAtTime(on ? 0.035 + 0.05 * th : 0, audio.ctx.currentTime, 0.1);
    e.o.frequency.setTargetAtTime(34 + i * 3 + 46 * th, audio.ctx.currentTime, 0.3);
  });
}
function clunk() {
  if (!audio.ctx || !audio.on) return;
  const c = audio.ctx, now = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(140, now); o.frequency.exponentialRampToValueAtTime(60, now + 0.08);
  g.gain.setValueAtTime(0.15, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  o.connect(g); g.connect(c.destination); o.start(now); o.stop(now + 0.14);
}
function beep(kind) {
  if (!audio.ctx || !audio.on) return;
  const c = audio.ctx, now = c.currentTime;
  const notes = kind === 'good' ? [523, 659, 784] : kind === 'ok' ? [660] : [110, 82];
  notes.forEach((f, i) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = kind === 'bad' ? 'square' : 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, now + i * 0.12); g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.12 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.3);
    o.connect(g); g.connect(c.destination); o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.35);
  });
}

// ---------- Boucle de simulation ----------
const DT = 1 / 120;
let acc = 0, lastTs = 0, uiTick = 0;
function loop(ts) {
  const dtReal = Math.min(0.1, (ts - lastTs) / 1000 || 0); lastTs = ts;
  if (!paused && boat) {
    acc += dtReal;
    while (acc >= DT) { simStep(DT); acc -= DT; }
  }
  if (boat) draw();
  if ((uiTick += dtReal) > 0.1) { uiTick = 0; if (boat) updateUI(); }
  // point d'accès pour les tests automatiques
window.__manasail = { ls: () => ({ ...lsState(), phase, lines: boat.lines.length, lev: ctrl.lever.slice(), thr: ctrl.throttle.slice(), stopped: !!stopped }), cast: k => castLine(k), lever: (i, v) => setThrottle(i, v), rud: v => setRudder(v), place(x, y, h) { Object.assign(boat, { x, y, psi: h * S.DEG, u: 0, v: 0, r: 0 }); }, state: () => ({ phase, score, events, stopped: !!stopped }) };
requestAnimationFrame(loop);
}

function simStep(dt) {
  engineCmd(dt);
  const prev = { x: boat.x, y: boat.y, psi: boat.psi };
  const c = stopped ? { throttle: SPEC.engines.map(() => 0), rudder: ctrl.rudder } : ctrl;
  S.step(boat, c, env, t, dt); t += dt;
  // pendille qu'on étarque progressivement
  const pd = boat.lines.find(l => l.name === 'pendille');
  if (pd && pd.rest > pd.tighten) pd.rest = Math.max(pd.tighten, pd.rest - 0.35 * dt);

  // contacts
  let hits = S.obstaclesHit(boat, marina);
  // le long du quai, pare-battages en place : contact souple, le bateau peut pivoter (départ sur garde, long-side)
  if ((mode === 'longside' || mode === 'depart') && prep[0] && hits.length === 1 && hits[0] === 'le quai') {
    const g0 = S.groundVelocity(boat, env), kn0 = (Math.hypot(g0.x, g0.y) + Math.abs(boat.r) * 6) / S.KN;
    if (kn0 < 1.0) {
      const pen = Math.max(...S.corners(boat).map(p => p.y)) - marina.quayY;
      if (pen > 0) boat.y -= pen;
      const f = { x: Math.sin(boat.psi), y: Math.cos(boat.psi) }, st = { x: Math.cos(boat.psi), y: -Math.sin(boat.psi) };
      let wx = f.x * boat.u + st.x * boat.v, wy = f.y * boat.u + st.y * boat.v;
      if (wy > 0) wy = 0; wx *= 0.985; // le pare-battage frotte un peu
      boat.u = wx * f.x + wy * f.y; boat.v = wx * st.x + wy * st.y; boat.r *= 0.995;
      hits = [];
    }
  }
  if (hits.length) {
    const g = S.groundVelocity(boat, env), sp = Math.hypot(g.x, g.y) + Math.abs(boat.r) * 6;
    Object.assign(boat, prev);
    boat.u *= -0.25; boat.v *= -0.25; boat.r *= -0.25;
    for (const h of hits) {
      if (t - (lastHit[h] ?? -9) > 2) {
        const kn = sp / S.KN;
        if ((mode === 'longside' || mode === 'depart') && h === 'le quai' && kn < 0.5 && prep[0]) { toast('Pare-battages au contact du quai', ''); }
        else if (kn < 0.5 && prep[0]) { addEvent('Contact léger contre ' + h + ' (' + fmt(kn) + ' nd), amorti par les pare-battages', -5); toast('Contact léger contre ' + h, ''); beep('ok'); }
        else { addEvent('Choc contre ' + h + ' à ' + fmt(kn) + ' nd' + (prep[0] ? '' : ', sans pare-battages'), -20); toast('Choc contre ' + h + ' !', 'bad'); beep('bad'); }
      }
      lastHit[h] = t;
    }
  }
  // pendilles dans les hélices
  if (!stopped) for (const i of S.checkFouling(boat, marina, ctrl)) {
    const side = i ? 'tribord' : 'bâbord';
    addEvent('Pendille voisine prise dans l’hélice ' + side + ', moteur calé', -25);
    toast('Pendille dans l’hélice ' + side + ' ! Moteur ' + side + ' calé.', 'bad'); beep('bad');
  }
  if (t % 0.5 < dt) { trail.push({ x: boat.x, y: boat.y }); if (trail.length > 160) trail.shift(); }
  if (!radio.entered && boat.x > marina.entranceX) {
    radio.entered = true;
    if (radio.step < 2 && mode === 'full') { addEvent('Entrée au port sans s’être annoncé à la capitainerie', -10); toast('Vous entrez sans vous être annoncé : la capitainerie ne vous attend pas', 'bad'); beep('bad'); setTask('Entré sans place attribuée : appelez la capitainerie sur le canal 9, ou prenez la place libre entre les pendilles magenta.'); }
  }

  // équipage au travail
  const ds = S.dockState(boat, marina, env);
  if (crew) {
    crew.left -= dt;
    const holding = crew.kind === 'ls' ? (() => { const q = lsState(); return q.gap < 2.5 && q.headingErr < 20 && Math.abs(q.along) < 8; })() : crew.kind === 'lines' ? (Math.abs(ds.lateral) < 2 && ds.gap > 0.1 && ds.gap < 3 && ds.headingErr < 20) : true;
    if (!holding) {
      toast('Trop loin : l’équipier n’a pas pu passer les amarres', 'bad'); beep('bad');
      addEvent('Amarres arrière ratées, bateau écarté de la place', -10); crew = null; updateButtons();
    } else if (crew.left <= 0) {
      if (crew.kind === 'ls') {
        attachLongside(); phase = 'moored';
        addEvent('Amarres avant, arrière et gardes passées', 0); toast('Bateau amarré le long du quai', 'good'); beep('ok');
        setTask('Le bateau est tenu : point mort et coupez le moteur.');
      } else if (crew.kind === 'lines') {
        S.attachSternLines(boat, marina); phase = 'sternLines';
        addEvent('Amarres arrière passées et tournées', 0); toast('Amarres arrière tournées', 'good'); beep('ok');
        setTask('Gardez une marche avant lente sur les amarres, puis demandez la pendille.');
      } else {
        S.attachPendille(boat, marina); phase = 'pendille';
        addEvent('Pendille reprise et étarquée à l’avant', 0); toast('Pendille étarquée', 'good'); beep('ok');
        setTask('Le bateau est tenu : point mort et coupez les moteurs.');
      }
      crew = null; updateButtons();
    }
  }
  if (mode === 'depart' && dep) {
    if (phase === 'quay') {
      const fwd = ctrl.lever.slice(0, NE).some(v => v >= NEUTRAL);
      if (fwd && boat.lines.some(l => l.key === 'av' || l.key === 'gar')) once('strain', 15, () => addEvent('Marche avant contre une amarre encore tournée (amarre avant ou garde arrière)', -5));
      if (ctrl.lever.slice(0, NE).some(v => v > 0.6) && boat.lines.length) once('gas', 20, () => addEvent('Trop de gaz sur la garde : le ralenti suffit', -3));
      if (!dep.swung && depAngle() > 25) { dep.swung = true; toast('L\u2019arrière a décollé du quai', 'good'); }
    }
    if (phase === 'leaving') { const q = lsState(); if (q.gap > 5 && !stopped) { phase = 'done'; finish(); } }
  }
  if (phase === 'approach' && t > 1 && mode !== 'longside') {
    const inPos = S.inPosition(ds, cfg.help ? 1.15 : 1);
    if (inPos !== $('aLines').classList.contains('ready')) updateButtons();
  }
  if (stopped && (phase === 'pendille' || phase === 'moored') && !paused) {
    if ((stopped.wait -= dt) <= 0) finish();
  }
}

function finish() {
  if (mode === 'libre') { toast('Amarré. « Repartir » pour recommencer, ou « Menu » pour changer de mode', 'good'); beep('good'); audioEngines(); stopped = false; setTask('Bateau amarré. Touchez « Repartir » pour reprendre la mer.', true); return; }
  paused = true;
  const ds = S.dockState(boat, marina, env);
  const ok = mode === 'depart' ? true : mode === 'longside' ? (() => { const q = lsState(); return q.gap < 2 && q.headingErr < 20; })() : ds.gap > 0.1 && ds.gap < 3 && ds.headingErr < 25;
  if (!ok) addEvent('Bateau mal positionné une fois amarré', -15);
  if (t > 420) addEvent('Manœuvre longue (plus de 7 min)', -10);
  score = Math.max(0, score);
  const stars = score >= 90 ? 3 : score >= 70 ? 2 : score >= 50 ? 1 : 0;
  $('dTitle').textContent = mode === 'depart' ? (stars >= 2 ? 'Beau départ sur garde, Capt’n' : 'Parti… en frottant un peu') : stars >= 2 ? 'Bien amarré, Capt’n' : stars ? 'Amarré, mais pas sans frayeurs' : 'Amarré… les voisins s’en souviendront';
  $('dStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('dScore').textContent = score;
  saveProgress(mode === 'depart' ? 'depart-' + BOATKEY : mode === 'longside' ? 'longside-' + BOATKEY : 'amarrage-pendille', score, stars);
  if (radio.step >= 3) saveProgress('vhf-capitainerie', Math.max(0, 100 - radio.err), radio.err ? (radio.err > 6 ? 1 : 2) : 3);
  $('dSub').textContent = 'points · ' + Math.floor(t / 60) + ' min ' + String(Math.round(t % 60)).padStart(2, '0') + ' s · ' + SCN().name.toLowerCase();
  let best = 0; const key = 'manasail.best.' + cfg.id;
  try { best = +localStorage.getItem(key) || 0; if (score > best) localStorage.setItem(key, score); } catch (e) {}
  $('dBest').textContent = score > best ? (best ? 'Nouveau record sur ce scénario (ancien : ' + best + ').' : 'Premier score enregistré sur ce scénario.') : 'Record sur ce scénario : ' + best + '.';
  $('dEvents').innerHTML = '';
  for (const e of events) {
    const li = document.createElement('li'); const a = document.createElement('span'); const b = document.createElement('b');
    a.textContent = e.txt; b.textContent = e.pts ? e.pts : '✓'; b.className = e.pts < 0 ? 'neg' : 'pos';
    li.append(a, b); $('dEvents').append(li);
  }
  const tips = [];
  const has = s => events.some(e => e.txt.includes(s));
  if (has('Choc')) tips.push('Dans les dix derniers mètres, ne dépassez pas 0,5 nœud. Un coup d’avant bref suffit pour casser l’erre.');
  if (has('hélice')) tips.push('Restez à l’écart des pendilles voisines près du quai, ou passez au point mort au moment de les survoler.');
  if (mode === 'depart') { tips.push('Départ sur garde avant : larguez tout sauf la garde avant, gros pare-battage à l\u2019avant, ralenti avant et barre vers le quai. Quand l\u2019arrière est bien décollé (30° environ), point mort, larguez la garde, marche arrière franche.'); if (!prep[1]) tips.push('Garde tournée en double (aller-retour sur le taquet du quai) : on la largue et la récupère du bord, sans descendre.'); }
  if (mode === 'longside') tips.push('Long-side : arrivez à 20 ou 30° du quai, cassez l\u2019erre, puis amenez l\u2019arrière avec la barre et un coup de marche avant' + (SPEC.propWalk > 0.1 ? ' ; en marche arrière, l\u2019effet de pas ramène l\u2019arrière vers bâbord : accostez de préférence bâbord au quai.' : '.'));
  if (has('ratées')) tips.push('Stabilisez le bateau à 1 ou 2 m du quai, cap à 180°, avant d’envoyer l’équipier aux amarres.');
  if (has('sans s’être annoncé') || has('canal 16')) tips.push('Avant l’entrée du port : canal 9, « Capitainerie, ici [bateau] », puis dimensions et durée. Le 16 reste libre pour la sécurité.');
  if (prep.some(p => !p)) tips.push('La préparation se fait avant d’entrer au port : c’est la moitié de la réussite.');
  if (cfg.wS >= 10) tips.push('Par vent de travers, présentez-vous légèrement au vent de la place : la dérive vous ramènera dessus.');
  if (!tips.length) tips.push('Propre. Essayez maintenant avec rafales et bateau chargé, ou sans les aides visuelles.');
  $('dTips').innerHTML = ''; for (const s of tips) { const li = document.createElement('li'); li.textContent = s; $('dTips').append(li); }
  $('debrief').hidden = false; beep(stars >= 2 ? 'good' : 'ok'); audioEngines();
}

// fin de l'exercice « appel à la capitainerie » seul
function finishVhf() {
  if (mode !== 'vhf' || paused) return;
  paused = true;
  const sc = Math.max(0, 100 - radio.err), st = radio.err ? (radio.err > 6 ? 1 : 2) : 3;
  saveProgress('vhf-capitainerie', sc, st);
  $('dTitle').textContent = st === 3 ? 'Appel parfait, Capt’n' : 'Place obtenue';
  $('dStars').textContent = '★'.repeat(st) + '☆'.repeat(3 - st); $('dScore').textContent = sc;
  $('dSub').textContent = 'points · appel à la capitainerie, canal ' + PORT.ch; $('dBest').textContent = '';
  $('dEvents').innerHTML = '';
  for (const e of events) { const li = document.createElement('li'); const x = document.createElement('span'); const b = document.createElement('b'); x.textContent = e.txt; b.textContent = e.pts || '✓'; b.className = e.pts < 0 ? 'neg' : 'pos'; li.append(x, b); $('dEvents').append(li); }
  $('dTips').innerHTML = '';
  for (const s of ['Premier appel sur le canal du port (ici 9), pas sur le 16.', 'Nom du bateau, longueur, largeur, tirant d’eau, durée du séjour.', 'Collationnez toujours la place attribuée.', 'Pour enchaîner avec la manœuvre : « Changer les conditions », puis « Exercice noté complet ».']) { const li = document.createElement('li'); li.textContent = s; $('dTips').append(li); }
  $('debrief').hidden = false; beep('good'); audioEngines();
}

// ---------- Boutons d'équipage ----------
function updateButtons() {
  if (mode === 'longside' && boat) return updateButtonsLS();
  for (const id of ['aLines', 'aPend', 'aStop']) $(id).style.display = mode === 'depart' ? 'none' : '';
  if (mode === 'depart') { renderLineBtns(); return; }
  const ds = boat ? S.dockState(boat, marina, env) : null;
  const inPos = ds && S.inPosition(ds, cfg.help ? 1.15 : 1);
  const L = $('aLines'), P = $('aPend'), X = $('aStop');
  L.className = 'act'; P.className = 'act'; X.className = 'act';
  L.disabled = !(phase === 'approach' && inPos && !crew);
  if (phase === 'approach' && inPos && !crew) L.classList.add('ready');
  if (phase !== 'approach') { L.classList.add('done'); L.disabled = true; }
  $('aLinesS').textContent = phase !== 'approach' ? '✓' : crew && crew.kind === 'lines' ? Math.ceil(crew.left) + ' s' : '—';
  P.disabled = !(phase === 'sternLines' && !crew);
  if (phase === 'sternLines' && !crew) P.classList.add('ready');
  if (phase === 'pendille') { P.classList.add('done'); P.disabled = true; }
  $('aPendS').textContent = phase === 'pendille' ? '✓' : crew && crew.kind === 'pend' ? Math.ceil(crew.left) + ' s' : '—';
  X.disabled = !(phase === 'pendille' && !stopped);
  if (phase === 'pendille' && !stopped) X.classList.add('ready');
}
function updateButtonsLS() {
  const L = $('aLines'), P = $('aPend'), X = $('aStop'), q = lsState(), inPos = lsIn(q, cfg.help ? 1.15 : 1);
  L.className = 'act'; X.className = 'act'; P.style.display = 'none';
  L.querySelector('span').textContent = 'Passer les amarres et les gardes';
  L.disabled = !(phase === 'approach' && inPos && !crew); if (!L.disabled) L.classList.add('ready');
  if (phase !== 'approach') { L.classList.add('done'); L.disabled = true; }
  $('aLinesS').textContent = phase !== 'approach' ? '✓' : crew ? Math.ceil(crew.left) + ' s' : '—';
  X.disabled = !(phase === 'moored' && !stopped); if (!X.disabled) X.classList.add('ready');
}
$('aLines').onclick = () => {
  if (mode === 'longside') { if (!prep[1]) addEvent('Amarres non préparées : le temps de les sortir', -5); crew = { kind: 'ls', left: prep[2] ? 6 : 10 }; toast('L\u2019équipier descend avec l\u2019amarre et la garde… tenez le bateau contre le quai'); updateButtons(); return; }
  if (!prep[1]) { addEvent('Amarres non préparées : 6 s perdues à les sortir du coffre', -5); }
  crew = { kind: 'lines', left: prep[1] ? 6 : 12 }; toast('L’équipier passe les amarres arrière… tenez la position'); updateButtons();
};
$('aPend').onclick = () => {
  crew = { kind: 'pend', left: prep[2] ? 8 : 14 }; toast('L’équipier remonte la pendille vers l’avant…');
  if (!prep[2]) addEvent('Personne à l’avant : la pendille prend plus de temps', -5); updateButtons();
};
$('aStop').onclick = () => {
  const moving = ctrl.lever.some(v => Math.abs(v) >= NEUTRAL);
  if (moving) addEvent('Moteurs coupés sans repasser au point mort', -5);
  stopped = { wait: 4 }; ctrl.throttle = SPEC.engines.map(() => 0); ctrl.lever = [0, 0]; renderThrottles(); updateButtons();
  setTask('Moteurs coupés. Le bateau se pose sur ses amarres…');
};

// ---------- Dessin ----------
const cv = $('cv'), cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth; H = cv.clientHeight; cv.width = W * DPR; cv.height = H * DPR;
}
new ResizeObserver(resize).observe(cv);
const probe = document.createElement('i'); probe.style.display = 'none'; document.body.append(probe);
function css(v) { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; }
let colors = {};
function readColors() { colors = { sea: css('--sea'), sea2: css('--sea2'), land: css('--land'), quay: css('--quay'), ink: css('--ink'), quiet: css('--quiet') }; }
readColors();
new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', readColors);

function targetCam() {
  if (view === 'map') {
    const sc = Math.min(W / 116, H / 82);
    return { x: -8, y: -27, s: sc };
  }
  const sc = Math.max(10, Math.min(W, H) / 34);
  return { x: boat.x, y: boat.y, s: sc };
}
function draw() {
  const tc = targetCam();
  if (!camera) camera = { ...tc };
  const k = 0.12; camera.x += (tc.x - camera.x) * k; camera.y += (tc.y - camera.y) * k; camera.s += (tc.s - camera.s) * k;
  const s = camera.s;
  const X = x => W / 2 + (x - camera.x) * s, Y = y => H / 2 - (y - camera.y) * s;
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.fillStyle = colors.sea; cx.fillRect(0, 0, W, H);

  // quadrillage de carte, 10 m
  cx.strokeStyle = colors.sea2; cx.lineWidth = 1;
  const x0 = Math.floor((camera.x - W / 2 / s) / 10) * 10, y0 = Math.floor((camera.y - H / 2 / s) / 10) * 10;
  cx.beginPath();
  for (let x = x0; x < camera.x + W / 2 / s; x += 10) { cx.moveTo(X(x), 0); cx.lineTo(X(x), H); }
  for (let y = y0; y < camera.y + H / 2 / s; y += 10) { cx.moveTo(0, Y(y)); cx.lineTo(W, Y(y)); }
  cx.stroke();

  // terre et quai
  cx.fillStyle = colors.land; cx.fillRect(0, 0, W, Math.max(0, Y(0)));
  cx.fillStyle = colors.quay; cx.fillRect(0, Y(0) - 1.6 * s, W, 1.6 * s);
  cx.fillStyle = colors.quiet; cx.font = '600 ' + Math.max(11, 1.4 * s) + 'px Barlow';
  if (Y(0) > 30) { cx.fillText('QUAI', X(22), Y(0) - 2.6 * s); }
  for (let k2 = -4; k2 <= 4; k2++) for (const dx of [-3.6, 3.6]) { const bx = S.slotX(k2) + dx; dot(X(bx), Y(-0.3), Math.max(2.5, 0.3 * s), '#4a4a44'); }
  // digues à l'ouest et à l'est du bassin
  cx.fillStyle = colors.quay; cx.fillRect(0, 0, Math.max(0, X(-62)), H); cx.fillRect(X(62), 0, Math.max(0, W - X(62)), H);
  // ponton d'en face
  cx.fillStyle = colors.quay; cx.fillRect(0, Y(-60), W, 2.2 * s);
  cx.fillStyle = colors.land; cx.fillRect(0, Y(-62.2), W, Math.max(0, H - Y(-62.2)));

  // pendilles
  for (const p of marina.pendilles) {
    const mine = p.slot === 0;
    cx.setLineDash([0.8 * s, 0.6 * s]);
    cx.strokeStyle = mine ? '#c2187a' : 'rgba(194,24,122,.45)'; cx.lineWidth = mine ? 2 : 1.4;
    if (!(mine && boat.lines.some(l => l.name === 'pendille'))) { cx.beginPath(); cx.moveTo(X(p.ax), Y(p.ay)); cx.lineTo(X(p.bx), Y(p.by)); cx.stroke(); }
    cx.setLineDash([]);
    dot(X(p.bx), Y(p.by), Math.max(3, 0.4 * s), mine ? '#c2187a' : 'rgba(194,24,122,.5)');
  }
  // ponton d'accueil (long-side)
  for (const bx of LSBOL) dot(X(bx), Y(-0.3), Math.max(2.5, 0.3 * s), '#4a4a44');
  if (mode === 'longside' || mode === 'depart') {
    const half = SPEC.L / 2 + 1;
    if (cfg.help && phase === 'approach' && mode === 'longside') { cx.strokeStyle = '#c2187a'; cx.lineWidth = 2; cx.setLineDash([6, 5]); cx.strokeRect(X(LSX - half), Y(-0.3), half * 2 * s, (SPEC.B + 0.6) * s); cx.setLineDash([]); }
    cx.fillStyle = '#c2187a'; cx.font = '600 ' + Math.max(12, 1.3 * s) + 'px Barlow'; cx.textAlign = 'center'; cx.fillText('PONTON D\u2019ACCUEIL', X(LSX), Y(0) - 2.6 * s); cx.textAlign = 'left';
    for (const ln of boat.lines) { const p = S.toWorld(boat, ln.bx, ln.by); cx.strokeStyle = '#f0c070'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(X(p.x), Y(p.y)); cx.lineTo(X(ln.ax), Y(ln.ay)); cx.stroke(); }
  }
  // place cible
  if (cfg.help && phase === 'approach' && (radio.step >= 2 || radio.entered)) {
    cx.strokeStyle = '#c2187a'; cx.lineWidth = 2; cx.setLineDash([6, 5]);
    cx.strokeRect(X(-S.CATA42.B / 2 - 0.4), Y(-0.4), (S.CATA42.B + 0.8) * s, (S.CATA42.L + 0.6) * s);
    cx.setLineDash([]);
    cx.fillStyle = '#c2187a'; cx.font = '600 ' + Math.max(12, 1.3 * s) + 'px Barlow'; cx.textAlign = 'center';
    cx.fillText(radio.step >= 2 ? 'C 14' : 'PLACE LIBRE', X(0) + (S.CATA42.B / 4) * s, Y(-S.CATA42.L / 2)); cx.textAlign = 'left';
  }
  // entrée du port : ligne, feux (IALA A : rouge à bâbord en entrant), étiquette
  const ex = X(marina.entranceX);
  cx.setLineDash([5, 6]); cx.strokeStyle = 'rgba(16,35,44,.35)'; cx.lineWidth = 1.5;
  cx.beginPath(); cx.moveTo(ex, Y(-15)); cx.lineTo(ex, Y(-46)); cx.stroke(); cx.setLineDash([]);
  dot(ex, Y(-15), Math.max(4, 0.5 * s), '#d1392b'); dot(ex, Y(-46), Math.max(4, 0.5 * s), '#2f9e5b');
  cx.fillStyle = colors.quiet; cx.font = '600 ' + Math.max(11, 1.1 * s) + 'px Barlow'; cx.textAlign = 'center';
  cx.fillText('ENTRÉE DU PORT · VHF 9', ex, Y(-48.5)); cx.textAlign = 'left';
  // voisins
  for (const n of marina.neighbours) drawOther(n, 180, X, Y, s);
  for (const n of marina.opposite) drawOther(n, 0, X, Y, s);

  // sillage
  cx.fillStyle = 'rgba(255,255,255,.55)';
  trail.forEach((p, i) => dot(X(p.x), Y(p.y), Math.max(1, 0.12 * s * (i / trail.length)), 'rgba(255,255,255,' + (0.6 * i / trail.length) + ')'));

  // amarres
  for (const ln of boat.lines) {
    const p = S.toWorld(boat, ln.bx, ln.by);
    cx.strokeStyle = '#e0801b'; cx.lineWidth = Math.max(2, 0.12 * s);
    cx.beginPath(); cx.moveTo(X(p.x), Y(p.y));
    if (ln.name === 'pendille') { cx.lineTo(X(ln.ax), Y(ln.ay)); } else { cx.lineTo(X(ln.ax), Y(ln.ay)); }
    cx.stroke();
  }
  if (BOATKEY === 'cata') drawCata(X, Y, s); else drawMono(X, Y, s);
  drawHud();
}
function dot(x, y, r, c) { cx.fillStyle = c; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill(); }

function drawOther(n, hdg, X, Y, s) {
  const r = n.rect, cxm = r.x + r.w / 2, cym = r.y + r.h / 2;
  cx.save(); cx.translate(X(cxm), Y(cym)); if (hdg === 0) cx.rotate(Math.PI);
  const w = r.w * s, h = r.h * s;
  cx.fillStyle = '#f4f6f6'; cx.strokeStyle = '#7d8d94'; cx.lineWidth = 1.2;
  if (n.kind === 'cata') {
    const hw = 1.5 * s;
    for (const sx of [-w / 2, w / 2 - hw]) { hull(sx, -h / 2, hw, h); }
    cx.fillStyle = '#e6eaeb'; cx.fillRect(-w / 2 + hw, -h / 2 + h * 0.15, w - 2 * hw, h * 0.55); cx.strokeRect(-w / 2 + hw, -h / 2 + h * 0.15, w - 2 * hw, h * 0.55);
  } else {
    // monocoque, étrave vers le bas de l'écran (sud) avant rotation
    cx.beginPath(); cx.moveTo(-w / 2, -h / 2); cx.lineTo(w / 2, -h / 2);
    cx.quadraticCurveTo(w / 2, h * 0.25, 0, h / 2); cx.quadraticCurveTo(-w / 2, h * 0.25, -w / 2, -h / 2); cx.closePath(); cx.fill(); cx.stroke();
    cx.fillStyle = '#dde3e5'; cx.fillRect(-w * 0.28, -h * 0.4, w * 0.56, h * 0.3);
  }
  dot(0, 0, Math.max(1.5, 0.15 * s), '#7d8d94');
  cx.restore();
}
function hull(x, y, w, h) { // coque vue du dessus, étrave vers le bas (y+)
  cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + w, y); cx.lineTo(x + w, y + h * 0.7);
  cx.quadraticCurveTo(x + w, y + h, x + w / 2, y + h); cx.quadraticCurveTo(x, y + h, x, y + h * 0.7); cx.closePath(); cx.fill(); cx.stroke();
}

function drawCata(X, Y, s) {
  const Sp = S.CATA42, L = Sp.L * s, B = Sp.B * s, hw = Sp.hullW * s;
  cx.save(); cx.translate(X(boat.x), Y(boat.y)); cx.rotate(boat.psi);
  // repère local : -y écran = avant
  cx.fillStyle = '#ffffff'; cx.strokeStyle = '#0a6f70'; cx.lineWidth = 2;
  for (const sx of [-B / 2, B / 2 - hw]) {
    cx.beginPath(); cx.moveTo(sx, L / 2); cx.lineTo(sx + hw, L / 2); cx.lineTo(sx + hw, -L * 0.25);
    cx.quadraticCurveTo(sx + hw, -L / 2, sx + hw / 2, -L / 2); cx.quadraticCurveTo(sx, -L / 2, sx, -L * 0.25); cx.closePath(); cx.fill(); cx.stroke();
  }
  // nacelle et cockpit
  cx.fillStyle = '#eef6f6'; cx.fillRect(-B / 2 + hw, -L * 0.18, B - 2 * hw, L * 0.62); cx.strokeRect(-B / 2 + hw, -L * 0.18, B - 2 * hw, L * 0.62);
  cx.fillStyle = '#d4e8ea'; cx.fillRect(-B / 2 + hw + 3, L * 0.18, B - 2 * hw - 6, L * 0.24);
  // trampoline
  cx.strokeStyle = 'rgba(10,111,112,.45)'; cx.lineWidth = 1;
  for (let i = 1; i < 6; i++) { const yy = -L * 0.18 - i * (L * 0.27 / 6); cx.beginPath(); cx.moveTo(-B / 2 + hw, yy); cx.lineTo(B / 2 - hw, yy); cx.stroke(); }
  // mât et bôme
  dot(0, -L * 0.13, Math.max(2.5, 0.22 * s), '#0a3d3d');
  cx.strokeStyle = '#0a3d3d'; cx.lineWidth = Math.max(2, 0.15 * s); cx.beginPath(); cx.moveTo(0, -L * 0.13); cx.lineTo(0, L * 0.2); cx.stroke();
  // safrans
  const rd = ctrl.rudder * Sp.rudderMax;
  for (const ex of [-Sp.enginesY, Sp.enginesY]) {
    cx.save(); cx.translate(ex * s, -Sp.rudderX * s); cx.rotate(-rd);
    cx.strokeStyle = '#10232c'; cx.lineWidth = Math.max(2, 0.12 * s); cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(0, 0.9 * s); cx.stroke(); cx.restore();
  }
  // poussées
  boat.thrust.forEach((T, i) => {
    const ex = [-Sp.enginesY, Sp.enginesY][i] * s, ey = -Sp.enginesX * s;
    if (boat.fouled[i]) { cx.fillStyle = '#d1392b'; cx.font = '700 ' + Math.max(12, s) + 'px Barlow'; cx.textAlign = 'center'; cx.fillText('✕', ex, ey + 0.4 * s); cx.textAlign = 'left'; return; }
    const len = (T / Sp.Tmax) * 4.5 * s; if (Math.abs(len) < 2) return;
    arrow(ex, ey, ex, ey - len, T > 0 ? '#2f9e5b' : '#d1392b', Math.max(3, 0.22 * s));
  });
  cx.restore();
}
// monocoques, semi-rigide et jet-ski : coque vue du dessus, étrave vers le haut de l'écran
function drawMono(X, Y, s) {
  const Sp = SPEC, L = Sp.L * s, B = Sp.B * s;
  cx.save(); cx.translate(X(boat.x), Y(boat.y)); cx.rotate(boat.psi);
  const k = Sp.kind;
  cx.fillStyle = k === 'jet' ? '#f5c400' : k === 'rib' ? '#e9ecee' : '#ffffff'; cx.strokeStyle = k === 'rib' ? '#5a6870' : '#0a6f70'; cx.lineWidth = k === 'rib' ? Math.max(3, 0.35 * s) : 2;
  cx.beginPath(); cx.moveTo(0, -L / 2); cx.bezierCurveTo(B * 0.62, -L * 0.3, B / 2, L * 0.25, B * 0.42, L / 2); cx.lineTo(-B * 0.42, L / 2); cx.bezierCurveTo(-B / 2, L * 0.25, -B * 0.62, -L * 0.3, 0, -L / 2); cx.closePath(); cx.fill(); cx.stroke();
  cx.lineWidth = 1.5; cx.strokeStyle = '#0a3d3d';
  if (k === 'mono') { dot(0, -L * 0.08, Math.max(2.5, 0.2 * s), '#0a3d3d'); cx.fillStyle = '#e3eef0'; cx.fillRect(-B * 0.3, L * 0.18, B * 0.6, L * 0.26); cx.strokeRect(-B * 0.3, L * 0.18, B * 0.6, L * 0.26); }
  if (k === 'rib') { cx.fillStyle = '#9aa7ad'; cx.fillRect(-B * 0.18, -L * 0.02, B * 0.36, L * 0.16); }
  if (k === 'jet') { cx.fillStyle = '#20313a'; cx.fillRect(-B * 0.18, -L * 0.05, B * 0.36, L * 0.42); cx.strokeStyle = '#20313a'; cx.lineWidth = Math.max(2, 0.12 * s); cx.beginPath(); cx.moveTo(-B * 0.35, -L * 0.12); cx.lineTo(B * 0.35, -L * 0.12); cx.stroke(); }
  // safran(s)
  const rd = ctrl.rudder * Sp.rudderMax;
  for (const r of Sp.rudders) { cx.save(); cx.translate(r.y * s, -r.x * s); cx.rotate(-rd); cx.strokeStyle = '#10232c'; cx.lineWidth = Math.max(2, 0.12 * s); cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(0, 0.8 * s); cx.stroke(); cx.restore(); }
  // poussée (orientée pour hors-bord et jet)
  boat.thrust.forEach((T, i) => {
    const e = Sp.engines[i], ex = e.y * s, ey = -e.x * s, d = Sp.vectorMax ? ctrl.rudder * Sp.vectorMax : 0;
    if (Sp.drive === 'outboard') { cx.save(); cx.translate(ex, ey); cx.rotate(-d); cx.fillStyle = '#20313a'; cx.fillRect(-0.25 * s, 0, 0.5 * s, 0.7 * s); cx.restore(); }
    if (boat.fouled[i]) { cx.fillStyle = '#d1392b'; cx.font = '700 ' + Math.max(12, s) + 'px Barlow'; cx.textAlign = 'center'; cx.fillText('✕', ex, ey + 0.4 * s); cx.textAlign = 'left'; return; }
    const len = (T / Sp.Tmax) * Math.max(2.5, Sp.L * 0.4) * s; if (Math.abs(len) < 2) return;
    arrow(ex, ey, ex - Math.sin(d) * len, ey - Math.cos(d) * len, T > 0 ? '#2f9e5b' : '#d1392b', Math.max(3, 0.22 * s));
  });
  if (Sp.bow && ctrl.bow) { const by = -Sp.bow.x * s; arrow(0, by, ctrl.bow * 2.2 * s, by, '#2f9e5b', Math.max(2.5, 0.18 * s)); }
  cx.restore();
}
function arrow(x1, y1, x2, y2, c, w) {
  const a = Math.atan2(y2 - y1, x2 - x1), hl = Math.max(7, w * 2.6);
  cx.strokeStyle = c; cx.fillStyle = c; cx.lineWidth = w; cx.lineCap = 'round';
  cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2 - Math.cos(a) * hl * 0.6, y2 - Math.sin(a) * hl * 0.6); cx.stroke();
  cx.beginPath(); cx.moveTo(x2, y2); cx.lineTo(x2 - hl * Math.cos(a - 0.45), y2 - hl * Math.sin(a - 0.45)); cx.lineTo(x2 - hl * Math.cos(a + 0.45), y2 - hl * Math.sin(a + 0.45)); cx.closePath(); cx.fill();
}
function drawHud() {
  // rose : vent et courant, en haut à gauche sous la barre de titre
  const x = 52, y = 128, R = 34;
  cx.fillStyle = 'rgba(19,32,40,.85)'; cx.beginPath(); cx.roundRect(x - 44, y - 48, 220, 96, 12); cx.fill();
  cx.strokeStyle = '#3c5562'; cx.lineWidth = 1; cx.beginPath(); cx.arc(x, y, R, 0, 7); cx.stroke();
  cx.fillStyle = '#8fb3bf'; cx.font = '600 11px Barlow'; cx.textAlign = 'center'; cx.fillText('N', x, y - R - 3); cx.textAlign = 'left';
  const gf = S.gustFactor(t, env.gusts), wk = Math.hypot(env.wind.x, env.wind.y) * gf / S.KN;
  if (wk > 0.2) {
    const a = Math.atan2(env.wind.x, env.wind.y); // direction vers laquelle il souffle
    arrow(x - Math.sin(a) * R * 0.9, y + Math.cos(a) * R * 0.9, x + Math.sin(a) * R * 0.7, y - Math.cos(a) * R * 0.7, '#9fd8ff', 3);
  }
  const ck = Math.hypot(env.current.x, env.current.y) / S.KN;
  if (ck > 0.05) {
    const a = Math.atan2(env.current.x, env.current.y);
    arrow(x - Math.sin(a) * R * 0.5, y + Math.cos(a) * R * 0.5, x + Math.sin(a) * R * 0.5, y - Math.cos(a) * R * 0.5, '#f0a35e', 2.5);
  }
  cx.fillStyle = '#e9f3f5'; cx.font = '600 15px Barlow';
  cx.fillText('Vent ' + fmt(wk, 0) + ' nd ' + card(cfg.wD), x + 48, y - 10);
  cx.fillStyle = gf > 1.12 ? '#ffd18a' : '#8fb3bf'; cx.font = '500 12px Barlow';
  cx.fillText(env.gusts ? (gf > 1.12 ? 'rafale' : 'rafales possibles') : 'établi', x + 48, y + 6);
  cx.fillStyle = '#f0c8a0'; cx.font = '600 13px Barlow';
  cx.fillText(ck > 0.05 ? 'Courant ' + fmt(ck) + ' nd → ' + card(cfg.cD) : 'Pas de courant', x + 48, y + 26);
}

// ---------- Instruments ----------
function updateUI() {
  const g = S.groundVelocity(boat, env);
  $('iSog').textContent = fmt(Math.hypot(g.x, g.y) / S.KN);
  $('iHdg').textContent = String(Math.round(((boat.psi / S.DEG) % 360 + 360) % 360)).padStart(3, '0');
  const F = S.forces(boat, ctrl, env, t).apparent;
  $('iAws').textContent = fmt(F.Va / S.KN, 0);
  const awa = Math.round(Math.atan2(F.vay, -F.vax) / S.DEG); // angle d'où vient le vent apparent
  $('iAwa').textContent = 'nd · ' + Math.abs(awa) + '° ' + (awa === 0 ? '' : awa < 0 ? 'Td' : 'Bd');
  const ds = S.dockState(boat, marina, env);
  const near = ds.gap < 30 && Math.abs(ds.lateral) < 15;
  $('iGap').textContent = near ? fmt(Math.max(0, ds.gap)) : '–';
  $('dGap').classList.toggle('alert', near && ds.gap < 0.6);
  $('iRud').textContent = Math.round(Math.abs(ctrl.rudder * 35)) + '° ' + (ctrl.rudder > 0.01 ? 'Td' : ctrl.rudder < -0.01 ? 'Bd' : '');
  ['P', 'S'].slice(0, NE).forEach((k, i) => {
    const l = ctrl.lever[i], a = Math.abs(l);
    const rpm = a < CRAN_END ? 800 : Math.round((800 + 2400 * (a - CRAN_END) / (1 - CRAN_END)) / 50) * 50;
    $('r' + k).textContent = boat.fouled[i] ? 'calé' : stopped ? 'coupé' : a < NEUTRAL ? 'N · 800 tr' : !gear[i] ? 'inverseur…' : (l > 0 ? 'AV ' : 'AR ') + rpm + ' tr';
  });
  updateButtons();
  audioEngines();
}

// ---------- Commandes ----------
function renderThrottles() {
  ['P', 'S'].slice(0, NE).forEach((k, i) => {
    const tr = $('t' + k), kn = $('k' + k), v = ctrl.lever[i], a = Math.abs(v);
    const hgt = tr.clientHeight - 44;
    kn.style.top = (22 + (1 - (v + 1) / 2) * hgt) + 'px';
    kn.textContent = a < NEUTRAL ? 'N' : a < CRAN_END ? (v > 0 ? 'AV lent' : 'AR lent') : (v > 0 ? 'AV ' : 'AR ') + Math.round((a - CRAN_END) / (1 - CRAN_END) * 100) + '%';
    kn.className = 'knob' + (boat && boat.fouled[i] ? ' dead' : a < NEUTRAL ? '' : v > 0 ? ' fwd' : ' rev');
  });
}
function setThrottle(i, v) {
  v = Math.max(-1, Math.min(1, v));
  const a = Math.abs(v);
  if (a < NEUTRAL) v = 0; else if (a < CRAN_END) v = Math.sign(v) * CRAN; // crans
  if (stopped) return;
  if (coupled) ctrl.lever = [v, v]; else ctrl.lever[i] = v;
  renderThrottles(); audioStart();
}
function stepLever(i, dir) {
  const l = ctrl.lever[i];
  let idx = 0, best = 9;
  LEVER_STEPS.forEach((v, j) => { const d = Math.abs(v - l); if (d < best) { best = d; idx = j; } });
  setThrottle(i, LEVER_STEPS.at(Math.max(0, Math.min(LEVER_STEPS.length - 1, idx + dir))));
}
['P', 'S'].forEach((k, i) => {
  const tr = $('t' + k);
  // Glisser = déplacement relatif depuis la position actuelle (pas de saut au toucher).
  // Toucher sans glisser = un cran au-dessus ou en dessous de la poignée.
  let drag = null;
  tr.addEventListener('pointerdown', e => {
    tr.setPointerCapture(e.pointerId); e.preventDefault(); audioStart();
    drag = { y: e.clientY, l: ctrl.lever[i], moved: false };
  });
  tr.addEventListener('pointermove', e => {
    if (!drag || !tr.hasPointerCapture(e.pointerId)) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 8) return;
    drag.moved = true;
    setThrottle(i, drag.l - dy / (tr.clientHeight - 44));
  });
  const end = e => {
    if (!drag) return;
    if (!drag.moved) {
      const k = $('k' + ['P', 'S'][i]).getBoundingClientRect();
      if (e.clientY < k.top) stepLever(i, 1); else if (e.clientY > k.bottom) stepLever(i, -1);
    }
    drag = null;
  };
  tr.addEventListener('pointerup', end);
  tr.addEventListener('pointercancel', () => drag = null);
});
$('btnCouple').onclick = () => { coupled = !coupled; $('btnCouple').setAttribute('aria-pressed', coupled); if (coupled) setThrottle(0, ctrl.lever[0]); };

const wheel = $('wheel'); let wheelStart = null;
function setRudder(v) {
  ctrl.rudder = Math.max(-1, Math.min(1, v));
  const rot = HELM === 'tiller' ? -ctrl.rudder * 38 + ' 0 40' : HELM === 'bars' ? ctrl.rudder * 35 : ctrl.rudder * 540; // roue : 1,5 tour de butée à butée
  $('wheelG').setAttribute('transform', 'rotate(' + rot + ')');
}
// barre franche, volant de console ou guidon selon l'embarcation
if (HELM === 'tiller') {
  $('helmTitle').textContent = 'Barre franche'; wheel.setAttribute('aria-label', 'Barre franche : poussez du côté opposé au virage');
  $('wheelG').innerHTML = '<path d="M-14 52H14" stroke-width="5" stroke="#7d8d94"/><circle r="8" fill="#cfe0e6" stroke="none" cy="40"/><path d="M0 40V-46" stroke-width="9"/><circle r="7" cy="-46" fill="#c2187a" stroke="none"/>';
} else if (HELM === 'bars') {
  $('helmTitle').textContent = 'Guidon'; wheel.setAttribute('aria-label', 'Guidon du jet-ski');
  $('wheelG').innerHTML = '<path d="M-50 0H50" stroke-width="8"/><path d="M-50-8V8M50-8V8" stroke-width="10"/><circle r="10" stroke-width="5"/>';
} else if (HELM === 'console') { $('helmTitle').textContent = 'Volant (oriente le hors-bord)'; }
{ const rs = document.querySelector('.rud span'); if (rs) rs.textContent = HELM === 'tiller' ? 'Safran' : HELM === 'console' ? 'Hors-bord' : HELM === 'bars' ? 'Jet' : SPEC.rudders.length > 1 ? 'Safrans' : 'Safran'; }
if (NE === 1) {
  $('thrTitle').innerHTML = BOATKEY === 'jetski' ? 'Gâchette et marche arrière' : 'Manette moteur <span>monolevier</span>';
  $('tS').parentElement.hidden = true; $('btnCouple').hidden = true;
  const eng = $('tP').parentElement.querySelector('.eng'); if (eng) eng.firstChild.textContent = 'Moteur';
}
if (SPEC.bow) {
  const blk = document.createElement('div'); blk.className = 'block';
  blk.innerHTML = '<h3>Propulseur d\u2019étrave</h3><div style="display:flex;gap:8px"><button class="act" id="bowL" style="flex:1;justify-content:center">◀ Bâbord</button><button class="act" id="bowR" style="flex:1;justify-content:center">Tribord ▶</button></div>';
  $('wheel').closest('.block').after(blk);
  for (const [id, v] of [['bowL', -1], ['bowR', 1]]) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); ctrl.bow = v; b.classList.add('ready'); }); const off = () => { ctrl.bow = 0; b.classList.remove('ready'); }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off); }
}
wheel.addEventListener('pointerdown', e => {
  wheel.setPointerCapture(e.pointerId);
  const r = wheel.getBoundingClientRect();
  wheelStart = { a: Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)), v: ctrl.rudder, acc: 0, x: e.clientX };
});
wheel.addEventListener('pointermove', e => {
  if (!wheelStart || !wheel.hasPointerCapture(e.pointerId)) return;
  const r = wheel.getBoundingClientRect();
  // barre franche : on la pousse à gauche pour venir à droite ; guidon : glisser à droite pour tourner à droite
  if (HELM === 'tiller') { setRudder(wheelStart.v - (e.clientX - wheelStart.x) / (r.width * 0.8)); return; }
  if (HELM === 'bars') { setRudder(wheelStart.v + (e.clientX - wheelStart.x) / (r.width * 0.8)); return; }
  const a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  let d = a - wheelStart.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
  wheelStart.acc += d; wheelStart.a = a;
  setRudder(wheelStart.v + wheelStart.acc / (3 * Math.PI));
});
wheel.addEventListener('pointerup', () => wheelStart = null);
$('btnCenter').onclick = () => setRudder(0);

const keys = {};
addEventListener('keydown', e => {
  if (!$('brief').hidden || !$('debrief').hidden) return;
  const k = e.key.toLowerCase();
  if (k === 'q') stepLever(0, 1);
  else if (k === 'a') stepLever(0, -1);
  else if (k === 'e') stepLever(1, 1);
  else if (k === 'd') stepLever(1, -1);
  else if (k === 'arrowright') setRudder(ctrl.rudder + 0.1);
  else if (k === 'arrowleft') setRudder(ctrl.rudder - 0.1);
  else if (k === ' ') { ctrl.lever = [0, 0]; renderThrottles(); }
  else return;
  e.preventDefault();
});

function setView(v) { view = v; $('vMap').setAttribute('aria-pressed', v === 'map'); $('vBoat').setAttribute('aria-pressed', v === 'boat'); }
$('vMap').onclick = () => setView('map'); $('vBoat').onclick = () => setView('boat');
$('btnPause').onclick = () => { if (!boat || !$('brief').hidden) return; paused = !paused; $('btnPause').textContent = paused ? 'Reprendre' : 'Pause'; audioEngines(); };
$('btnSound').onclick = () => { audio.on = !audio.on; $('btnSound').textContent = audio.on ? 'Son' : 'Muet'; if (audio.on) audioStart(); audioEngines(); };

// ---------- VHF de bord (exercice en solo) ----------
const BOAT = { name: 'MANA', mmsi: '205123456', call: 'ORMN4' };
const PORT = { name: 'Port École', ch: 9 };
const VCH = [6, 8, 9, 10, 12, 13, 14, 16, 67, 68, 69, 72, 73, 77];
let radio = {};
function radioReset() {
  STEPS = buildSteps();
  radio = { ch: 16, hi: true, dw: false, tx: false, step: 0, entered: false, busy: false, wrong16: false, err: 0 };
  $('vLog').innerHTML = '<div class="muted">Trafic radio</div>'; vRender();
}
function vRender() {
  $('vCh').textContent = String(radio.ch).padStart(2, '0');
  $('vHi').classList.toggle('on', radio.hi); $('vLo').classList.toggle('on', !radio.hi);
  $('vDw').classList.toggle('on', radio.dw); $('vDwB').classList.toggle('on', radio.dw); $('vHL').classList.toggle('on', !radio.hi);
  $('vTx').classList.toggle('on', radio.tx); $('vPtt').classList.toggle('tx', radio.tx);
  if (!radio.tx && !radio.busy) $('vMsg').textContent = radio.ch === 16 ? 'VEILLE CANAL 16' : 'CANAL ' + radio.ch + (radio.dw ? ' · DW 16' : '');
}
function vLog(txt, who) { const d = document.createElement('div'); d.className = who; d.textContent = txt; $('vLog').prepend(d); }
function vSetCh(c) { if (radio.tx) return; radio.ch = c; vRender(); beep('ok'); }
$('vUp').onclick = () => vSetCh(VCH[(VCH.indexOf(radio.ch) + 1) % VCH.length]);
$('vDown').onclick = () => vSetCh(VCH[(VCH.indexOf(radio.ch) - 1 + VCH.length) % VCH.length]);
$('v16').onclick = () => vSetCh(radio.ch === 16 ? 9 : 16);
$('vHL').onclick = () => { radio.hi = !radio.hi; vRender(); };
$('vDwB').onclick = () => { radio.dw = !radio.dw; vRender(); };
function vToggle(open) { $('vhf').hidden = !open; $('btnVhf').setAttribute('aria-pressed', open); }
$('btnVhf').onclick = () => vToggle($('vhf').hidden); $('vClose').onclick = () => vToggle(false);

// la capitainerie répond : texte à l'écran + voix de synthèse si disponible
function speak(txt) {
  try {
    const u = new SpeechSynthesisUtterance(txt); u.lang = 'fr-FR'; u.rate = 1.05; u.pitch = 0.9;
    const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('fr')); if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
}
function answer(txt, ch, delay = 1600) {
  radio.busy = true;
  setTimeout(() => {
    if (!(radio.ch === ch || (radio.dw && ch === 16))) { radio.busy = false; vLog('(appel manqué : vous n’étiez plus sur le canal ' + ch + ')', 'muted'); return; }
    $('vRx').classList.add('on'); $('vPtt').classList.add('rx'); $('vMsg').textContent = 'RÉCEPTION CANAL ' + ch;
    vLog('Capitainerie : « ' + txt + ' »', 'them'); speak(txt); beep('ok');
    setTimeout(() => { $('vRx').classList.remove('on'); $('vPtt').classList.remove('rx'); radio.busy = false; vRender(); }, 2600 + txt.length * 45);
  }, delay);
}
const B = BOAT.name, BB = B + ', ' + B;
// dialogues VHF : adaptés à l'exercice (arrivée à la pendille, long-side, départ) et au bateau
const DIMS = { cata: ['catamaran', '12,80', '7,70', '1,25'], roue: ['voilier', '11,60', '3,90', '1,90'], franche: ['voilier', '7,60', '2,60', '1,40'], horsbord: ['semi-rigide', '6', '2,40', '0,50'], jetski: ['jet-ski', '3,30', '1,20', '0,30'] }[BOATKEY];
function buildSteps() {
  const dimTxt = DIMS[0] + ' de ' + DIMS[1] + ' mètres sur ' + DIMS[2] + ', tirant d\u2019eau ' + DIMS[3] + ' mètre';
  const call = { ask: 'Premier appel à la capitainerie',
    good: 'Capitainerie ' + PORT.name + ', ici ' + B + ', ' + B + ', à vous.',
    bad: ['Allô la capitainerie ? C\u2019est le ' + DIMS[0] + ' qui ' + (mode === 'depart' ? 'part' : 'arrive') + '.', B + ' appelle, quelqu\u2019un m\u2019entend ?'],
    why: 'On nomme la station appelée, puis « ici » et son propre nom deux fois, et on termine par « à vous ».',
    reply: B + ', ici capitainerie de ' + PORT.name + ', je vous écoute, à vous.' };
  if (mode === 'depart') return [call,
    { ask: 'Annoncer le départ', good: B + ', nous quittons le ponton d\u2019accueil, la place est réglée, nous sortons du port, à vous.',
      bad: ['On s\u2019en va, salut !', B + ', est-ce qu\u2019il fera beau cet après-midi ? À vous.'],
      why: 'On annonce que l\u2019on libère la place et que l\u2019on sort : la capitainerie peut la réattribuer et prévenir du trafic.',
      reply: B + ', capitainerie, bien noté, la place est libérée. Pas de trafic dans le chenal, bonne navigation, à vous.', task: 'Départ annoncé. Larguez dans l\u2019ordre et sortez sur la garde avant.' },
    { ask: 'Terminer', good: 'Bien reçu, merci, ' + B + ', terminé.', bad: ['OK.', 'À vous.'], why: 'On termine la conversation par « terminé ».', reply: 'Capitainerie, terminé.' }];
  const ls = mode === 'longside' || (mode === 'libre' && BOATKEY !== 'cata');
  return [call,
    { ask: 'Votre demande', good: B + ', ' + dimTxt + ', nous demandons une place pour deux nuits, à vous.',
      bad: ['On voudrait une place pour ce soir, à vous.', 'Bonjour, nous sommes quatre à bord et nous aimerions dîner au port ce soir, à vous.'],
      why: 'La capitainerie a besoin de la longueur, de la largeur et du tirant d\u2019eau pour choisir la place, et de la durée du séjour.',
      reply: ls ? B + ', capitainerie. Ponton d\u2019accueil, le long du quai à l\u2019est, après les voiliers, à couple de personne. Pare-battages côté quai, le marinier prendra vos amarres. À vous.'
                : B + ', capitainerie. Place Charlie quatorze, ponton C, cul à quai à la pendille, première place libre à bâbord en entrant. Pare-battages des deux bords, le marinier vous attend. À vous.',
      task: ls ? 'Ponton d\u2019accueil attribué, le long du quai à l\u2019est. Collationnez, puis entrez au port.' : 'Place C 14 attribuée : cul à quai à la pendille, première place libre à bâbord en entrant. Collationnez, puis entrez au port.' },
    { ask: 'Collationner (répéter les instructions)',
      good: ls ? 'Ponton d\u2019accueil, le long du quai à l\u2019est, pare-battages côté quai. Bien compris, merci, ' + B + ', terminé.' : 'Place C 14, ponton C, cul à quai à la pendille, à bâbord en entrant. Bien compris, merci, ' + B + ', terminé.',
      bad: ['OK merci, à tout de suite.', 'Bien reçu, terminé.'],
      why: 'On répète les instructions reçues : la capitainerie vérifie ainsi qu\u2019il n\u2019y a pas d\u2019erreur sur la place.',
      reply: 'Capitainerie, c\u2019est correct. Bonne arrivée, terminé.',
      task: ls ? 'Entrez au port et accostez au ponton d\u2019accueil, le long du quai.' : 'Entrez dans le port et présentez la poupe à la place C 14, entre les deux pendilles magenta.' }];
}
let STEPS = buildSteps();
function shuffle(a) { return a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]); }
function composer() {
  const st = STEPS[radio.step];
  if (!st) { vLog('Vous : (émission sans destinataire)', 'me'); toast(mode === 'depart' ? 'La capitainerie a déjà noté votre départ' : 'La capitainerie vous a déjà attribué votre place'); return; }
  if (radio.ch === 16 && radio.step === 0 && !radio.wrong16) {
    radio.wrong16 = true; radio.err += 5; addEvent('Capitainerie appelée sur le canal 16 au lieu du 9', -5);
    vLog('Vous : appel de la capitainerie sur le 16', 'me');
    answer('Navire appelant la capitainerie, dégagez sur le canal neuf.', 16); return;
  }
  if (radio.ch !== PORT.ch && radio.ch !== 16) { vLog('Vous : appel sur le canal ' + radio.ch, 'me'); setTimeout(() => toast('Pas de réponse sur le canal ' + radio.ch + ' : vérifiez le canal de la capitainerie dans le guide du port'), 1800); return; }
  if (radio.ch === 16) { vLog('Vous : appel sur le 16', 'me'); answer('Navire appelant la capitainerie, dégagez sur le canal neuf.', 16); return; }
  const box = $('vdlgBody');
  box.innerHTML = '<h2>' + st.ask + '</h2><p>Qu’avez-vous dit à la radio ?</p><div class="opts"></div>';
  for (const txt of shuffle([st.good, ...st.bad])) {
    const b = document.createElement('button'); b.className = 'chip'; b.style.textAlign = 'left'; b.style.width = '100%'; b.textContent = '« ' + txt + ' »';
    b.onclick = () => {
      $('vdlg').hidden = true; vLog('Vous : « ' + txt + ' »', 'me');
      if (txt === st.good) {
        radio.step++; answer(st.reply, PORT.ch);
        if (st.task) setTimeout(() => setTask(st.task), 2000);
        if (radio.step === 3 && mode === 'vhf') setTimeout(finishVhf, 4200);
        if (radio.step === 3) addEvent(mode === 'depart' ? 'Départ annoncé en VHF' : 'Arrivée annoncée en VHF, place attribuée et collationnée', 0);
      } else {
        radio.err += 3; addEvent('Message radio incomplet : « ' + txt.slice(0, 40) + (txt.length > 40 ? '…' : '') + ' »', -3);
        answer(radio.step === 0 ? 'Station appelant la capitainerie, répétez votre nom, à vous.' : B + ', capitainerie, répétez votre message, à vous.', PORT.ch);
        toast(st.why);
      }
    };
    box.querySelector('.opts').append(b);
  }
  $('vdlg').hidden = false;
}
const vPtt = $('vPtt');
vPtt.addEventListener('pointerdown', e => { if (radio.busy) { toast('La capitainerie parle : attendez la fin du message'); return; } vPtt.setPointerCapture(e.pointerId); radio.tx = true; $('vMsg').textContent = 'ÉMISSION CANAL ' + radio.ch + (radio.hi ? ' 25W' : ' 1W'); vRender(); audioStart(); });
const vUp = () => { if (!radio.tx) return; radio.tx = false; vRender(); composer(); };
vPtt.addEventListener('pointerup', vUp); vPtt.addEventListener('pointercancel', vUp);


// ---------- progression vers le port d'attache ----------
function saveProgress(id, sc, st) {
  try { const p = JSON.parse(localStorage.getItem('manasail.progress') || '{}'); const o = p[id] || {}; if (!o.best || sc > o.best) p[id] = { best: sc, stars: st, date: Date.now() }; localStorage.setItem('manasail.progress', JSON.stringify(p)); } catch (e) {}
}
const onSite = /github\.io$|manaquestexperience\.com$|^localhost$/.test(location.hostname);
for (const el of document.querySelectorAll('.toPort')) { el.hidden = !onSite; el.onclick = () => { location.href = 'index.html'; }; }

// ---------- Briefing ----------
const SCN = () => SCENARIOS.find(s => s.id === cfg.id) || { name: 'Conditions libres' };
const ORIG = { h2: null };
function renderBrief() {
  if (!ORIG.h2) { ORIG.h2 = $('brief').querySelector('h2').textContent; ORIG.lead = $('brief').querySelector('.lead').textContent; ORIG.p = ['p1', 'p2', 'p3'].map(id => $(id).parentElement.lastChild.textContent); }
  $('brief').querySelector('h2').textContent = ORIG.h2; $('brief').querySelector('.lead').textContent = ORIG.lead; ['p1', 'p2', 'p3'].forEach((id, i) => { $(id).parentElement.lastChild.textContent = ORIG.p[i]; });
  for (const b of $('modeSel').querySelectorAll('button')) { b.setAttribute('aria-pressed', b.dataset.mode === mode); b.disabled = (BOATKEY !== 'cata' && (b.dataset.mode === 'full' || b.dataset.mode === 'vhf')) || (BOATKEY === 'jetski' && (b.dataset.mode === 'longside' || b.dataset.mode === 'depart')); }
  if (mode === 'depart') { $('p1').parentElement.lastChild.textContent = 'Pare-battages côté quai, un gros à l\u2019avant (point de pivot)'; $('p2').parentElement.lastChild.textContent = 'Garde avant tournée en double, pour la larguer du bord'; $('p3').parentElement.lastChild.textContent = 'Plan d\u2019eau dégagé derrière vous, équipage briefé'; }
  if (mode === 'longside') { $('p1').parentElement.lastChild.textContent = 'Pare-battages du côté du quai, à la bonne hauteur'; $('p2').parentElement.lastChild.textContent = 'Amarres avant, arrière et gardes préparées côté quai'; $('p3').parentElement.lastChild.textContent = 'Équipier au milieu du bateau avec la garde, prêt à descendre (sans sauter)'; }
  if (BOATKEY !== 'cata' || mode === 'longside' || mode === 'depart') { $('brief').querySelector('h2').textContent = (mode === 'depart' ? 'Départ sur garde · ' : mode === 'longside' ? 'Accostage long-side · ' : 'Navigation libre · ') + BOATS[BOATKEY].name; $('brief').querySelector('.lead').textContent = BOATS[BOATKEY].txt + (mode === 'depart' ? ' Vous êtes amarré long-side, tribord au quai, et le vent de sud vous plaque contre lui. Quittez la place sur la garde avant sans frotter.' : mode === 'longside' ? ' Accostez le long du quai au ponton d\u2019accueil, faites passer les amarres et les gardes, coupez le moteur.' : ' Entrez dans le port, essayez les places, sortez, recommencez : pas de points.'); $('boatNote').hidden = false; $('boatNote').textContent = BOATKEY === 'cata' ? '' : 'La pendille et l\u2019appel VHF notés se font au catamaran ; ici : accostage long-side noté ou navigation libre.'; $('boatNote').hidden = BOATKEY === 'cata'; }
  $('btnGo').textContent = mode === 'libre' ? 'Naviguer' : mode === 'vhf' ? 'Prendre la VHF' : 'Larguer les amarres';
  const list = $('scnList'); list.innerHTML = '';
  for (const sc of SCENARIOS) {
    const b = document.createElement('button'); b.setAttribute('aria-pressed', cfg.id === sc.id);
    b.textContent = sc.name; const sm = document.createElement('small'); sm.textContent = sc.note; b.append(sm);
    b.onclick = () => { cfg = { ...cfg, ...sc }; renderBrief(); };
    list.append(b);
  }
  $('wS').value = cfg.wS; $('wD').value = cfg.wD; $('cS').value = cfg.cS; $('cD').value = cfg.cD;
  $('wSo').textContent = cfg.wS + ' nd'; $('wDo').textContent = card(cfg.wD) + ' · ' + cfg.wD + '°';
  $('cSo').textContent = fmt(+cfg.cS) + ' nd'; $('cDo').textContent = card(cfg.cD) + ' · ' + cfg.cD + '°';
  $('tGust').setAttribute('aria-pressed', !!cfg.gust); $('tLoad').setAttribute('aria-pressed', !!cfg.loaded); $('tHelp').setAttribute('aria-pressed', !!cfg.help);
}
for (const id of ['wS', 'wD', 'cS', 'cD']) $(id).addEventListener('input', e => { cfg[id] = +e.target.value; cfg.id = 'libre'; renderBrief(); });
$('tGust').onclick = () => { cfg.gust = !cfg.gust; renderBrief(); };
$('tLoad').onclick = () => { cfg.loaded = !cfg.loaded; renderBrief(); };
$('tHelp').onclick = () => { cfg.help = !cfg.help; renderBrief(); };
function start() {
  try { localStorage.setItem('manasail.cfg', JSON.stringify(cfg)); } catch (e) {}
  $('scnName').textContent = (mode === 'depart' ? 'Départ sur garde' : mode === 'longside' ? 'Accostage long-side' : mode === 'libre' ? 'Navigation libre' : mode === 'vhf' ? 'Appel à la capitainerie' : 'Amarrage à la pendille') + ' · ' + BOATS[BOATKEY].name + ' · ' + SCN().name + (cfg.loaded ? ' · chargé' : '');
  newRun(); setRudder(0); renderThrottles();
  $('brief').hidden = true; $('debrief').hidden = true; paused = false; $('btnPause').textContent = 'Pause';
  audioStart(); audioEngines();
}
$('btnGo').onclick = start;
for (const b of $('modeSel').querySelectorAll('button')) b.onclick = () => { mode = b.dataset.mode; history.replaceState(null, '', '?mode=' + mode + '&boat=' + BOATKEY); renderBrief(); };
$('btnMenu').onclick = () => { paused = true; $('debrief').hidden = true; $('brief').hidden = false; renderBrief(); audioEngines(); };
$('btnReset').onclick = () => { newRun(); setRudder(0); renderThrottles(); paused = false; audioEngines(); };
$('btnFree').onclick = () => { mode = 'libre'; history.replaceState(null, '', '?mode=libre&boat=' + BOATKEY); start(); };
$('btnRetry').onclick = start;
$('btnConditions').onclick = () => { $('debrief').hidden = true; $('brief').hidden = false; renderBrief(); };

renderBrief(); resize(); newRun(); renderThrottles(); setRudder(0);
addEventListener('resize', renderThrottles);
// point d'accès pour les tests automatiques
window.__manasail = { place(x, y, h) { Object.assign(boat, { x, y, psi: h * S.DEG, u: 0, v: 0, r: 0 }); }, state: () => ({ phase, score, events, stopped: !!stopped }) };
requestAnimationFrame(loop);
}
