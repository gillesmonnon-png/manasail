{
const S = Sail, $ = id => document.getElementById(id);
const fmt = (n, d = 1) => n.toFixed(d).replace('.', ',');
const DEG = S.DEG, KN = S.KN;

// ---------- scénario ----------
const TWD = 225; // vent de sud-ouest
let cfg = { loaded: false, hard: false };
function twsAt(t) {
  const base = 14, peak = cfg.hard ? 24 : 20;
  const k = Math.min(1, Math.max(0, (t - 35) / 45)), ramp = base + (peak - base) * k * k * (3 - 2 * k);
  const gust = t > 55 ? Math.max(0, 0.6 * Math.sin(t * 0.23) + 0.4 * Math.sin(t * 0.61 + 1.1)) * (cfg.hard ? 5 : 4) : 0;
  return ramp + gust;
}

// ---------- état ----------
let b, env, t, paused = true, events, score, clutch, active, pilot, rudder, trail, flags, prep, done;
const ROPE = { drisse: '#e9eef2', r1a: '#d23a2f', r1e: '#d23a2f', r2a: '#2f9e5b', r2e: '#2f9e5b', balancine: '#f0c419', halebas: '#3b6fd6', enrouleur: '#a368c9', ecouteGV: '#ffffff', ecouteGe: '#e67e22' };

function newRun() {
  b = S.makeYacht(S.MONO38, { headingDeg: 180, u: 3, loaded: cfg.loaded });
  env = { twd: TWD, tws: twsAt };
  t = 0; events = []; score = 100; trail = []; done = false;
  clutch = {}; for (const k in S.LINES) clutch[k] = false;
  active = null; pilot = { on: false, hdg: 180 }; rudder = 0;
  flags = { last: {}, stable: 0, bulletin: false, heelT: 0 };
  prep = ['p1', 'p2', 'p3'].map(id => $(id).checked);
  const names = ['Gilets et longes non capelés', 'Bosses de ris non préparées', 'Rôles non répartis'];
  prep.forEach((ok, i) => { if (!ok) addEvent(names[i], -5); });
  // bateau à peu près équilibré au départ
  for (let i = 0; i < 120 * 8; i++) { S.step(b, { rudder: pilotRudder() }, env, 0, 1 / 120); }
  setTask('Vous remontez au près, tribord amures. Restez attentif à la météo.');
  $('vLog').innerHTML = '<div style="border-left-color:#555">Aucun message reçu</div>';
  $('iScore').textContent = score;
  buildLines(); setPilot(true);
}
function addEvent(txt, pts) { events.push({ t, txt, pts }); score = Math.max(0, score + pts); $('iScore').textContent = score; }
function setTask(s) { $('task').textContent = s; }
let toastT; function toast(m, k = '') { const el = $('toast'); el.textContent = m; el.className = 'toast on ' + k; clearTimeout(toastT); toastT = setTimeout(() => el.className = 'toast', 3000); }
function once(key, secs) { if (t - (flags.last[key] ?? -99) < secs) return false; flags.last[key] = t; return true; }

// ---------- son ----------
let actx = null;
function beep(f = 880, d = 0.08, g = 0.06) { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), a = actx.createGain(); o.frequency.value = f; a.gain.value = g; o.connect(a); a.connect(actx.destination); o.start(); o.stop(actx.currentTime + d); } catch (e) {} }
function speak(txt) { try { const u = new SpeechSynthesisUtterance(txt); u.lang = 'fr-FR'; u.rate = 1.05; const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('fr')); if (v) u.voice = v; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }

// ---------- bouts ----------
const ORDER = { bd: ['drisse', 'r1a', 'r1e', 'r2a', 'r2e'], td: ['balancine', 'halebas', 'enrouleur', 'ecouteGV', 'ecouteGe'] };
function buildLines() {
  for (const [col, names] of Object.entries(ORDER)) {
    const box = $(col === 'bd' ? 'colBd' : 'colTd');
    box.querySelectorAll('.line').forEach(e => e.remove());
    for (const n of names) {
      const d = S.LINES[n], el = document.createElement('div'); el.className = 'line'; el.id = 'L-' + n;
      el.innerHTML = '<div class="nm"><span class="rope" style="background:' + ROPE[n] + '"></span>' + d.label + '</div><div class="ld"></div>' +
        '<div class="bar"><i></i>' + (n === 'drisse' ? '<u style="left:' + (S.MONO38.reefMark[1] * 100) + '%"></u><u style="left:' + (S.MONO38.reefMark[2] * 100) + '%"></u>' : '') + '</div>' +
        '<div class="st"></div><div class="btns"><button class="clutch' + (d.clutch ? '' : ' na') + '">Bloqué</button><button class="ease">◀ Choquer</button><button class="trim">Border ▶</button></div>';
      box.append(el);
      const [cb, eb, tb] = el.querySelectorAll('button');
      cb.onclick = () => { clutch[n] = !clutch[n]; beep(clutch[n] ? 520 : 700, 0.05); renderLines(); };
      for (const [btn, act] of [[eb, 'out'], [tb, 'in']]) {
        btn.addEventListener('pointerdown', e => { btn.setPointerCapture(e.pointerId); active = { name: n, action: act }; btn.classList.add('on'); });
        const up = () => { if (active && active.name === n) active = null; btn.classList.remove('on'); };
        btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
      }
    }
  }
  renderLines();
}
const lineMsg = {};
function status(n) {
  const L = b.ln, M = S.MONO38;
  switch (n) {
    case 'drisse': return L.drisse > 0.985 ? 'GV en tête de mât' : Math.abs(L.drisse - M.reefMark[1]) < 0.02 ? 'sur la marque du ris 1' + (b.luffTight ? ', étarquée' : '') : Math.abs(L.drisse - M.reefMark[2]) < 0.02 ? 'sur la marque du ris 2' + (b.luffTight ? ', étarquée' : '') : L.drisse < 0.05 ? 'affalée' : 'choquée à ' + Math.round(L.drisse * 100) + ' %';
    case 'r1a': case 'r2a': return L[n] > 0.97 ? 'amure crochetée' : L[n] > 0.02 ? 'en cours' : 'libre';
    case 'r1e': case 'r2e': return L[n] > 0.97 ? 'empointure bordée' : L[n] > 0.02 ? 'en cours' : 'libre';
    case 'balancine': return L.balancine > 0.6 ? 'reprise, elle tient la bôme' : 'molle';
    case 'halebas': return L.halebas > 0.6 ? 'étarqué' : L.halebas < 0.2 ? 'choqué' : 'mi-tension';
    case 'enrouleur': return L.enrouleur < 0.03 ? 'génois déroulé' : 'génois roulé à ' + Math.round(L.enrouleur * 100) + ' %';
    case 'ecouteGV': return 'bôme à ' + Math.round(S.boomAngle(b)) + '° de l\u2019axe';
    case 'ecouteGe': return 'génois à ' + Math.round(S.genoaAngle(b)) + '° de l\u2019axe';
  }
}
function renderLines() {
  for (const n in S.LINES) {
    const el = $('L-' + n); if (!el) continue;
    el.querySelector('.bar i').style.width = (b.ln[n] * 100) + '%';
    const cb = el.querySelector('.clutch'); cb.textContent = clutch[n] ? 'Ouvert' : 'Bloqué'; cb.classList.toggle('open', clutch[n]);
    const st = el.querySelector('.st'), m = lineMsg[n];
    st.textContent = m && t - m.t < 2.5 ? m.txt : status(n); st.classList.toggle('warn', !!(m && t - m.t < 2.5));
    el.classList.toggle('blocked', !!(m && t - m.t < 2.5)); el.classList.toggle('running', !!flags['run' + n] && t - flags['run' + n] < 0.6);
  }
}

// ---------- pilote et barre ----------
function pilotRudder() { if (!pilot || !pilot.on) return rudder; let e = (pilot.hdg * DEG - b.psi); e = Math.atan2(Math.sin(e), Math.cos(e)); return Math.max(-1, Math.min(1, 2.5 * e - 1.4 * b.r)); }
function setPilot(on) { pilot.on = on; if (on) pilot.hdg = Math.round(((b.psi / DEG) % 360 + 360) % 360); $('pOn').textContent = on ? 'Pilote : cap ' + String(pilot.hdg).padStart(3, '0') + '°' : 'Pilote : non'; $('pOn').classList.toggle('on', on); }
$('pOn').onclick = () => setPilot(!pilot.on);
$('pM').onclick = () => { if (!pilot.on) setPilot(true); pilot.hdg = (pilot.hdg + 355) % 360; setPilot(true); };
$('pP').onclick = () => { if (!pilot.on) setPilot(true); pilot.hdg = (pilot.hdg + 5) % 360; setPilot(true); };
$('pC').onclick = () => { setPilot(false); rudder = 0; };
const wheel = $('wheel'); let wS = null;
wheel.addEventListener('pointerdown', e => { wheel.setPointerCapture(e.pointerId); if (pilot.on) setPilot(false); const r = wheel.getBoundingClientRect(); wS = { a: Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2), v: rudder, acc: 0 }; });
wheel.addEventListener('pointermove', e => { if (!wS) return; const r = wheel.getBoundingClientRect(); const a = Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); let d = a - wS.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; wS.acc += d; wS.a = a; rudder = Math.max(-1, Math.min(1, wS.v + wS.acc / (3 * Math.PI))); });
wheel.addEventListener('pointerup', () => wS = null);

// ---------- boucle ----------
let last = 0, acc = 0, uiAcc = 0, F = null;
function loop(ts) {
  const dt = Math.min(0.1, (ts - last) / 1000 || 0); last = ts;
  if (!paused && b) {
    acc += dt;
    while (acc >= 1 / 120) { F = S.step(b, { rudder: pilotRudder() }, env, t, 1 / 120); t += 1 / 120; acc -= 1 / 120; }
    crewWork(dt); rules(dt);
  }
  if (b) { draw(); }
  if ((uiAcc += dt) > 0.1) { uiAcc = 0; if (b) ui(); }
  requestAnimationFrame(loop);
}
function crewWork(dt) {
  if (!F) F = S.forces(b, { rudder: 0 }, env, t);
  for (const n in S.LINES) {
    const isActive = active && active.name === n;
    const speed = (n[0] === 'r' && !prep[1]) ? 0.5 : 1; // bosses emmêlées : plus lent
    const r = S.workLine(b, n, isActive ? active.action : null, clutch[n], F, dt * speed);
    for (const e of r.events) { if (e.pts) { addEvent(e.txt, e.pts); toast(e.txt, 'bad'); beep(160, 0.25, 0.1); } else { toast(e.txt, 'good'); beep(990); } }
    if (r.blocked && isActive && r.why && r.why !== 'Drisse étarquée') { lineMsg[n] = { t, txt: r.why }; if (once('why' + n, 2.5)) toast(r.why); }
    if (r.why && !r.blocked && isActive) lineMsg[n] = { t, txt: r.why };
    if (r.running) { flags['run' + n] = t; if (once('run' + n, 6)) { addEvent((S.LINES[n].label) + ' a filé : bloqueur ouvert sans tenir le bout', -5); toast(S.LINES[n].label + ' file ! Refermez le bloqueur', 'bad'); beep(200, 0.3, 0.12); } }
  }
  for (const e of S.boomPhysics(b, dt)) { addEvent(e.txt, e.pts); toast(e.txt, 'bad'); beep(120, 0.4, 0.14); }
}
function rules(dt) {
  if (!F) return;
  const heel = Math.abs(b.heel) / DEG, side = F.side;
  // bulletin météo spécial à la VHF
  if (!flags.bulletin && t > 20) {
    flags.bulletin = true;
    const txt = 'Sécurité, sécurité, sécurité. Bulletin météo spécial : vent de sud-ouest forcissant 5 à 6, rafales 7 dans l\u2019heure.';
    const d = document.createElement('div'); d.textContent = 'Canal 16 · ' + txt; $('vLog').innerHTML = ''; $('vLog').append(d);
    $('vMsg').textContent = 'RÉCEPTION · SÉCURITÉ'; $('btnVhf').setAttribute('aria-pressed', 'true'); $('vhf').hidden = false;
    beep(1500, 0.15); setTimeout(() => beep(1500, 0.15), 250); speak(txt);
    setTask('Avis de coup de vent : prenez un ris dans la grand-voile avant d\u2019être surtoilé, puis reprenez votre route au près.');
    setTimeout(() => { $('vMsg').textContent = 'VEILLE CANAL 16 · DW'; $('vhf').hidden = true; $('btnVhf').setAttribute('aria-pressed', 'false'); }, 10000);
  }
  // gîte excessive et départ au lof
  if (heel > 30) { flags.heelT += dt; if (flags.heelT > 2 && once('heel', 6)) { addEvent('Gîte excessive (' + Math.round(heel) + '°) : bateau surtoilé', -3); toast('Gîte ' + Math.round(heel) + '° : vous êtes surtoilé', 'bad'); } } else flags.heelT = 0;
  if (heel > 28 && side * b.r / DEG > 4 && once('lof', 10)) { addEvent('Départ au lof : le safran a décroché', -8); toast('Départ au lof ! Le bateau remonte dans le vent', 'bad'); beep(140, 0.4, 0.12); }
  // réussite : ris pris, gréement rangé, bateau tenu au près sans trop de gîte
  const ms = S.mainState(b), L = b.ln;
  const tidy = ms.reef >= 1 && b.luffTight && L.balancine < 0.3 && L.halebas > 0.5 && b.boomDrop < 0.3;
  const sailing = heel < 25 && b.u > 2 && Math.abs(F.awa) < 70 && Math.abs(F.awa) > 20 && F.tws > 17;
  if (tidy && sailing) flags.stable += dt; else flags.stable = 0;
  if (tidy && !flags.tidyMsg) { flags.tidyMsg = true; toast('Ris ' + ms.reef + ' pris et gréement rangé : tenez le cap au près', 'good'); beep(1200); }
  if (flags.stable > 10 && !done) finish();
}
function finish() {
  done = true; paused = true;
  const ms = S.mainState(b);
  addEvent('Ris ' + ms.reef + ' pris, bateau tenu au près dans ' + Math.round(F.tws) + ' nœuds', 0);
  const st = score >= 90 ? 3 : score >= 70 ? 2 : score >= 50 ? 1 : 0;
  $('dTitle').textContent = st >= 2 ? 'Ris pris proprement' : st ? 'Ris pris, mais avec des frayeurs' : 'Ris pris… dans la douleur';
  $('dStars').textContent = '★'.repeat(st) + '☆'.repeat(3 - st); $('dScore').textContent = score;
  saveProgress('prise-ris-1', score, st);
  $('dSub').textContent = 'points · ' + Math.floor(t / 60) + ' min ' + String(Math.round(t % 60)).padStart(2, '0') + ' s';
  $('dEvents').innerHTML = '';
  for (const e of events) { const li = document.createElement('li'), a = document.createElement('span'), x = document.createElement('b'); a.textContent = e.txt; x.textContent = e.pts ? e.pts : '✓'; x.className = e.pts < 0 ? 'neg' : 'pos'; li.append(a, x); $('dEvents').append(li); }
  const has = s => events.some(e => e.txt.includes(s)), tips = [];
  if (has('bôme')) tips.push('Toujours reprendre la balancine avant de choquer la drisse : c\u2019est elle qui tient la bôme.');
  if (has('filé')) tips.push('Pour choquer un bout chargé, prenez-le au winch avant d\u2019ouvrir le bloqueur, et refermez dès que c\u2019est fait.');
  if (has('Empointure')) tips.push('L\u2019amure d\u2019abord, puis on réétarque la drisse, et seulement ensuite l\u2019empointure.');
  if (has('Gîte') || has('lof')) tips.push('On prend un ris quand on se pose la question : dès le bulletin, avant que la gîte ne dépasse 25°.');
  if (prep.some(p => !p)) tips.push('Gilets, bosses claires et rôles répartis avant la manœuvre : c\u2019est ce qui la rend calme.');
  if (!tips.length) tips.push('Propre. Essayez le coup de vent plus fort, ou enchaînez le ris 2 et un peu de génois roulé.');
  $('dTips').innerHTML = ''; for (const s of tips) { const li = document.createElement('li'); li.textContent = s; $('dTips').append(li); }
  $('debrief').hidden = false; beep(880, 0.12); setTimeout(() => beep(1320, 0.18), 150);
}

// ---------- affichage ----------
function ui() {
  if (!F) return;
  const g = S.groundVel(b);
  $('iSog').textContent = fmt(Math.hypot(g.x, g.y) / KN);
  $('iHdg').textContent = String(Math.round(((b.psi / DEG) % 360 + 360) % 360)).padStart(3, '0');
  $('iAws').textContent = fmt(F.aws, 0); $('iAwa').textContent = 'nd · ' + Math.round(Math.abs(F.awa)) + '° ' + (F.awa >= 0 ? 'Td' : 'Bd');
  $('iTws').textContent = fmt(F.tws, 0);
  const heel = Math.abs(b.heel) / DEG; $('iHeel').textContent = Math.round(heel);
  $('dHeel').className = 'dial heel' + (heel > 30 ? ' bad' : heel > 25 ? ' warn' : '');
  $('iRud').textContent = Math.round(Math.abs(pilotRudder() * 35)) + '° ' + (pilotRudder() > 0.02 ? 'Td' : pilotRudder() < -0.02 ? 'Bd' : '');
  $('wheelG').setAttribute('transform', 'rotate(' + (pilotRudder() * 540) + ')');
  const ms = S.mainState(b); $('iMain').textContent = ms.reef ? 'ris ' + ms.reef : b.ln.drisse > 0.985 ? 'pleine' : 'en cours de réduction';
  renderLines(); drawHeel(heel);
}
function drawHeel(h) {
  const c = $('heelCv'), x = c.getContext('2d'), W = c.width, H = c.height; x.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H - 10, R = H - 22;
  const arc = (a0, a1, col) => { x.strokeStyle = col; x.lineWidth = 12; x.beginPath(); x.arc(cx, cy, R, -Math.PI / 2 + a0 * DEG, -Math.PI / 2 + a1 * DEG); x.stroke(); };
  arc(-45, -30, '#a3241a'); arc(-30, -25, '#b07c12'); arc(-25, 25, '#1f4f5e'); arc(25, 30, '#b07c12'); arc(30, 45, '#a3241a');
  const a = (-90 + Math.max(-45, Math.min(45, b.heel / DEG))) * DEG;
  x.strokeStyle = '#fff'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4)); x.stroke();
}

// vue cockpit : profil de la grand-voile
const pf = $('pf');
function drawProfile() {
  const r = pf.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (pf.width !== Math.round(r.width * dpr)) { pf.width = Math.round(r.width * dpr); pf.height = Math.round(r.height * dpr); }
  const x = pf.getContext('2d'), W = r.width, H = r.height; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const L = b.ln, M = S.MONO38, base = H - 26, mastX = W * 0.42, top = 12, mh = base - 18 - top;
  // mer et coque
  x.fillStyle = '#3f7f95'; x.fillRect(0, base + 8, W, H);
  x.fillStyle = '#f4f6f6'; x.beginPath(); x.moveTo(W * 0.18, base - 4); x.lineTo(W * 0.82, base - 4); x.lineTo(W * 0.76, base + 12); x.lineTo(W * 0.24, base + 12); x.closePath(); x.fill();
  // mât et bôme
  const gooseY = base - 18, boomLen = W * 0.3, drop = b.boomDrop * 26;
  x.strokeStyle = '#2a3d49'; x.lineWidth = 4; x.beginPath(); x.moveTo(mastX, base - 4); x.lineTo(mastX, top); x.stroke();
  const clewX = mastX + boomLen, clewY = gooseY + drop;
  x.lineWidth = 5; x.beginPath(); x.moveTo(mastX, gooseY); x.lineTo(clewX, clewY); x.stroke();
  // balancine et hale-bas
  x.lineWidth = 1.5; x.strokeStyle = L.balancine > 0.6 ? ROPE.balancine : 'rgba(240,196,25,.35)'; x.setLineDash(L.balancine > 0.6 ? [] : [4, 4]);
  x.beginPath(); x.moveTo(mastX, top); x.lineTo(clewX, clewY); x.stroke(); x.setLineDash([]);
  x.strokeStyle = L.halebas > 0.5 ? ROPE.halebas : 'rgba(59,111,214,.4)'; x.beginPath(); x.moveTo(mastX, base - 6); x.lineTo(mastX + boomLen * 0.3, gooseY + drop * 0.3); x.stroke();
  // grand-voile : la têtière monte avec la drisse, le point d'amure descend avec la bosse d'amure
  const reef = S.mainState(b).reef, headY = gooseY - mh * L.drisse + (top - top);
  const tackDown = Math.max(L.r1a, reef === 2 ? 1 : 0) > 0.97 ? M.reefMark[1] : 1;
  const sailBottom = gooseY;
  x.fillStyle = 'rgba(255,255,255,.92)'; x.strokeStyle = '#b8c7cd'; x.lineWidth = 1;
  x.beginPath(); x.moveTo(mastX + 2, Math.max(top, headY)); x.quadraticCurveTo(mastX + boomLen * 0.75, (headY + clewY) / 2, clewX - 2, clewY - 2); x.lineTo(mastX + 2, sailBottom); x.closePath(); x.fill(); x.stroke();
  // bandes de ris (sur la voile, à hauteur relative à la têtière)
  for (const k of [1, 2]) {
    const yk = gooseY - mh * (L.drisse - M.reefMark[k]) * 1.0;
    if (yk > sailBottom - 1) continue;
    const taken = (k === 1 && L.r1a > 0.97 && L.r1e > 0.97) || (k === 2 && L.r2a > 0.97 && L.r2e > 0.97);
    x.strokeStyle = k === 1 ? ROPE.r1a : ROPE.r2a; x.lineWidth = taken ? 3 : 1.5; x.setLineDash(taken ? [] : [3, 3]);
    x.beginPath(); x.moveTo(mastX + 2, yk); x.lineTo(mastX + boomLen * 0.92, yk + (clewY - gooseY) * 0.9); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#10232c'; x.font = '600 11px Barlow'; x.fillText('ris ' + k, mastX - 30, yk + 4);
  }
  // marques de drisse sur le mât
  x.fillStyle = '#ffd36a'; for (const k of [1, 2]) { const ym = gooseY - mh * (M.reefMark[k]); x.fillRect(mastX - 7, ym - 1, 14, 2); }
  x.fillStyle = '#10232c'; x.font = '600 12px Barlow';
  x.fillText(b.boomDrop > 0.4 ? 'Bôme tombée !' : reef ? 'Ris ' + reef + ' pris' : L.drisse > 0.985 ? 'GV haute' : 'GV en cours de réduction', 12, 20);
  x.fillText('Génois ' + (L.enrouleur < 0.03 ? 'déroulé' : 'roulé ' + Math.round(L.enrouleur * 100) + ' %'), 12, 36);
}

// vues bateau et carte
const cv = $('cv'), cx = cv.getContext('2d'); let W = 0, H = 0, DPR = 1, view = 'cock';
function resize() { DPR = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * DPR; cv.height = H * DPR; }
new ResizeObserver(resize).observe(cv);
function arrow(x1, y1, x2, y2, c, w) { const a = Math.atan2(y2 - y1, x2 - x1), hl = Math.max(8, w * 2.8); cx.strokeStyle = c; cx.fillStyle = c; cx.lineWidth = w; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2 - Math.cos(a) * hl * 0.6, y2 - Math.sin(a) * hl * 0.6); cx.stroke(); cx.beginPath(); cx.moveTo(x2, y2); cx.lineTo(x2 - hl * Math.cos(a - 0.45), y2 - hl * Math.sin(a - 0.45)); cx.lineTo(x2 - hl * Math.cos(a + 0.45), y2 - hl * Math.sin(a + 0.45)); cx.closePath(); cx.fill(); }
function draw() {
  if (view === 'cock') { drawProfile(); return; }
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.fillStyle = '#cfe5ee'; cx.fillRect(0, 0, W, H);
  const s = view === 'boat' ? Math.min(W, H) / 30 : 1.6;
  const X = x => W / 2 + (x - b.x) * s, Y = y => H / 2 - (y - b.y) * s;
  // risées : traits de vent qui défilent
  const w = S.windVector(TWD, 1), tw = env.tws(t);
  cx.strokeStyle = tw > 17 ? 'rgba(16,35,44,.22)' : 'rgba(16,35,44,.12)'; cx.lineWidth = 1.5;
  for (let i = 0; i < 70; i++) {
    const px = ((i * 137.5 + (b.x * s) * 0 + t * w.x * 25 * (tw / 14)) % (W + 80) + W + 80) % (W + 80) - 40;
    const py = ((i * 61.3 - t * w.y * 25 * (tw / 14)) % (H + 80) + H + 80) % (H + 80) - 40;
    cx.beginPath(); cx.moveTo(px, py); cx.lineTo(px + w.x * 18, py - w.y * 18); cx.stroke();
  }
  if (view === 'map') {
    if (t % 1 < 0.02) { trail.push({ x: b.x, y: b.y }); if (trail.length > 300) trail.shift(); }
    cx.fillStyle = 'rgba(255,255,255,.7)'; for (const p of trail) { cx.beginPath(); cx.arc(X(p.x), Y(p.y), 1.6, 0, 7); cx.fill(); }
    // bouée cardinale ouest au loin, au vent
    const bx = -900, by = -2400; cx.fillStyle = '#f2c230'; cx.beginPath(); cx.arc(X(bx), Y(by), 7, 0, 7); cx.fill(); cx.fillStyle = '#111'; cx.fillRect(X(bx) - 7, Y(by) - 2, 14, 4);
  }
  // bateau
  const Lp = S.MONO38.L * s, Bp = S.MONO38.B * s;
  cx.save(); cx.translate(X(b.x), Y(b.y)); cx.rotate(b.psi);
  cx.fillStyle = '#fff'; cx.strokeStyle = '#0a6f70'; cx.lineWidth = 2;
  cx.beginPath(); cx.moveTo(0, -Lp / 2); cx.bezierCurveTo(Bp * 0.55, -Lp * 0.22, Bp * 0.52, Lp * 0.3, Bp * 0.4, Lp / 2); cx.lineTo(-Bp * 0.4, Lp / 2); cx.bezierCurveTo(-Bp * 0.52, Lp * 0.3, -Bp * 0.55, -Lp * 0.22, 0, -Lp / 2); cx.closePath(); cx.fill(); cx.stroke();
  cx.fillStyle = '#dbe8ea'; cx.fillRect(-Bp * 0.28, Lp * 0.08, Bp * 0.56, Lp * 0.32);
  if (F) {
    const side = F.side, lee = -side; // côté sous le vent (x écran)
    const telltale = c => c.flog ? '#d1392b' : c.stall ? '#e0a019' : '#2f9e5b';
    // génois : du point d'amure (étrave) vers le point d'écoute
    const ga = Math.min(S.genoaAngle(b), Math.abs(F.awa)) * DEG, gl = 5.2 * s * (1 - b.ln.enrouleur * 0.8);
    cx.strokeStyle = '#f4f8fa'; cx.lineWidth = Math.max(3, 0.3 * s); cx.beginPath(); cx.moveTo(0, -Lp / 2); cx.quadraticCurveTo(lee * Math.sin(ga) * gl * 0.7 + lee * 0.5 * s, -Lp / 2 + Math.cos(ga) * gl * 0.5, lee * Math.sin(ga) * gl, -Lp / 2 + Math.cos(ga) * gl); cx.stroke();
    cx.fillStyle = telltale(F.cg); cx.beginPath(); cx.arc(lee * Math.sin(ga) * gl * 0.45, -Lp / 2 + Math.cos(ga) * gl * 0.42, Math.max(3, 0.25 * s), 0, 7); cx.fill();
    // grand-voile sur la bôme
    const mx0 = -Lp * 0.12, ba = Math.min(S.boomAngle(b), Math.abs(F.awa)) * DEG, bl = 4.4 * s;
    cx.strokeStyle = '#33505e'; cx.lineWidth = Math.max(3, 0.25 * s); cx.beginPath(); cx.moveTo(0, mx0); cx.lineTo(lee * Math.sin(ba) * bl, mx0 + Math.cos(ba) * bl); cx.stroke();
    const area = S.mainState(b).area / S.MONO38.mainArea;
    cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.lineWidth = Math.max(2, 0.45 * s * area); cx.beginPath(); cx.moveTo(0, mx0); cx.quadraticCurveTo(lee * (Math.sin(ba) * bl * 0.5 + 0.5 * s), mx0 + Math.cos(ba) * bl * 0.5, lee * Math.sin(ba) * bl, mx0 + Math.cos(ba) * bl); cx.stroke();
    cx.fillStyle = telltale(F.cm); cx.beginPath(); cx.arc(lee * Math.sin(ba) * bl, mx0 + Math.cos(ba) * bl, Math.max(3, 0.25 * s), 0, 7); cx.fill();
    cx.fillStyle = '#0a3d3d'; cx.beginPath(); cx.arc(0, mx0, Math.max(3, 0.2 * s), 0, 7); cx.fill();
  }
  cx.restore();
  // rose : vent réel et apparent
  const ox = 70, oy = 130, R = 40;
  cx.fillStyle = 'rgba(15,28,36,.85)'; cx.beginPath(); cx.roundRect(ox - 52, oy - 52, 270, 104, 12); cx.fill();
  const a = Math.atan2(w.x, w.y);
  arrow(ox - Math.sin(a) * R, oy + Math.cos(a) * R, ox + Math.sin(a) * R * 0.6, oy - Math.cos(a) * R * 0.6, '#9fd8ff', 3);
  cx.fillStyle = '#e9f3f5'; cx.font = '600 15px Barlow'; cx.fillText('Vent réel ' + Math.round(tw) + ' nd SO', ox + 54, oy - 12);
  cx.fillStyle = '#8fa9b5'; cx.font = '500 13px Barlow'; cx.fillText(F ? 'Apparent ' + Math.round(F.aws) + ' nd à ' + Math.round(Math.abs(F.awa)) + '°' : '', ox + 54, oy + 8);
  cx.fillText('Penons : vert ok, rouge faseye', ox + 54, oy + 28);
}


// ---------- progression vers le port d'attache ----------
function saveProgress(id, sc, st) {
  try { const p = JSON.parse(localStorage.getItem('manasail.progress') || '{}'); const o = p[id] || {}; if (!o.best || sc > o.best) p[id] = { best: sc, stars: st, date: Date.now() }; localStorage.setItem('manasail.progress', JSON.stringify(p)); } catch (e) {}
}
const onSite = /github\.io$|manaquestexperience\.com$|^localhost$/.test(location.hostname);
for (const el of document.querySelectorAll('.toPort')) { el.hidden = !onSite; el.onclick = () => { location.href = 'index.html'; }; }

// ---------- vues, briefing ----------
function setView(v) {
  view = v; for (const [id, k] of [['vCock', 'cock'], ['vBoat', 'boat'], ['vMap', 'map']]) $(id).setAttribute('aria-pressed', v === k);
  $('viewCock').hidden = v !== 'cock'; $('viewCanvas').hidden = v === 'cock'; if (v !== 'cock') resize();
}
$('vCock').onclick = () => setView('cock'); $('vBoat').onclick = () => setView('boat'); $('vMap').onclick = () => setView('map');
$('btnVhf').onclick = () => { const o = $('vhf').hidden; $('vhf').hidden = !o; $('btnVhf').setAttribute('aria-pressed', o); };
$('btnPause').onclick = () => { if (!$('brief').hidden || done) return; paused = !paused; $('btnPause').textContent = paused ? 'Reprendre' : 'Pause'; };
$('tLoad').onclick = () => { cfg.loaded = !cfg.loaded; $('tLoad').setAttribute('aria-pressed', cfg.loaded); };
$('tHard').onclick = () => { cfg.hard = !cfg.hard; $('tHard').setAttribute('aria-pressed', cfg.hard); };
function start() { newRun(); $('brief').hidden = true; $('debrief').hidden = true; paused = false; $('btnPause').textContent = 'Pause'; beep(660, 0.06); }
$('btnGo').onclick = start; $('btnRetry').onclick = start;
newRun(); requestAnimationFrame(loop);
window.__reef = { get b() { return b; }, get F() { return F; }, state: () => ({ t, score, events, done, clutch, tws: F && F.tws }), setTime: v => { t = v; } };
}
