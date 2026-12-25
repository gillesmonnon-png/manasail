const test = require('node:test');
const assert = require('node:assert');
const S = require('../reef/sail.js');
const { KN, DEG, MONO38 } = S;

function sail(tws, twa, set = {}, secs = 90) {
  const b = S.makeYacht(MONO38, { headingDeg: 360 - twa, u: 3 }); Object.assign(b.ln, set);
  if (set.reef1) { b.ln.r1a = 1; b.ln.r1e = 1; b.ln.drisse = MONO38.reefMark[1]; }
  const env = { twd: 0, tws: () => tws }, hdg = b.psi; let F;
  for (let i = 0; i < secs * 120; i++) { const rud = Math.max(-1, Math.min(1, 2.5 * (hdg - b.psi) - 1.2 * b.r)); F = S.step(b, { rudder: rud }, env, i / 120, 1 / 120); }
  return { kn: b.u / KN, heel: Math.abs(b.heel / DEG), F, b };
}

test('près 14 nd : 5 à 7 nd, gîte modérée, sous le vent', () => {
  const r = sail(14, 45);
  assert.ok(r.kn > 5 && r.kn < 7, r.kn);
  assert.ok(r.heel > 10 && r.heel < 20, r.heel);
  assert.ok(r.b.heel < 0, 'tribord amures : gîte à bâbord');
});
test('largue 14 nd plus rapide que le près, moins de gîte', () => {
  const pres = sail(14, 45), largue = sail(14, 90, { ecouteGV: 0.45, ecouteGe: 0.45 });
  assert.ok(largue.kn > pres.kn && largue.heel < pres.heel);
});
test('grand largue : les voiles poussent encore (pas de recul)', () => {
  assert.ok(sail(14, 140, { ecouteGV: 0.05, ecouteGe: 0.2 }).kn > 4);
});
test('22 nd pleine toile : surtoilé ; un ris et un peu de génois soulagent', () => {
  const full = sail(22, 45), reef = sail(22, 45, { reef1: 1, enrouleur: 0.3 });
  assert.ok(full.heel > 24, full.heel);
  assert.ok(reef.heel < full.heel - 4, reef.heel);
});
test('écoutes choquées en grand : les voiles faseyent, le bateau ralentit', () => {
  const r = sail(14, 45, { ecouteGV: 0, ecouteGe: 0 }, 60);
  assert.ok(r.F.cm.flog && r.kn < 3);
});
test('safran : barre à tribord abat vers tribord', () => {
  const b = S.makeYacht(MONO38, { headingDeg: 0, u: 3 }); const env = { twd: 270, tws: () => 10 };
  for (let i = 0; i < 600; i++) S.step(b, { rudder: 1 }, env, i / 120, 1 / 120);
  assert.ok(b.psi / DEG > 10);
});

// ---------- procédure de prise de ris ----------
function crew(b, env, F, name, action, secs, clutch = true) {
  let last; for (let i = 0; i < secs * 20; i++) { last = S.workLine(b, name, action, clutch, F, 0.05); S.boomPhysics(b, 0.05); if (last.blocked) break; }
  return last;
}
test('ris 1 dans le bon ordre : réussi sans pénalité, bôme tenue', () => {
  const b = S.makeYacht(MONO38, { headingDeg: 315, u: 3 }), env = { twd: 0, tws: () => 22 };
  let F = S.forces(b, { rudder: 0 }, env, 0), events = [];
  const step = (n, a, s, c) => { const r = crew(b, env, F, n, a, s, c); events.push(...r.events); F = S.forces(b, { rudder: 0 }, env, 0); return r; };
  // choquer la drisse alors que la GV porte : refusé
  assert.match(step('drisse', 'out', 1).why, /déventer/);
  step('ecouteGV', 'out', 4, false);          // déventer la GV
  step('halebas', 'out', 3);                   // choquer le hale-bas
  step('balancine', 'in', 3);                  // reprendre la balancine
  step('drisse', 'out', 4);                    // affaler jusqu'à la marque
  assert.ok(b.ln.drisse <= MONO38.reefMark[1] + 0.025 && b.boomDrop < 0.1);
  step('r1a', 'in', 4);                        // amure
  const r = step('drisse', 'in', 3);           // réétarquer le guindant
  assert.ok(b.luffTight && b.ln.drisse === MONO38.reefMark[1], r.why);
  step('r1e', 'in', 8);                        // empointure
  step('balancine', 'out', 3);                 // relâcher la balancine
  step('halebas', 'in', 3);                    // reprendre le hale-bas
  step('ecouteGV', 'in', 3, false);            // border
  assert.strictEqual(S.mainState(b).reef, 1);
  assert.deepStrictEqual(events.filter(e => e.pts), []);
});
test('drisse choquée sans balancine : la bôme tombe (pénalité)', () => {
  const b = S.makeYacht(MONO38, { headingDeg: 315, u: 3 }), env = { twd: 0, tws: () => 22 };
  b.ln.ecouteGV = 0.2; let F = S.forces(b, { rudder: 0 }, env, 0), ev = [];
  for (let i = 0; i < 60; i++) { S.workLine(b, 'drisse', 'out', true, F, 0.05); ev.push(...S.boomPhysics(b, 0.05)); }
  assert.ok(b.boomDrop > 0.5 && ev.some(e => /bôme/.test(e.txt)));
});
test('vent arrière : impossible d\u2019affaler la GV', () => {
  const b = S.makeYacht(MONO38, { headingDeg: 180, u: 3 }), env = { twd: 0, tws: () => 18 };
  b.ln.ecouteGV = 0.05; const F = S.forces(b, { rudder: 0 }, env, 0);
  assert.match(S.workLine(b, 'drisse', 'out', true, F, 0.05).why, /barres de flèche/);
});
test('bloqueur ouvert sur une drisse chargée : elle file', () => {
  const b = S.makeYacht(MONO38, { headingDeg: 315, u: 3 }), env = { twd: 0, tws: () => 18 };
  const F = S.forces(b, { rudder: 0 }, env, 0);
  let r; for (let i = 0; i < 10; i++) r = S.workLine(b, 'drisse', null, true, F, 0.2);
  assert.ok(r.running && b.ln.drisse < 1);
});
