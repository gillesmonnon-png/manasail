// ManaSail — physique voile d'un monocoque de croisière 38 pieds et gréement courant (prise de ris).
// Repère monde : x = Est, y = Nord (m). Cap psi : 0 = Nord, sens horaire.
// Repère bateau : x avant, y tribord. Moment N > 0 = rotation vers tribord.
// AWA > 0 : vent apparent venant de tribord (tribord amures, voiles à bâbord).
const Sail = (() => {
  const KN = 0.514444, DEG = Math.PI / 180, RHO_AIR = 1.225, RHO_W = 1025, G = 9.81;

  const MONO38 = {
    name: 'Monocoque 38 pi',
    L: 11.5, B: 3.99, draft: 1.9,
    massLight: 7400, massLoaded: 8800,
    mainArea: 30, genoaArea: 33,
    reefFactor: [1, 0.72, 0.55],     // surface de GV : pleine, ris 1, ris 2
    reefMark: [1, 0.84, 0.68],      // hauteur de drisse à la marque de chaque ris
    zCE: 6.6,                        // hauteur du centre de voilure, pleine toile (m)
    GM: 0.95,                         // hauteur métacentrique (m)
    rudderX: -4.6, kRudder: 830, rudderMax: 35 * DEG,
    kKeel: 3600, cy: 3000, cr: 160000, crLin: 22000,
    mainX: -0.4, genoaX: 1.5,        // position des centres de poussée / centre de dérive
  };

  // ---------- vent ----------
  function windVector(fromDeg, kn) { const a = fromDeg * DEG, s = kn * KN; return { x: -Math.sin(a) * s, y: -Math.cos(a) * s }; }

  // ---------- bateau ----------
  function makeYacht(spec, o = {}) {
    const m = o.loaded ? spec.massLoaded : spec.massLight;
    return {
      spec, mass: m, mx: m * 1.08, my: m * 1.5, Iz: m * Math.pow(0.25 * spec.L, 2) * 1.3,
      Ix: m * 4.1, // inertie en roulis : période propre d'environ 4 s
      x: o.x ?? 0, y: o.y ?? 0, psi: (o.headingDeg ?? 0) * DEG, u: o.u ?? 0, v: 0, r: 0,
      heel: 0, heelRate: 0,
      // gréement courant (0..1)
      ln: {
        drisse: 1,      // drisse de GV : 1 = envoyée en tête de mât
        balancine: 0,   // 0 = molle, 1 = reprise (tient la bôme)
        halebas: 0.8,   // 0 = choqué, 1 = étarqué
        r1a: 0, r1e: 0, // ris 1 : bosse d'amure, bosse d'empointure
        r2a: 0, r2e: 0, // ris 2
        ecouteGV: 0.85, // 1 = bordée à fond (bôme dans l'axe)
        ecouteGe: 0.85, // écoute de génois sous le vent
        enrouleur: 0,   // 0 = génois déroulé, 1 = roulé
      },
      boomDrop: 0,      // 0 = bôme à sa place, 1 = tombée sur le bimini
      luffTight: true,  // guindant étarqué (drisse reprise sur la marque)
    };
  }
  const fwd = p => ({ x: Math.sin(p), y: Math.cos(p) });
  const stb = p => ({ x: Math.cos(p), y: -Math.sin(p) });
  function groundVel(b) { const f = fwd(b.psi), s = stb(b.psi); return { x: f.x * b.u + s.x * b.v, y: f.y * b.u + s.y * b.v }; }

  // ---------- état de la grand-voile ----------
  // Renvoie le niveau de ris pris (0, 1, 2), le facteur de surface, la hauteur du centre de voilure
  // et la qualité de forme (voile mal établie = moins de portance, plus de traînée).
  function mainState(b) {
    const S = b.spec, L = b.ln;
    let reef = 0;
    if (L.r2a > 0.97 && L.r2e > 0.97) reef = 2; else if (L.r1a > 0.97 && L.r1e > 0.97) reef = 1;
    const mark = S.reefMark[reef];
    const hoist = Math.min(L.drisse, mark) / mark;          // part du guindant envoyée
    let quality = b.luffTight ? 1 : 0.7;                    // guindant mou : voile poche
    if (reef === 0 && L.drisse < 0.985) quality = Math.min(quality, 0.55);
    if (L.balancine > 0.6) quality *= 0.85;                 // balancine étarquée : chute ouverte
    if (L.halebas < 0.3) quality *= 0.9;
    if (b.boomDrop > 0.3) quality *= 0.5;
    const area = S.mainArea * S.reefFactor[reef] * hoist;
    return { reef, area, quality, zCE: S.zCE * (0.6 + 0.4 * S.reefFactor[reef]) * (0.6 + 0.4 * hoist) };
  }

  // Coefficients d'une voile selon l'incidence (degrés)
  function coeffs(alpha, clMax, aOpt) {
    if (alpha <= 0) return { cl: 0, cd: 0.12, flog: true };               // voile qui faseye
    if (alpha <= aOpt) { const cl = clMax * alpha / aOpt; return { cl, cd: 0.03 + 0.07 * cl * cl, flog: alpha < 4 }; }
    const cl = Math.max(0.7, clMax - (alpha - aOpt) * 0.012);             // décrochage progressif
    const s = Math.sin((alpha - aOpt) * DEG);
    return { cl, cd: 0.03 + 0.07 * cl * cl + 1.15 * s * s, stall: true };
  }

  // Angle des voiles par rapport à l'axe (degrés), selon les écoutes
  const boomAngle = b => 3 + 82 * (1 - b.ln.ecouteGV);
  const genoaAngle = b => 9 + 75 * (1 - b.ln.ecouteGe);

  // ---------- forces ----------
  function forces(b, ctrl, env, t) {
    const S = b.spec;
    let X = 0, Y = 0, N = 0, Ysails = 0;
    const add = (fx, fy, px, py) => { X += fx; Y += fy; N += px * fy - py * fx; };

    // vent apparent
    const tws = env.tws(t), w = windVector(env.twd, tws);
    const g = groundVel(b), f = fwd(b.psi), s = stb(b.psi);
    const ax = w.x - g.x, ay = w.y - g.y;
    const vax = ax * f.x + ay * f.y, vay = ax * s.x + ay * s.y;
    const Va = Math.hypot(vax, vay) || 1e-6;
    const awa = Math.atan2(-vay, -vax) / DEG;  // d'où vient le vent apparent, + = tribord
    const side = awa >= 0 ? 1 : -1;             // amure : +1 tribord amures
    const cosH = Math.cos(b.heel);
    const q = 0.5 * RHO_AIR * Va * Va * cosH * cosH;
    const fl = { x: vax / Va, y: vay / Va };
    const yOff = -side * Math.abs(Math.sin(b.heel)) * 0.6; // centre de voilure déporté sous le vent par la gîte (par m de hauteur)
    // Force d'une voile : portance perpendiculaire à l'écoulement, du côté de la normale à la corde, + traînée.
    const sailForce = (deltaDeg, area, c) => {
      const d = deltaDeg * DEG, ch = { x: -Math.cos(d), y: -side * Math.sin(d) };
      let n = { x: -ch.y, y: ch.x }; if (n.x * fl.x + n.y * fl.y < 0) n = { x: -n.x, y: -n.y };
      const k = n.x * fl.x + n.y * fl.y; let l = { x: n.x - k * fl.x, y: n.y - k * fl.y }; const ll = Math.hypot(l.x, l.y) || 1; l = { x: l.x / ll, y: l.y / ll };
      const L = q * area * c.cl, D = q * area * c.cd;
      return { x: L * l.x + D * fl.x, y: L * l.y + D * fl.y };
    };

    const ms = mainState(b), absA = Math.abs(awa);
    // grand-voile : si la bôme est plus ouverte que le vent, la voile faseye
    const aMain = absA - boomAngle(b);
    const cm = coeffs(aMain, 1.3 * ms.quality, 17);
    if (ms.quality < 0.6) cm.cd *= 1.4;
    const fm = sailForce(Math.min(boomAngle(b), absA), ms.area, cm);
    add(fm.x, fm.y, S.mainX, yOff * ms.zCE); Ysails += fm.y;
    // génois
    const gArea = S.genoaArea * (1 - b.ln.enrouleur);
    const aGen = absA - genoaAngle(b);
    const cg = coeffs(aGen, 1.45, 20);
    const fg = sailForce(Math.min(genoaAngle(b), absA), gArea, cg);
    add(fg.x, fg.y, S.genoaX, yOff * S.zCE * 0.85); Ysails += fg.y;
    const zSail = (ms.area * ms.zCE + gArea * S.zCE * 0.85) / Math.max(1, ms.area + gArea);

    // carène : résistance qui monte fort vers la vitesse de coque (~7,8 nd)
    const u = b.u;
    X += -Math.sign(u) * (95 * u * u + 6.5 * u * u * u * u) - 60 * u;
    // quille : portance contre la dérive
    Y += -S.kKeel * Math.abs(u) * b.v - S.cy * b.v * Math.abs(b.v) - 800 * b.v;
    N += -S.cr * b.r * Math.abs(b.r) - S.crLin * b.r;
    // safran : perd son efficacité à forte gîte (il sort de l'eau)
    const delta = ctrl.rudder * S.rudderMax;
    const vt = b.v + b.r * S.rudderX, Vr = Math.max(Math.abs(u), 0.3);
    const vent = b.heel * side > 0 ? 1 : 1; // même effet sur les deux amures
    const heelDeg = Math.abs(b.heel) / DEG;
    const grip = heelDeg < 26 ? 1 : Math.max(0.15, 1 - (heelDeg - 26) / 14);
    const aoa = Math.max(-0.45, Math.min(0.45, delta + Math.atan2(vt, Vr) * Math.sign(u || 1)));
    add(0, -S.kRudder * u * Math.abs(u) * aoa * grip * vent, S.rudderX, 0);

    // moment de gîte (positif = vers tribord) et couple de redressement
    const Mheel = -Ysails * zSail * cosH; // force sous le vent (bâbord) → gîte à bâbord (négative)
    const phi = b.heel, Mright = b.mass * G * S.GM * Math.sin(phi) * (1 + 0.6 * Math.sin(phi) * Math.sin(phi));

    return { X, Y, N, Mheel: -Mheel, Mright, awa, aws: Va / KN, tws, side, aMain, aGen, cm, cg, ms, gArea, Ysails };
  }

  function step(b, ctrl, env, t, dt) {
    const F = forces(b, ctrl, env, t);
    b.u += dt * (F.X + b.my * b.v * b.r) / b.mx;
    b.v += dt * (F.Y - b.mx * b.u * b.r) / b.my;
    b.r += dt * F.N / b.Iz;
    b.psi += b.r * dt;
    // roulis : la gîte se fait du côté sous le vent
    const cRoll = 2 * 0.55 * Math.sqrt(b.mass * G * b.spec.GM * b.Ix);
    b.heelRate += dt * (F.Mheel - F.Mright - cRoll * b.heelRate) / b.Ix;
    b.heel += b.heelRate * dt;
    b.heel = Math.max(-80 * DEG, Math.min(80 * DEG, b.heel));
    const gv = groundVel(b); b.x += gv.x * dt; b.y += gv.y * dt;
    return F;
  }

  // ---------- gréement courant ----------
  // Bouts manœuvrables : où ils sont, s'ils passent dans un bloqueur, et leur vitesse au winch.
  const LINES = {
    drisse:    { label: 'Drisse de GV', side: 'bd', clutch: true, rate: 0.09 },
    r1a:       { label: 'Ris 1 · amure', side: 'bd', clutch: true, rate: 0.35 },
    r1e:       { label: 'Ris 1 · empointure', side: 'bd', clutch: true, rate: 0.22 },
    r2a:       { label: 'Ris 2 · amure', side: 'bd', clutch: true, rate: 0.35 },
    r2e:       { label: 'Ris 2 · empointure', side: 'bd', clutch: true, rate: 0.2 },
    balancine: { label: 'Balancine', side: 'td', clutch: true, rate: 0.5 },
    halebas:   { label: 'Hale-bas', side: 'td', clutch: true, rate: 0.45 },
    enrouleur: { label: 'Bosse d\u2019enrouleur', side: 'td', clutch: true, rate: 0.18 },
    ecouteGV:  { label: 'Écoute de GV', side: 'ck', clutch: false, rate: 0.3 },
    ecouteGe:  { label: 'Écoute de génois', side: 'ck', clutch: false, rate: 0.28 },
  };

  // Charge d'un bout (0 = libre, 1 = très chargé) : sert à savoir s'il « file » quand on ouvre le bloqueur
  // et si le winch peut le reprendre.
  function load(b, name, F) {
    const L = b.ln, sailing = F && F.cm && !F.cm.flog ? Math.min(1, F.aws / 25) : 0.1;
    switch (name) {
      case 'drisse': return L.drisse > 0.05 ? 0.4 + 0.6 * sailing : 0;
      case 'r1a': case 'r2a': return L[name] > 0.5 ? 0.6 : 0.1;
      case 'r1e': case 'r2e': return L[name] > 0.5 ? 0.8 * sailing + 0.2 : 0.1;
      case 'balancine': return L.balancine > 0.5 && L.drisse < 0.98 ? 0.7 : 0.1;
      case 'halebas': return L.halebas * 0.6;
      case 'enrouleur': return L.enrouleur > 0.05 ? 0.3 + 0.5 * Math.min(1, F ? F.aws / 25 : 0) : 0;
      default: return 0.5;
    }
  }

  // Une action sur un bout pendant dt. action : 'in' (border), 'out' (choquer) ou null.
  // clutchOpen : le bloqueur est ouvert. Renvoie { blocked, why, events }.
  function workLine(b, name, action, clutchOpen, F, dt) {
    const S = b.spec, L = b.ln, def = LINES[name], ev = [];
    const awaAbs = F ? Math.abs(F.awa) : 40;
    let rate = def.rate * dt;
    const res = { blocked: false, why: '', events: ev };
    const block = why => { res.blocked = true; res.why = why; };

    // bloqueur ouvert sans tenir le bout : il file s'il est chargé
    if (def.clutch && clutchOpen && action !== 'out' && action !== 'in') {
      const ld = load(b, name, F);
      b.idle = b.idle || {}; b.idle[name] = (b.idle[name] || 0) + dt;
      if (ld > 0.35 && b.idle[name] > 1.2) { // un instant pour prendre le bout en main, puis il file
        const before = L[name];
        L[name] = Math.max(0, L[name] - 0.6 * ld * dt);
        if (before > 0.05 && L[name] <= before - 0.0001) res.running = true;
      }
      return res;
    }
    if (b.idle) b.idle[name] = 0;
    if (!action) return res;
    if (action === 'out' && def.clutch && !clutchOpen) { block('Ouvrez le bloqueur pour choquer'); return res; }

    switch (name) {
      case 'drisse': {
        if (action === 'out') {
          if (awaAbs > 105) { block('Grand-voile plaquée sur les barres de flèche : remontez au près pour l\u2019affaler'); break; }
          if (F && !F.cm.flog && F.aMain > 6 && L.ecouteGV > 0.45) { block('La grand-voile porte : choquez l\u2019écoute de GV pour la déventer'); break; }
          L.drisse = Math.max(0, L.drisse - rate);
          b.luffTight = false;
        } else {
          const reef = L.r2a > 0.97 ? 2 : L.r1a > 0.97 ? 1 : 0, mark = S.reefMark[reef];
          if (L.drisse >= mark - 0.003) { L.drisse = mark; if (!b.luffTight) { b.luffTight = true; ev.push({ ok: true, txt: 'Guindant étarqué sur la marque' + (reef ? ' du ris ' + reef : '') }); } block('Drisse étarquée'); break; }
          if (L.halebas > 0.75 && reef === 0 && L.drisse > 0.9) rate *= 0.4; // hale-bas dur : ça force
          L.drisse = Math.min(mark, L.drisse + rate);
        }
        break;
      }
      case 'r1a': case 'r2a': {
        const k = name[1], mark = S.reefMark[+k];
        if (action === 'in') {
          if (L.drisse > mark + 0.025) { block('Choquez la drisse jusqu\u2019à la marque du ris ' + k + ' avant de border l\u2019amure'); break; }
          L[name] = Math.min(1, L[name] + rate);
        } else L[name] = Math.max(0, L[name] - rate);
        break;
      }
      case 'r1e': case 'r2e': {
        const k = name[1], mark = S.reefMark[+k];
        if (action === 'in') {
          if (L.drisse > mark + 0.025) { block('Le guindant est trop haut : l\u2019empointure ne descend pas'); break; }
          if (L['r' + k + 'a'] < 0.97 && !b['warnE' + k]) { b['warnE' + k] = true; ev.push({ pts: -5, txt: 'Empointure du ris ' + k + ' bordée avant l\u2019amure : le guindant n\u2019est pas tenu' }); }
          if (F && !F.cm.flog && L.ecouteGV > 0.6) rate *= 0.35; // écoute bordée : l'empointure force
          L[name] = Math.min(1, L[name] + rate);
        } else L[name] = Math.max(0, L[name] - rate);
        break;
      }
      case 'balancine': {
        if (action === 'in') {
          if (L.halebas > 0.5) { block('Le hale-bas retient la bôme : choquez-le avant de reprendre la balancine'); break; }
          L.balancine = Math.min(1, L.balancine + rate);
        } else L.balancine = Math.max(0, L.balancine - rate);
        break;
      }
      case 'halebas': {
        if (action === 'in') {
          if (L.balancine > 0.6) { block('La balancine tient la bôme : choquez-la avant d\u2019étarquer le hale-bas'); break; }
          L.halebas = Math.min(1, L.halebas + rate);
        } else L.halebas = Math.max(0, L.halebas - rate);
        break;
      }
      case 'enrouleur': {
        if (action === 'in') {
          if (L.ecouteGe > 0.6 && awaAbs < 100) { rate *= 0.25; res.why = 'Génois bordé : choquez un peu l\u2019écoute pour enrouler'; }
          L.enrouleur = Math.min(0.85, L.enrouleur + rate);
        } else L.enrouleur = Math.max(0, L.enrouleur - rate); // on déroule en bordant l'écoute
        break;
      }
      case 'ecouteGV': case 'ecouteGe': {
        L[name] = Math.max(0, Math.min(1, L[name] + (action === 'in' ? rate : -rate) * (action === 'in' && F && F.aws > 18 ? 0.6 : 1)));
        break;
      }
    }
    return res;
  }

  // La bôme tombe si la drisse est choquée sans balancine pour la tenir.
  function boomPhysics(b, dt) {
    const L = b.ln, ev = [];
    const unsupported = L.drisse < 0.975 && L.balancine < 0.55 && !(L.r1e > 0.9 || L.r2e > 0.9);
    const target = unsupported ? Math.min(1, (0.975 - L.drisse) * 12) : 0;
    const before = b.boomDrop;
    b.boomDrop += (target - b.boomDrop) * Math.min(1, dt * 3);
    if (before < 0.5 && b.boomDrop >= 0.5) ev.push({ pts: -15, txt: 'La bôme est tombée sur le bimini : reprenez la balancine avant de choquer la drisse' });
    return ev;
  }

  return { KN, DEG, MONO38, LINES, windVector, makeYacht, forces, step, mainState, boomAngle, genoaAngle, groundVel, workLine, boomPhysics, load };
})();
if (typeof module !== 'undefined') module.exports = Sail;
