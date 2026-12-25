import 'package:flutter_test/flutter_test.dart';
import 'package:manasail/sim/sim.dart';

Boat run(Boat b, Controls c, Env env, double secs) {
  const dt = 1 / 120;
  var t = 0.0;
  for (var i = 0; i < secs / dt; i++) {
    b.step(c, env, t, dt);
    t += dt;
  }
  return b;
}

double hdg(Boat b) => b.psi / deg;

void main() {
  test('deux moteurs à fond : vitesse max réaliste et route droite', () {
    final b = run(Boat(cata42), Controls(throttle: [1, 1]), Env.calm, 120);
    expect(b.u / kn, inInclusiveRange(7, 9));
    expect(hdg(b).abs(), lessThan(0.5));
  });

  test('marche arrière à fond', () {
    final b = run(Boat(cata42), Controls(throttle: [-1, -1]), Env.calm, 120);
    expect(b.u / kn, inInclusiveRange(-7.5, -4.5));
  });

  test('ralenti embrayé : environ 2 nd en avant, 1,5 nd en arrière', () {
    expect(run(Boat(cata42), Controls(throttle: [0.1, 0.1]), Env.calm, 60).u / kn, inInclusiveRange(1.6, 2.6));
    expect(run(Boat(cata42), Controls(throttle: [-0.1, -0.1]), Env.calm, 60).u / kn, inInclusiveRange(-2.0, -1.1));
  });

  test('moteurs opposés : pivote presque sur place vers tribord', () {
    final b = run(Boat(cata42), Controls(throttle: [0.5, -0.8]), Env.calm, 30);
    expect(b.r / deg, inInclusiveRange(3, 12));
    expect(V2(b.x, b.y).len, lessThan(8));
  });

  test('barre à tribord en avant : abat vers tribord', () {
    final b = run(Boat(cata42, u: 2.5), Controls(throttle: [0.4, 0.4], rudder: 1), Env.calm, 10);
    expect(hdg(b), greaterThan(20));
  });

  test('barre à tribord en marche arrière : étrave vers bâbord', () {
    final b = run(Boat(cata42, u: -1.5), Controls(throttle: [-0.4, -0.4], rudder: 1), Env.calm, 10);
    expect(hdg(b), lessThan(-5));
  });

  test('safran sans vitesse ni flux d\u2019hélice : aucun effet', () {
    final b = run(Boat(cata42), Controls(rudder: 1), Env.calm, 10);
    expect(hdg(b).abs(), lessThan(0.01));
  });

  test('vent de travers 15 nd : dérive sous le vent, l\u2019étrave abat', () {
    final env = Env(wind: windVector(270, 15), current: const V2(0, 0));
    final b = run(Boat(cata42), Controls(), env, 20);
    final g = b.groundVelocity(env);
    expect(g.x / kn, inInclusiveRange(0.5, 3));
    expect(hdg(b), greaterThan(5));
  });

  test('courant 1 nd : le bateau est porté', () {
    final env = Env(wind: const V2(0, 0), current: currentVector(90, 1));
    final b = run(Boat(cata42), Controls(), env, 30);
    expect((b.groundVelocity(env).x / kn - 1).abs(), lessThan(0.1));
  });

  test('bateau chargé : accélère moins vite', () {
    final l = run(Boat(cata42), Controls(throttle: [1, 1]), Env.calm, 5);
    final c = run(Boat(cata42, loaded: true), Controls(throttle: [1, 1]), Env.calm, 5);
    expect(c.u, lessThan(l.u));
  });

  test('amarres arrière + pendille tiennent le bateau par 20 nd de travers', () {
    final m = Marina();
    final env = Env(wind: windVector(270, 20), current: const V2(0, 0));
    final b = Boat(cata42, x: 0, y: -1.2 - cata42.length / 2, headingDeg: 180);
    m.attachSternLines(b);
    m.attachPendille(b);
    b.lines[2].rest = b.lines[2].tighten!;
    run(b, Controls(), env, 60);
    final d = m.dockState(b, env);
    expect(d.lateral.abs(), lessThan(1.5));
    expect(d.headingErr, lessThan(25));
    expect(d.speed, lessThan(0.05));
    expect(m.obstaclesHit(b), isEmpty);
  });

  test('détection des contacts et de la place', () {
    final m = Marina();
    final ok = Boat(cata42, x: 0, y: -1.0 - cata42.length / 2, headingDeg: 180);
    expect(m.obstaclesHit(ok), isEmpty);
    expect(m.dockState(ok, Env.calm).inPosition(), isTrue);
    expect(m.obstaclesHit(Boat(cata42, x: -6, y: -8, headingDeg: 180)), contains('le catamaran voisin'));
    expect(m.obstaclesHit(Boat(cata42, x: 0, y: -6, headingDeg: 180)), contains('le quai'));
  });

  test('hélice au-dessus d\u2019une pendille voisine près du quai : engagée', () {
    final m = Marina();
    final b = Boat(cata42, x: slotX(1) + cata42.enginesY, y: -3 - cata42.enginesX, headingDeg: 0);
    final ev = m.checkFouling(b, Controls(throttle: [0.3, 0.3]));
    expect(ev, [0]);
    expect(b.fouled[0], isTrue);
  });
}
