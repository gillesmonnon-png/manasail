const test = require('node:test');
const assert = require('node:assert');
const Sim = require('../src/sim.js');
const { KN, DEG, CATA42 } = Sim;

const calm = { wind: Sim.windVector(0, 0), current: Sim.currentVector(0, 0), gusts: 0 };
function run(b, ctrl, env, secs) {
  const dt = 1 / 120; let t = 0;
  for (let i = 0; i < secs / dt; i++) { Sim.step(b, ctrl, env, t, dt); t += dt; }
  return b;
}
const deg = b => b.psi / DEG;

test('deux moteurs à fond : vitesse max réaliste et route droite', () => {
  const b = run(Sim.makeBoat(CATA42, { headingDeg: 0 }), { throttle: [1, 1], rudder: 0 }, calm, 120);
  const kn = b.u / KN;
  console.log('  vitesse max', kn.toFixed(2), 'nd');
  assert.ok(kn > 7 && kn < 9, `vitesse ${kn}`);
  assert.ok(Math.abs(deg(b)) < 0.5);
});

test('marche arrière à fond : recule à vitesse plausible', () => {
  const b = run(Sim.makeBoat(CATA42), { throttle: [-1, -1], rudder: 0 }, calm, 120);
  const kn = b.u / KN;
  console.log('  vitesse arrière', kn.toFixed(2), 'nd');
  assert.ok(kn < -4.5 && kn > -7.5, `${kn}`);
});

test('moteurs opposés (bâbord avant, tribord arrière) : pivote sur place vers tribord', () => {
  const b = run(Sim.makeBoat(CATA42), { throttle: [0.5, -0.8], rudder: 0 }, calm, 30);
  const rate = b.r / DEG;
  const drift = Math.hypot(b.x, b.y);
  console.log('  taux de giration', rate.toFixed(1), '°/s, déplacement', drift.toFixed(1), 'm');
  assert.ok(rate > 3 && rate < 12, `${rate}`);
  assert.ok(drift < 8, `${drift}`);
});

test('barre à tribord en avant : abat vers tribord', () => {
  const b = Sim.makeBoat(CATA42, { u: 2.5 });
  run(b, { throttle: [0.4, 0.4], rudder: 1 }, calm, 10);
  assert.ok(deg(b) > 20, `cap ${deg(b)}`);
});

test('barre à tribord en marche arrière : la poupe part sur tribord (étrave vers bâbord)', () => {
  const b = Sim.makeBoat(CATA42, { u: -1.5 });
  run(b, { throttle: [-0.4, -0.4], rudder: 1 }, calm, 10);
  assert.ok(deg(b) < -5, `cap ${deg(b)}`);
});

test('safran sans vitesse ni flux d’hélice : aucun effet', () => {
  const b = run(Sim.makeBoat(CATA42), { throttle: [0, 0], rudder: 1 }, calm, 10);
  assert.ok(Math.abs(deg(b)) < 0.01);
});

test('vent de travers 15 nd sans moteur : dérive sous le vent et l’étrave abat', () => {
  const env = { ...calm, wind: Sim.windVector(270, 15) };
  const b = run(Sim.makeBoat(CATA42, { headingDeg: 0 }), { throttle: [0, 0], rudder: 0 }, env, 20);
  const g = Sim.groundVelocity(b, env);
  console.log('  dérive', (g.x / KN).toFixed(2), 'nd vers l’est, cap', deg(b).toFixed(0), '°');
  assert.ok(g.x / KN > 0.5 && g.x / KN < 3);
  assert.ok(deg(b) > 5, 'l’étrave doit tomber sous le vent');
});

test('courant 1 nd sans vent : le bateau est porté à la vitesse du courant', () => {
  const env = { ...calm, current: Sim.currentVector(90, 1) };
  const b = run(Sim.makeBoat(CATA42), { throttle: [0, 0], rudder: 0 }, env, 30);
  const g = Sim.groundVelocity(b, env);
  console.log('  vitesse sol', (g.x / KN).toFixed(3), 'nd');
  assert.ok(Math.abs(g.x / KN - 1) < 0.1);
});

test('bateau chargé : accélère moins vite que lège', () => {
  const l = run(Sim.makeBoat(CATA42), { throttle: [1, 1], rudder: 0 }, calm, 5);
  const c = run(Sim.makeBoat(CATA42, { loaded: true }), { throttle: [1, 1], rudder: 0 }, calm, 5);
  assert.ok(c.u < l.u);
});

test('amarres arrière + pendille tiennent le bateau dans 20 nd de travers', () => {
  const m = Sim.makeMarina();
  const env = { ...calm, wind: Sim.windVector(270, 20) };
  const b = Sim.makeBoat(CATA42, { x: 0, y: -1.0 - CATA42.L / 2, headingDeg: 180 });
  Sim.attachSternLines(b, m); Sim.attachPendille(b, m);
  b.lines[2].rest = b.lines[2].tighten;
  run(b, { throttle: [0, 0], rudder: 0 }, env, 60);
  const ds = Sim.dockState(b, m, env);
  console.log('  écart latéral', ds.lateral.toFixed(2), 'm, cap', ds.headingErr.toFixed(1), '°, vitesse', ds.speed.toFixed(3));
  assert.ok(Math.abs(ds.lateral) < 1.5 && ds.headingErr < 25 && ds.speed < 0.05);
  assert.strictEqual(Sim.obstaclesHit(b, m).length, 0);
});

test('détection des contacts et de la place', () => {
  const m = Sim.makeMarina();
  const ok = Sim.makeBoat(CATA42, { x: 0, y: -1.0 - CATA42.L / 2, headingDeg: 180 });
  assert.deepStrictEqual(Sim.obstaclesHit(ok, m), []);
  assert.ok(Sim.inPosition(Sim.dockState(ok, m, calm)));
  const bad = Sim.makeBoat(CATA42, { x: -6, y: -8, headingDeg: 180 });
  assert.ok(Sim.obstaclesHit(bad, m).includes('le catamaran voisin'));
  const quay = Sim.makeBoat(CATA42, { x: 0, y: -6, headingDeg: 180 });
  assert.ok(Sim.obstaclesHit(quay, m).includes('le quai'));
});

test('hélice au-dessus d’une pendille voisine près du quai : engagée', () => {
  const m = Sim.makeMarina();
  const b = Sim.makeBoat(CATA42, { x: Sim.slotX(1) + CATA42.enginesY, y: -3 - CATA42.enginesX, headingDeg: 0 });
  const ev = Sim.checkFouling(b, m, { throttle: [0.3, 0.3], rudder: 0 });
  assert.ok(ev.length === 1 && b.fouled[0]);
});

// ---------- autres embarcations ----------
{
  const test = require('node:test'), assert = require('node:assert');
  const S = require('../src/sim.js');
  const calm = { wind: { x: 0, y: 0 }, current: { x: 0, y: 0 }, gusts: 0 };
  const run = (k, ctrl, sec) => { const b = S.makeBoat(S.SPECS[k], {}); for (let i = 0; i < sec * 20; i++) S.step(b, ctrl, calm, i / 20, 0.05); return b; };
  test('monocoque : un seul moteur, vitesse max plausible', () => {
    const b = run('roue', { throttle: [1], rudder: 0 }, 60);
    assert.ok(b.u / S.KN > 6 && b.u / S.KN < 8, 'vitesse ' + b.u / S.KN);
  });
  test('monocoque : effet de pas en marche arrière (l\u2019étrave part à tribord)', () => {
    const b = run('franche', { throttle: [-0.6], rudder: 0 }, 15);
    assert.ok(b.psi > 0.05, 'cap ' + b.psi / S.DEG);
  });
  test('jet-ski : sans gaz, pas de direction', () => {
    const b = S.makeBoat(S.SPECS.jetski, { u: 3 });
    for (let i = 0; i < 100; i++) S.step(b, { throttle: [0], rudder: 1 }, calm, i / 20, 0.05);
    assert.ok(Math.abs(b.psi) < 0.02, 'cap ' + b.psi / S.DEG);
  });
  test('semi-rigide : le hors-bord orienté fait tourner', () => {
    const b = run('horsbord', { throttle: [0.3], rudder: 1 }, 10);
    assert.ok(b.r > 0.1, 'lacet ' + b.r);
  });
  test('propulseur d\u2019étrave : pousse l\u2019avant', () => {
    const b = run('roue', { throttle: [0], rudder: 0, bow: 1 }, 6);
    assert.ok(b.psi > 0.05, 'cap ' + b.psi / S.DEG);
  });
}
