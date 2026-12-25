// ManaSail — moteur de simulation 2D (portage Dart de web/src/sim.js).
// Repère monde : x = Est (m), y = Nord (m). Cap psi en radians, 0 = Nord, sens horaire.
// Repère bateau : x vers l'avant, y vers tribord. Moment N > 0 = rotation horaire.
import 'dart:math' as math;

const double kn = 0.514444; // m/s par nœud
const double deg = math.pi / 180;
const double rhoAir = 1.225;

class V2 {
  final double x, y;
  const V2(this.x, this.y);
  V2 operator +(V2 o) => V2(x + o.x, y + o.y);
  V2 operator -(V2 o) => V2(x - o.x, y - o.y);
  V2 operator *(double k) => V2(x * k, y * k);
  double dot(V2 o) => x * o.x + y * o.y;
  double get len => math.sqrt(x * x + y * y);
}

class BoatSpec {
  final String name;
  final double length, beam, hullW, massLight, massLoaded;
  final double enginesY, enginesX, rudderX;
  final double tMax, reverseEff, thrustTau;
  final double cx, cxLin, cy, cyLin, cr, crLin;
  final double kRudder, washK, rudderMax;
  final double windAreaSide, windAreaFront, windCdSide, windCdFront, windCE;
  const BoatSpec({
    required this.name,
    required this.length,
    required this.beam,
    required this.hullW,
    required this.massLight,
    required this.massLoaded,
    required this.enginesY,
    required this.enginesX,
    required this.rudderX,
    required this.tMax,
    required this.reverseEff,
    required this.thrustTau,
    required this.cx,
    required this.cxLin,
    required this.cy,
    required this.cyLin,
    required this.cr,
    required this.crLin,
    required this.kRudder,
    required this.washK,
    required this.rudderMax,
    required this.windAreaSide,
    required this.windAreaFront,
    required this.windCdSide,
    required this.windCdFront,
    required this.windCE,
  });
}

/// Catamaran de croisière 42 pieds générique (ordre de grandeur Lagoon 42 / Bali 4.2).
const cata42 = BoatSpec(
  name: 'Catamaran 42 pi',
  length: 12.8, beam: 7.7, hullW: 1.6,
  massLight: 12500, massLoaded: 15500,
  enginesY: 2.75, enginesX: -5.4, rudderX: -5.6,
  tMax: 4400, reverseEff: 0.6, thrustTau: 0.7,
  cx: 520, cxLin: 250, cy: 6500, cyLin: 2500, cr: 750000, crLin: 60000,
  kRudder: 770, washK: 490, rudderMax: 35 * deg,
  windAreaSide: 40, windAreaFront: 20, windCdSide: 1.2, windCdFront: 1.0, windCE: 1.0,
);

/// Vitesse de l'air (vers où il souffle) pour un vent qui vient de [fromDeg].
V2 windVector(double fromDeg, double knots) {
  final a = fromDeg * deg, s = knots * kn;
  return V2(-math.sin(a) * s, -math.cos(a) * s);
}

/// Courant qui porte vers [towardDeg].
V2 currentVector(double towardDeg, double knots) {
  final a = towardDeg * deg, s = knots * kn;
  return V2(math.sin(a) * s, math.cos(a) * s);
}

/// Rafales déterministes (somme de sinus), reproductibles.
double gustFactor(double t, double amount) {
  if (amount == 0) return 1;
  final g = 0.55 * math.sin(t * 0.21) + 0.3 * math.sin(t * 0.53 + 1.3) + 0.15 * math.sin(t * 1.37 + 2.1);
  return math.max(0.3, 1 + amount * g);
}

class Env {
  final V2 wind, current;
  final double gusts;
  const Env({required this.wind, required this.current, this.gusts = 0});
  static const calm = Env(wind: V2(0, 0), current: V2(0, 0));
}

class Controls {
  /// Fraction de poussée effective par moteur [bâbord, tribord], dans [-1, 1].
  final List<double> throttle;
  /// Barre dans [-1, 1], positif = tribord.
  double rudder;
  Controls({List<double>? throttle, this.rudder = 0}) : throttle = throttle ?? [0, 0];
}

class MooringLine {
  final String name;
  final double bx, by; // point d'amarrage à bord (repère bateau)
  final double ax, ay; // point fixe à terre ou au corps-mort
  double rest;
  final double k;
  final double? tighten;
  MooringLine({required this.name, required this.bx, required this.by, required this.ax, required this.ay, required this.rest, required this.k, this.tighten});
}

class Apparent {
  final double vax, vay, va;
  const Apparent(this.vax, this.vay, this.va);
}

class Forces {
  final double x, y, n;
  final Apparent apparent;
  const Forces(this.x, this.y, this.n, this.apparent);
}

class Boat {
  final BoatSpec spec;
  final double mass, mx, my, iz;
  double x, y, psi;
  double u, v = 0, r = 0; // vitesses par rapport à l'eau (repère bateau)
  final List<double> thrust = [0, 0];
  final List<bool> fouled = [false, false];
  final List<MooringLine> lines = [];

  Boat(this.spec, {bool loaded = false, this.x = 0, this.y = 0, double headingDeg = 0, this.u = 0})
      : mass = loaded ? spec.massLoaded : spec.massLight,
        mx = (loaded ? spec.massLoaded : spec.massLight) * 1.05,
        my = (loaded ? spec.massLoaded : spec.massLight) * 1.6,
        iz = (loaded ? spec.massLoaded : spec.massLight) * math.pow(0.28 * spec.length, 2) * 1.3,
        psi = headingDeg * deg;

  V2 get fwd => V2(math.sin(psi), math.cos(psi));
  V2 get stb => V2(math.cos(psi), -math.sin(psi));
  double get headingDeg => ((psi / deg) % 360 + 360) % 360;

  V2 toWorld(double px, double py) {
    final f = fwd, s = stb;
    return V2(x + f.x * px + s.x * py, y + f.y * px + s.y * py);
  }

  V2 groundVelocity(Env env) {
    final f = fwd, s = stb, c = env.current;
    return V2(f.x * u + s.x * v + c.x, f.y * u + s.y * v + c.y);
  }

  V2 pointVelocity(Env env, double px, double py) {
    final g = groundVelocity(env), f = fwd, s = stb;
    final vx = -r * py, vy = r * px;
    return V2(g.x + f.x * vx + s.x * vy, g.y + f.y * vx + s.y * vy);
  }

  /// Les quatre coins du rectangle hors-tout : avant bâbord, avant tribord, arrière tribord, arrière bâbord.
  List<V2> corners() {
    final l = spec.length / 2, w = spec.beam / 2;
    return [toWorld(l, -w), toWorld(l, w), toWorld(-l, w), toWorld(-l, -w)];
  }

  Forces forces(Controls ctrl, Env env, double t) {
    final sp = spec;
    double fx = 0, fy = 0, n = 0;
    void add(double ax, double ay, double px, double py) {
      fx += ax;
      fy += ay;
      n += px * ay - py * ax;
    }

    final ys = [-sp.enginesY, sp.enginesY];
    for (var i = 0; i < 2; i++) {
      add(thrust[i], 0, sp.enginesX, ys[i]);
    }

    // Carène
    fx += -sp.cx * u * u.abs() - sp.cxLin * u;
    fy += -sp.cy * v * v.abs() - sp.cyLin * v;
    n += -sp.cr * r * r.abs() - sp.crLin * r;

    // Safrans, chacun dans le flux de son hélice
    final delta = ctrl.rudder * sp.rudderMax;
    final vt = v + r * sp.rudderX;
    for (var i = 0; i < 2; i++) {
      final wash = thrust[i] > 0 ? math.sqrt(thrust[i] / sp.washK) : 0.0;
      final vel = u + wash;
      double side;
      if (vel >= 0) {
        final aoa = (delta + math.atan2(vt, math.max(vel, 0.3))).clamp(-0.5, 0.5);
        side = -sp.kRudder * vel * vel * aoa;
      } else {
        side = -0.7 * sp.kRudder * vel * vel.abs() * delta;
      }
      add(0, side, sp.rudderX, ys[i]);
    }

    // Vent sur le fardage
    final gf = gustFactor(t, env.gusts);
    final g = groundVelocity(env);
    final ax = env.wind.x * gf - g.x, ay = env.wind.y * gf - g.y;
    final f = fwd, s = stb;
    final vax = ax * f.x + ay * f.y, vay = ax * s.x + ay * s.y;
    final va = math.sqrt(vax * vax + vay * vay);
    add(0.5 * rhoAir * sp.windCdFront * sp.windAreaFront * vax * va, 0.5 * rhoAir * sp.windCdSide * sp.windAreaSide * vay * va, sp.windCE, 0);

    // Amarres : ressorts qui ne travaillent qu'en traction
    for (final ln in lines) {
      final p = toWorld(ln.bx, ln.by);
      final dx = ln.ax - p.x, dy = ln.ay - p.y, d = math.sqrt(dx * dx + dy * dy);
      if (d > ln.rest && d > 1e-6) {
        final pv = pointVelocity(env, ln.bx, ln.by);
        final ux = dx / d, uy = dy / d;
        final closing = -(pv.x * ux + pv.y * uy);
        final tension = ln.k * (d - ln.rest) + math.max(0, closing) * ln.k * 0.6;
        final wx = ux * tension, wy = uy * tension;
        add(wx * f.x + wy * f.y, wx * s.x + wy * s.y, ln.bx, ln.by);
      }
    }
    return Forces(fx, fy, n, Apparent(vax, vay, va));
  }

  void step(Controls ctrl, Env env, double t, double dt) {
    final sp = spec;
    for (var i = 0; i < 2; i++) {
      final c = fouled[i] ? 0.0 : ctrl.throttle[i];
      final target = sp.tMax * (c >= 0 ? c : c * sp.reverseEff);
      thrust[i] += (target - thrust[i]) * math.min(1, dt / sp.thrustTau);
    }
    final f = forces(ctrl, env, t);
    u += dt * (f.x + my * v * r) / mx;
    v += dt * (f.y - mx * u * r) / my;
    r += dt * f.n / iz;
    psi += r * dt;
    final g = groundVelocity(env);
    x += g.x * dt;
    y += g.y * dt;
  }
}

// ---------- Géométrie ----------
class Rect2 {
  final double x, y, w, h; // x, y = coin sud-ouest
  const Rect2(this.x, this.y, this.w, this.h);
  List<V2> get poly => [V2(x, y), V2(x + w, y), V2(x + w, y + h), V2(x, y + h)];
}

bool polysOverlap(List<V2> a, List<V2> b) {
  for (final poly in [a, b]) {
    for (var i = 0; i < poly.length; i++) {
      final p = poly[i], q = poly[(i + 1) % poly.length];
      final nx = q.y - p.y, ny = p.x - q.x;
      var amin = double.infinity, amax = -double.infinity, bmin = double.infinity, bmax = -double.infinity;
      for (final v in a) {
        final d = v.x * nx + v.y * ny;
        amin = math.min(amin, d);
        amax = math.max(amax, d);
      }
      for (final v in b) {
        final d = v.x * nx + v.y * ny;
        bmin = math.min(bmin, d);
        bmax = math.max(bmax, d);
      }
      if (amax < bmin || bmax < amin) return false;
    }
  }
  return true;
}

double segDist(double px, double py, double ax, double ay, double bx, double by) {
  final dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  final t = l2 > 0 ? (((px - ax) * dx + (py - ay) * dy) / l2).clamp(0.0, 1.0) : 0.0;
  final cx = ax + t * dx, cy = ay + t * dy;
  return math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

// ---------- Scénario : port, place à la pendille ----------
const double slotW = 9.5;

/// La place cible (0) est une place catamaran, plus large : les voisins sont décalés de 1,5 m.
double slotX(int k) => k * slotW + k.sign * 1.5;

class MooredBoat {
  final int slot;
  final double beam, len;
  final bool cata;
  final Rect2 rect;
  final bool bowNorth;
  const MooredBoat(this.slot, this.beam, this.len, this.cata, this.rect, this.bowNorth);
}

class Pendille {
  final int slot;
  final double ax, ay, bx, by;
  const Pendille(this.slot, this.ax, this.ay, this.bx, this.by);
}

class Marina {
  final double quayY = 0, oppositeQuayY = -60, xMin = -40, xMax = 40;
  final List<MooredBoat> neighbours, opposite;
  final List<Pendille> pendilles;
  final V2 sinker = const V2(0, -30);
  final List<V2> bollards = const [V2(-3.6, 0), V2(3.6, 0)];
  final V2 start = const V2(-34, -36);
  final double startHeading = 90, startU = 0.6;

  Marina._(this.neighbours, this.opposite, this.pendilles);

  factory Marina() {
    const n = [
      [-3, 4.1, 12.0, 0], [-2, 4.3, 13.0, 0], [-1, 6.8, 12.0, 1],
      [1, 4.2, 12.5, 0], [2, 7.2, 13.0, 1], [3, 3.9, 11.5, 0],
    ];
    final neighbours = [
      for (final e in n)
        MooredBoat(e[0].toInt(), e[1].toDouble(), e[2].toDouble(), e[3] == 1,
            Rect2(slotX(e[0].toInt()) - e[1] / 2, -0.8 - e[2].toDouble(), e[1].toDouble(), e[2].toDouble()), false),
    ];
    const beams = [4.0, 6.9, 4.3, 4.1, 7.4, 4.2, 4.0], lens = [11.5, 12.5, 13.0, 12.0, 13.5, 12.5, 11.0];
    final opposite = [
      for (var i = 0; i < 7; i++)
        MooredBoat(i - 3, beams[i], lens[i], beams[i] > 6, Rect2((i - 3) * slotW + 3 - beams[i] / 2, -58.2, beams[i], lens[i]), true),
    ];
    final pendilles = [for (var k = -3; k <= 3; k++) Pendille(k, slotX(k), 0, slotX(k), -30)];
    return Marina._(neighbours, opposite, pendilles);
  }

  /// Noms des obstacles touchés par le bateau (vide si aucun).
  List<String> obstaclesHit(Boat b) {
    final c = b.corners(), hits = <String>{};
    for (final p in c) {
      if (p.y > quayY) {
        hits.add('le quai');
      } else if (p.y < oppositeQuayY) {
        hits.add('le ponton d\u2019en face');
      } else if (p.x < xMin - 10 || p.x > xMax + 10) {
        hits.add('la digue');
      }
    }
    for (final m in [...neighbours, ...opposite]) {
      if (polysOverlap(c, m.rect.poly)) hits.add(m.cata ? 'le catamaran voisin' : 'le voilier voisin');
    }
    return hits.toList();
  }

  /// Une hélice qui tourne au-dessus d'une pendille près du quai l'aspire. Renvoie les moteurs touchés.
  List<int> checkFouling(Boat b, Controls ctrl) {
    final sp = b.spec, out = <int>[];
    final ys = [-sp.enginesY, sp.enginesY];
    for (var i = 0; i < 2; i++) {
      if (b.fouled[i] || ctrl.throttle[i].abs() < 0.05) continue;
      final p = b.toWorld(sp.enginesX, ys[i]);
      if (p.y < -8) continue;
      for (final pd in pendilles) {
        if (pd.slot == 0 && b.lines.isNotEmpty) continue;
        if (segDist(p.x, p.y, pd.ax, pd.ay, pd.bx, -8) < 0.6) {
          b.fouled[i] = true;
          out.add(i);
          break;
        }
      }
    }
    return out;
  }

  DockState dockState(Boat b, Env env) {
    final stern = b.toWorld(-b.spec.length / 2, 0);
    final c = b.corners();
    final headingErr = (((b.psi / deg - 180) % 360 + 540) % 360 - 180).abs();
    return DockState(
      lateral: stern.x,
      gap: quayY - math.max(c[2].y, c[3].y),
      headingErr: headingErr,
      speed: b.groundVelocity(env).len,
      yawRate: b.r.abs() / deg,
    );
  }

  void attachSternLines(Boat b) {
    final sp = b.spec;
    final pts = [V2(-sp.length / 2, -sp.beam / 2 + 0.4), V2(-sp.length / 2, sp.beam / 2 - 0.4)];
    for (var i = 0; i < 2; i++) {
      final w = b.toWorld(pts[i].x, pts[i].y), a = bollards[i];
      final d = (a - w).len;
      b.lines.add(MooringLine(name: i == 0 ? 'amarre arrière bâbord' : 'amarre arrière tribord', bx: pts[i].x, by: pts[i].y, ax: a.x, ay: a.y, rest: d + 0.15, k: 40000));
    }
  }

  void attachPendille(Boat b) {
    final sp = b.spec, bow = b.toWorld(sp.length / 2, 0);
    final d = (sinker - bow).len;
    b.lines.add(MooringLine(name: 'pendille', bx: sp.length / 2 - 0.3, by: 0, ax: sinker.x, ay: sinker.y, rest: d + 0.5, k: 15000, tighten: d - 0.5));
  }
}

class DockState {
  final double lateral, gap, headingErr, speed, yawRate;
  const DockState({required this.lateral, required this.gap, required this.headingErr, required this.speed, required this.yawRate});

  bool inPosition([double tol = 1]) =>
      lateral.abs() < 1.3 * tol && gap > 0.2 && gap < 2.2 * tol && headingErr < 12 * tol && speed < 0.3 && yawRate < 2;
}
