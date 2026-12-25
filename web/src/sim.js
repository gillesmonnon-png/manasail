// ManaSail — moteur de simulation 2D (phase 0 : catamaran 42 pi, amarrage à la pendille)
// Repère monde : x = Est (m), y = Nord (m). Cap psi en radians, 0 = Nord, sens horaire.
// Repère bateau : x vers l'avant, y vers tribord. Moment N > 0 = rotation horaire (vers tribord).
const Sim = (() => {
  const KN = 0.514444; // m/s par nœud
  const DEG = Math.PI / 180;
  const RHO_AIR = 1.225;

  // Catamaran de croisière 42 pieds générique (ordre de grandeur Lagoon 42 / Bali 4.2)
  const CATA42 = {
    name: 'Catamaran 42 pi',
    L: 12.8, B: 7.7, hullW: 1.6,
    massLight: 12500, massLoaded: 15500,
    enginesY: 2.75, enginesX: -5.4, // hélices et safrans
    rudderX: -5.6,
    Tmax: 4400, reverseEff: 0.6, thrustTau: 0.7, // poussée par moteur (N)
    Cx: 520, CxLin: 250,       // traînée longitudinale
    Cy: 6500, CyLin: 2500,     // résistance latérale (dérive)
    Cr: 750000, CrLin: 60000,  // amortissement en lacet
    kRudder: 770,              // par safran : 0.5*rho*A*CLalpha
    washK: 490,                // vitesse du flux d'hélice sur le safran = sqrt(T/washK)
    rudderMax: 35 * DEG,
    windAreaSide: 40, windAreaFront: 20, windCdSide: 1.2, windCdFront: 1.0,
    windCE: 1.0,               // centre de poussée du fardage, en avant du centre (m)
    engines: [{ x: -5.4, y: -2.75 }, { x: -5.4, y: 2.75 }], rudders: [{ x: -5.6, y: -2.75 }, { x: -5.6, y: 2.75 }],
    drive: 'shaft', propWalk: 0.03,
  };
  // Monocoque 38 pi, barre à roue, un moteur in-bord, hélice à droite, propulseur d'étrave
  const MONO38 = {
    name: 'Monocoque 38 pi', kind: 'mono', L: 11.6, B: 3.9, massLight: 7400, massLoaded: 8600,
    engines: [{ x: -3.6, y: 0 }], rudders: [{ x: -4.2, y: 0 }], drive: 'shaft', propWalk: 0.13,
    bow: { x: 5.2, T: 1000 },
    Tmax: 3000, reverseEff: 0.55, thrustTau: 0.6, Cx: 160, CxLin: 250, Cy: 9000, CyLin: 3000, Cr: 300000, CrLin: 30000,
    kRudder: 650, washK: 300, rudderMax: 35 * DEG, windAreaSide: 22, windAreaFront: 10, windCdSide: 1.2, windCdFront: 1.0, windCE: 1.5,
  };
  // Monocoque 25 pi, barre franche, petit in-bord
  const MONO25 = {
    name: 'Monocoque 25 pi', kind: 'mono', L: 7.6, B: 2.6, massLight: 2300, massLoaded: 2800,
    engines: [{ x: -2.6, y: 0 }], rudders: [{ x: -3.4, y: 0 }], drive: 'shaft', propWalk: 0.15,
    Tmax: 1100, reverseEff: 0.55, thrustTau: 0.5, Cx: 95, CxLin: 120, Cy: 3500, CyLin: 1500, Cr: 60000, CrLin: 8000,
    kRudder: 330, washK: 150, rudderMax: 38 * DEG, windAreaSide: 12, windAreaFront: 5, windCdSide: 1.2, windCdFront: 1.0, windCE: 1.0,
  };
  // Semi-rigide 6 m, moteur hors-bord orientable (pas de safran)
  const RIB6 = {
    name: 'Semi-rigide 6 m', kind: 'rib', L: 6, B: 2.4, massLight: 1000, massLoaded: 1300,
    engines: [{ x: -2.9, y: 0 }], rudders: [], drive: 'outboard', propWalk: 0.05, vectorMax: 30 * DEG,
    Tmax: 2600, reverseEff: 0.25, thrustTau: 0.35, Cx: 11, CxLin: 90, Cy: 900, CyLin: 600, Cr: 15000, CrLin: 3000,
    kRudder: 0, washK: 1, rudderMax: 30 * DEG, windAreaSide: 6, windAreaFront: 3, windCdSide: 1.1, windCdFront: 0.9, windCE: 0.6,
  };
  // Véhicule nautique à moteur : jet orientable, pas de gaz = pas de direction
  const JETSKI = {
    name: 'Jet-ski', kind: 'jet', L: 3.3, B: 1.2, massLight: 380, massLoaded: 480,
    engines: [{ x: -1.5, y: 0 }], rudders: [], drive: 'jet', propWalk: 0, vectorMax: 25 * DEG,
    Tmax: 1800, reverseEff: 0.2, thrustTau: 0.25, Cx: 4, CxLin: 60, Cy: 300, CyLin: 250, Cr: 2500, CrLin: 600,
    kRudder: 0, washK: 1, rudderMax: 25 * DEG, windAreaSide: 1.5, windAreaFront: 0.8, windCdSide: 1.1, windCdFront: 0.9, windCE: 0.2,
  };
  const SPECS = { cata: CATA42, roue: MONO38, franche: MONO25, horsbord: RIB6, jetski: JETSKI };

  function windVector(fromDeg, kn) { // vecteur vitesse de l'air (vers où il souffle)
    const a = fromDeg * DEG, s = kn * KN;
    return { x: -Math.sin(a) * s, y: -Math.cos(a) * s };
  }
  function currentVector(towardDeg, kn) { // le courant « porte » vers
    const a = towardDeg * DEG, s = kn * KN;
    return { x: Math.sin(a) * s, y: Math.cos(a) * s };
  }
  // Rafales déterministes (somme de sinus) pour un comportement reproductible
  function gustFactor(t, amount) {
    if (!amount) return 1;
    const g = 0.55 * Math.sin(t * 0.21) + 0.3 * Math.sin(t * 0.53 + 1.3) + 0.15 * Math.sin(t * 1.37 + 2.1);
    return Math.max(0.3, 1 + amount * g);
  }

  function makeBoat(spec, opts = {}) {
    const mass = opts.loaded ? spec.massLoaded : spec.massLight;
    return {
      spec, mass,
      mx: mass * 1.05, my: mass * 1.6,
      Iz: mass * Math.pow(0.28 * spec.L, 2) * 1.3,
      x: opts.x ?? 0, y: opts.y ?? 0, psi: (opts.headingDeg ?? 0) * DEG,
      u: opts.u ?? 0, v: 0, r: 0,   // vitesses par rapport à l'eau (repère bateau)
      thrust: spec.engines.map(() => 0), // N, une valeur par moteur ([bâbord, tribord] sur le catamaran)
      fouled: spec.engines.map(() => false), // hélice prise dans une pendille
      lines: [],                    // amarres (ressorts) : {bx, by, ax, ay, rest, k}
    };
  }

  const fwd = psi => ({ x: Math.sin(psi), y: Math.cos(psi) });
  const stb = psi => ({ x: Math.cos(psi), y: -Math.sin(psi) });
  function toWorld(b, px, py) { // point du repère bateau -> monde
    const f = fwd(b.psi), s = stb(b.psi);
    return { x: b.x + f.x * px + s.x * py, y: b.y + f.y * px + s.y * py };
  }
  function groundVelocity(b, env) {
    const f = fwd(b.psi), s = stb(b.psi), c = env.current;
    return { x: f.x * b.u + s.x * b.v + c.x, y: f.y * b.u + s.y * b.v + c.y };
  }
  // vitesse sol d'un point du bateau (repère monde)
  function pointVelocity(b, env, px, py) {
    const g = groundVelocity(b, env), f = fwd(b.psi), s = stb(b.psi);
    // ω × r avec rotation horaire : vitesse due au lacet = r * (-py, px) dans le repère bateau (x avant, y tribord)
    const vx = -b.r * py, vy = b.r * px;
    return { x: g.x + f.x * vx + s.x * vy, y: g.y + f.y * vx + s.y * vy };
  }

  // Forces dans le repère bateau. ctrl = {throttle:[p,s] dans [-1,1], rudder dans [-1,1]}
  function forces(b, ctrl, env, t) {
    const S = b.spec;
    let X = 0, Y = 0, N = 0;
    const add = (fx, fy, px, py) => { X += fx; Y += fy; N += px * fy - py * fx; };

    // Hélices (orientables pour un hors-bord ou un jet), pas d'hélice en marche arrière
    S.engines.forEach((e, i) => {
      const T = b.thrust[i], d = S.vectorMax ? ctrl.rudder * S.vectorMax : 0;
      add(T * Math.cos(d), -T * Math.sin(d), e.x, e.y);
      if (T < 0 && S.propWalk) add(0, S.propWalk * T, e.x, e.y); // hélice à droite : l'arrière part à bâbord en marche arrière
    });
    if (S.bow && ctrl.bow) add(0, ctrl.bow * S.bow.T, S.bow.x, 0); // propulseur d'étrave

    // Carène
    X += -S.Cx * b.u * Math.abs(b.u) - S.CxLin * b.u;
    Y += -S.Cy * b.v * Math.abs(b.v) - S.CyLin * b.v;
    N += -S.Cr * b.r * Math.abs(b.r) - S.CrLin * b.r;

    // Safrans, chacun derrière son hélice
    const delta = ctrl.rudder * S.rudderMax;
    const vt = b.v + b.r * (S.rudders[0] ? S.rudders[0].x : 0); // flux transversal au safran
    for (let i = 0; i < S.rudders.length; i++) {
      const rx = S.rudders[i].x, ry = S.rudders[i].y, Ti = b.thrust[Math.min(i, b.thrust.length - 1)];
      const wash = Ti > 0 ? Math.sqrt(Ti / S.washK) : 0;
      const V = b.u + wash;
      let fy;
      if (V >= 0) {
        const aoa = Math.max(-0.5, Math.min(0.5, delta + Math.atan2(vt, Math.max(V, 0.3))));
        fy = -S.kRudder * V * V * aoa;
      } else {
        fy = -0.7 * S.kRudder * V * Math.abs(V) * delta;
      }
      add(0, fy, rx, ry);
    }

    // Vent sur le fardage
    const w = env.wind, gf = gustFactor(t, env.gusts);
    const g = groundVelocity(b, env);
    const ax = w.x * gf - g.x, ay = w.y * gf - g.y;
    const f = fwd(b.psi), s = stb(b.psi);
    const vax = ax * f.x + ay * f.y, vay = ax * s.x + ay * s.y;
    const Va = Math.hypot(vax, vay);
    const fx = 0.5 * RHO_AIR * S.windCdFront * S.windAreaFront * vax * Va;
    const fyw = 0.5 * RHO_AIR * S.windCdSide * S.windAreaSide * vay * Va;
    add(fx, fyw, S.windCE, 0);

    // Amarres (ressorts qui ne travaillent qu'en traction)
    for (const ln of b.lines) {
      const p = toWorld(b, ln.bx, ln.by);
      const dx = ln.ax - p.x, dy = ln.ay - p.y, d = Math.hypot(dx, dy);
      if (d > ln.rest && d > 1e-6) {
        const pv = pointVelocity(b, env, ln.bx, ln.by);
        const ux = dx / d, uy = dy / d;
        const closing = -(pv.x * ux + pv.y * uy); // >0 si le point s'éloigne de l'ancrage
        const T = ln.k * (d - ln.rest) + Math.max(0, closing) * ln.k * 0.6;
        const Fw = { x: ux * T, y: uy * T };
        add(Fw.x * f.x + Fw.y * f.y, Fw.x * s.x + Fw.y * s.y, ln.bx, ln.by);
      }
    }
    return { X, Y, N, apparent: { vax, vay, Va }, gust: gf };
  }

  function step(b, ctrl, env, t, dt) {
    const S = b.spec;
    // Moteurs : la poussée suit la commande avec un temps de réponse
    for (let i = 0; i < b.thrust.length; i++) {
      const c = b.fouled[i] ? 0 : (ctrl.throttle[i] || 0);
      const target = S.Tmax * (c >= 0 ? c : c * S.reverseEff);
      b.thrust[i] += (target - b.thrust[i]) * Math.min(1, dt / S.thrustTau);
    }
    const F = forces(b, ctrl, env, t);
    b.u += dt * (F.X + b.my * b.v * b.r) / b.mx;
    b.v += dt * (F.Y - b.mx * b.u * b.r) / b.my;
    b.r += dt * F.N / b.Iz;
    b.psi += b.r * dt;
    const g = groundVelocity(b, env);
    b.x += g.x * dt; b.y += g.y * dt;
    return F;
  }

  // Géométrie : rectangle du bateau (coins dans le monde)
  function corners(b) {
    const L = b.spec.L / 2, W = b.spec.B / 2;
    return [toWorld(b, L, -W), toWorld(b, L, W), toWorld(b, -L, W), toWorld(b, -L, -W)];
  }
  function rectPoly(r) { // r = {x, y, w, h} aligné sur les axes, x,y = coin sud-ouest
    return [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
  }
  function polysOverlap(a, b) { // séparation des axes (polygones convexes)
    for (const poly of [a, b]) {
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        const nx = q.y - p.y, ny = p.x - q.x;
        let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
        for (const v of a) { const d = v.x * nx + v.y * ny; amin = Math.min(amin, d); amax = Math.max(amax, d); }
        for (const v of b) { const d = v.x * nx + v.y * ny; bmin = Math.min(bmin, d); bmax = Math.max(bmax, d); }
        if (amax < bmin || bmax < amin) return false;
      }
    }
    return true;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  // ---------- Scénario : port, place à la pendille ----------
  const SLOT_W = 9.5;
  // la place cible (0) est une place catamaran, plus large : les voisins sont décalés de 1,5 m
  const slotX = k => k * SLOT_W + Math.sign(k) * 1.5;
  function makeMarina() {
    // Quai au nord (y > 0 = terre). Bateaux amarrés cul à quai, étrave au sud.
    const neighbours = [
      { slot: -3, beam: 4.1, len: 12.0, kind: 'mono' },
      { slot: -2, beam: 4.3, len: 13.0, kind: 'mono' },
      { slot: -1, beam: 6.8, len: 12.0, kind: 'cata' },
      { slot: 1, beam: 4.2, len: 12.5, kind: 'mono' },
      { slot: 2, beam: 7.2, len: 13.0, kind: 'cata' },
      { slot: 3, beam: 3.9, len: 11.5, kind: 'mono' },
    ].map(n => ({ ...n, rect: { x: slotX(n.slot) - n.beam / 2, y: -0.8 - n.len, w: n.beam, h: n.len } }));
    // Ponton d'en face, bateaux étrave au nord
    const opposite = [-3, -2, -1, 0, 1, 2, 3].map((k, i) => {
      const beam = [4.0, 6.9, 4.3, 4.1, 7.4, 4.2, 4.0][i], len = [11.5, 12.5, 13, 12, 13.5, 12.5, 11][i];
      return { slot: k, beam, len, kind: beam > 6 ? 'cata' : 'mono', rect: { x: k * SLOT_W + 3 - beam / 2, y: -58.2, w: beam, h: len } };
    });
    const pendilles = [-3, -2, -1, 0, 1, 2, 3].map(k => ({ slot: k, ax: slotX(k), ay: 0, bx: slotX(k), by: -30 }));
    return {
      quayY: 0, oppositeQuayY: -60, xMin: -40, xMax: 40,
      neighbours, opposite, pendilles,
      target: { x: 0, w: SLOT_W + 3, sinker: { x: 0, y: -30 } },
      bollards: [{ x: -3.6, y: 0 }, { x: 3.6, y: 0 }],
      start: { x: -47, y: -34, headingDeg: 90, u: 0.3 },
      entranceX: -40, // ligne d'entrée du port (feu rouge au nord, vert au sud)
    };
  }

  function obstaclesHit(b, m) {
    const c = corners(b), hits = [];
    for (const p of c) {
      if (p.y > m.quayY) hits.push('le quai');
      else if (p.y < m.oppositeQuayY) hits.push('le ponton d’en face');
      else if (p.x < m.xMin - 22 || p.x > m.xMax + 22) hits.push('la digue');
    }
    for (const n of m.neighbours.concat(m.opposite)) if (polysOverlap(c, rectPoly(n.rect))) hits.push(n.kind === 'cata' ? 'le catamaran voisin' : 'le voilier voisin');
    return [...new Set(hits)];
  }

  // Une hélice qui tourne au-dessus d'une pendille près du quai l'aspire
  function checkFouling(b, m, ctrl) {
    const S = b.spec, events = [];
    for (let i = 0; i < S.engines.length; i++) {
      if (b.fouled[i] || Math.abs(ctrl.throttle[i] || 0) < 0.05) continue;
      const p = toWorld(b, S.engines[i].x, S.engines[i].y);
      for (const pd of m.pendilles) {
        if (pd.slot === 0 && b.lines.length) continue; // la nôtre, une fois prise
        // la pendille remonte vers la surface sur ses 8 premiers mètres depuis le quai
        if (p.y < -8) continue;
        if (segDist(p.x, p.y, pd.ax, pd.ay, pd.bx, -8) < 0.6) { b.fouled[i] = true; events.push(i); break; }
      }
    }
    return events;
  }

  // Position du bateau par rapport à la place cible
  function dockState(b, m, env) {
    const stern = toWorld(b, -b.spec.L / 2, 0);
    const headingErr = Math.abs(((b.psi / DEG - 180) % 360 + 540) % 360 - 180);
    const g = groundVelocity(b, env);
    return {
      lateral: stern.x - m.target.x,
      gap: m.quayY - Math.max(...corners(b).filter((_, i) => i >= 2).map(p => p.y)), // poupe -> quai
      headingErr,
      speed: Math.hypot(g.x, g.y),
      yawRate: Math.abs(b.r) / DEG,
    };
  }
  function inPosition(ds, tol = 1) {
    return Math.abs(ds.lateral) < 1.3 * tol && ds.gap > 0.2 && ds.gap < 2.2 * tol && ds.headingErr < 12 * tol && ds.speed < 0.3 && ds.yawRate < 2;
  }

  function attachSternLines(b, m) {
    const S = b.spec, out = [];
    const pts = [{ bx: -S.L / 2, by: -S.B / 2 + 0.4 }, { bx: -S.L / 2, by: S.B / 2 - 0.4 }];
    pts.forEach((p, i) => {
      const w = toWorld(b, p.bx, p.by), a = m.bollards[i];
      const d = Math.hypot(a.x - w.x, a.y - w.y);
      out.push({ ...p, ax: a.x, ay: a.y, rest: d + 0.15, k: 40000, name: i ? 'amarre arrière tribord' : 'amarre arrière bâbord' });
    });
    b.lines.push(...out);
  }
  function attachPendille(b, m) {
    const S = b.spec, bow = toWorld(b, S.L / 2, 0), s = m.target.sinker;
    const d = Math.hypot(s.x - bow.x, s.y - bow.y);
    b.lines.push({ bx: S.L / 2 - 0.3, by: 0, ax: s.x, ay: s.y, rest: d + 0.5, k: 15000, name: 'pendille', tighten: d - 0.5 });
  }

  return { KN, DEG, CATA42, MONO38, MONO25, RIB6, JETSKI, SPECS, SLOT_W, slotX, windVector, currentVector, gustFactor, makeBoat, step, forces, groundVelocity, toWorld, corners, rectPoly, polysOverlap, makeMarina, obstaclesHit, checkFouling, dockState, inPosition, attachSternLines, attachPendille, segDist };
})();
if (typeof module !== 'undefined') module.exports = Sim;
