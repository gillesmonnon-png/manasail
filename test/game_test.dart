import 'package:flutter_test/flutter_test.dart';
import 'package:manasail/game/mooring_game.dart';
import 'package:manasail/sim/sim.dart';

void main() {
  group('manette monolevier', () {
    test('crans : point mort et ralenti collent', () {
      expect(Lever.snap(0.05), 0);
      expect(Lever.snap(0.15), Lever.cran);
      expect(Lever.snap(-0.25), -Lever.cran);
      expect(Lever.snap(0.6), 0.6);
    });
    test('un toucher = un cran : point mort → lent → gaz', () {
      expect(Lever.step(0, 1), Lever.cran);
      expect(Lever.step(Lever.cran, 1), 0.36);
      expect(Lever.step(Lever.cran, -1), 0);
      expect(Lever.step(0, -1), -Lever.cran);
    });
    test('l\u2019inverseur embraye après 0,6 s, au ralenti', () {
      final g = MooringGame(GameConfig(prep: [true, true, true, true]));
      g.setLever(0, 0.2);
      g.tick(0.3);
      expect(g.gear[0], 0);
      expect(g.ctrl.throttle[0], 0);
      g.tick(0.5);
      expect(g.gear[0], 1);
      expect(g.ctrl.throttle[0], closeTo(Lever.idle, 1e-9));
    });
    test('embrayer gaz ouverts coûte des points', () {
      final g = MooringGame(GameConfig(prep: [true, true, true, true]));
      g.setLever(1, -0.8);
      g.tick(1);
      expect(g.events.any((e) => e.text.contains('Inverseur')), isTrue);
    });
  });

  test('mission complète : amarres, pendille, moteurs coupés → 3 étoiles', () {
    final g = MooringGame(GameConfig(prep: [true, true, true, true]));
    g.tick(1.2);
    g.place(0, -1.2 - cata42.length / 2, 180);
    g.tick(0.5);
    expect(g.canPassLines, isTrue);
    g.passSternLines();
    g.tick(7);
    expect(g.phase, Phase.sternLines);
    g.takePendille();
    g.tick(9);
    expect(g.phase, Phase.pendille);
    g.tick(3);
    g.stopEngines();
    g.tick(5);
    expect(g.finished, isTrue);
    expect(g.score, 100);
    expect(g.stars, 3);
  });

  test('préparation oubliée : pénalités dès le départ', () {
    final g = MooringGame(GameConfig());
    expect(g.score, 80);
  });
}
