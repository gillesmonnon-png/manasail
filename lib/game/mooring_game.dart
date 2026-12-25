// Logique de la mission « amarrage à la pendille », indépendante de l'affichage.
import 'dart:math' as math;

import '../sim/sim.dart';

class Scenario {
  final String id, name, note;
  final double windKn, windFrom, currentKn, currentToward;
  final bool gusts;
  const Scenario(this.id, this.name, this.note, this.windKn, this.windFrom, this.currentKn, this.currentToward, this.gusts);
}

const scenarios = [
  Scenario('calme', 'Calme plat', 'Pour prendre en main les deux moteurs', 3, 180, 0, 90, false),
  Scenario('travers', 'Vent de travers', '12 nd d\u2019ouest, le bateau dérive vers les voisins', 12, 270, 0, 90, true),
  Scenario('terre', 'Vent de terre', '15 nd du quai, il repousse la poupe vers le large', 15, 0, 0, 90, true),
  Scenario('large', 'Vent du large et courant', '10 nd vers le quai, courant traversier 0,8 nd', 10, 190, 0.8, 90, true),
];

class GameConfig {
  String scenarioId;
  double windKn, windFrom, currentKn, currentToward;
  bool gusts, loaded, help;
  /// Préparation : pare-battages, amarres prêtes, équipier à l'avant, annonce VHF.
  List<bool> prep;
  GameConfig({
    this.scenarioId = 'calme',
    this.windKn = 3,
    this.windFrom = 180,
    this.currentKn = 0,
    this.currentToward = 90,
    this.gusts = false,
    this.loaded = false,
    this.help = true,
    List<bool>? prep,
  }) : prep = prep ?? [false, false, false, false];

  void apply(Scenario s) {
    scenarioId = s.id;
    windKn = s.windKn;
    windFrom = s.windFrom;
    currentKn = s.currentKn;
    currentToward = s.currentToward;
    gusts = s.gusts;
  }

  String get scenarioName => scenarios.where((s) => s.id == scenarioId).map((s) => s.name).firstOrNull ?? 'Conditions libres';
}

class GameEvent {
  final double t;
  final String text;
  final int points;
  const GameEvent(this.t, this.text, this.points);
}

enum Phase { approach, sternLines, pendille, finished }

enum CrewTask { lines, pendille }

/// Commande monolevier : point mort, cran « lent » embrayé au ralenti, puis les gaz.
class Lever {
  static const neutral = 0.10, cranEnd = 0.28, cran = 0.19, idle = 0.10, shiftDelay = 0.6;
  static final steps = () {
    final g = <double>[];
    for (var v = 0.36; v <= 1.001; v += 0.08) {
      g.add(double.parse(v.toStringAsFixed(2)));
    }
    return [...g.reversed.map((v) => -v), -cran, 0.0, cran, ...g];
  }();

  /// Position avec les crans : point mort et ralenti « collent ».
  static double snap(double v) {
    v = v.clamp(-1.0, 1.0);
    final a = v.abs();
    if (a < neutral) return 0;
    if (a < cranEnd) return v.sign * cran;
    return v;
  }

  static double thrustFrac(double a) => a < cranEnd ? idle : idle + (a - cranEnd) / (1 - cranEnd) * (1 - idle);

  /// Pourcentage de gaz affiché au-delà du ralenti.
  static int gasPercent(double a) => a < cranEnd ? 0 : ((a - cranEnd) / (1 - cranEnd) * 100).round();

  static int rpm(double a) => a < cranEnd ? 800 : ((800 + 2400 * (a - cranEnd) / (1 - cranEnd)) / 50).round() * 50;

  static double step(double current, int dir) {
    var idx = 0;
    var best = 9.0;
    for (var j = 0; j < steps.length; j++) {
      final d = (steps[j] - current).abs();
      if (d < best) {
        best = d;
        idx = j;
      }
    }
    return steps[(idx + dir).clamp(0, steps.length - 1)];
  }
}

typedef GameNotice = void Function(String message, NoticeKind kind);

enum NoticeKind { info, good, bad, clunk }

class MooringGame {
  final GameConfig cfg;
  final Marina marina = Marina();
  late Boat boat;
  late Env env;
  final Controls ctrl = Controls();
  final List<double> lever = [0, 0];
  final List<int> gear = [0, 0];
  final List<double> _gearT = [0, 0];
  double t = 0;
  Phase phase = Phase.approach;
  final List<GameEvent> events = [];
  int score = 100;
  CrewTask? crew;
  double crewLeft = 0;
  bool stopped = false;
  double _stopWait = 0;
  final List<V2> trail = [];
  final Map<String, double> _last = {};
  String task = 'Entrez dans le port et présentez la poupe à la place libre, entre les deux pendilles magenta.';
  GameNotice? onNotice;

  MooringGame(this.cfg, {this.onNotice}) {
    boat = Boat(cata42, loaded: cfg.loaded, x: marina.start.x, y: marina.start.y, headingDeg: marina.startHeading, u: marina.startU);
    env = Env(wind: windVector(cfg.windFrom, cfg.windKn), current: currentVector(cfg.currentToward, cfg.currentKn), gusts: cfg.gusts ? 0.35 : 0);
    const prepNames = ['Pare-battages non installés', 'Amarres arrière non préparées', 'Pas d\u2019équipier à l\u2019avant', 'Arrivée non annoncée à la capitainerie'];
    for (var i = 0; i < 4; i++) {
      if (!cfg.prep[i]) _event(prepNames[i], -5);
    }
  }

  void _event(String text, int pts) {
    events.add(GameEvent(t, text, pts));
    score = math.max(0, score + pts);
  }

  void _notice(String m, [NoticeKind k = NoticeKind.info]) => onNotice?.call(m, k);

  DockState get dock => marina.dockState(boat, env);
  bool get inPosition => phase == Phase.approach && crew == null && t > 1 && dock.inPosition(cfg.help ? 1.15 : 1);
  bool get canPassLines => inPosition;
  bool get canTakePendille => phase == Phase.sternLines && crew == null;
  bool get canStop => phase == Phase.pendille && !stopped;
  bool get finished => phase == Phase.finished;
  double get elapsed => t;

  // ---------- Manettes ----------
  void setLever(int i, double v, {bool coupled = false}) {
    if (stopped) return;
    final s = Lever.snap(v);
    if (coupled) {
      lever[0] = s;
      lever[1] = s;
    } else {
      lever[i] = s;
    }
  }

  void stepLever(int i, int dir, {bool coupled = false}) => setLever(i, Lever.step(lever[i], dir), coupled: coupled);

  void neutralAll() {
    lever[0] = 0;
    lever[1] = 0;
  }

  void _engineCmd(double dt) {
    for (var i = 0; i < 2; i++) {
      final l = lever[i];
      final want = l.abs() < Lever.neutral ? 0 : l.sign.toInt();
      if (want == 0) {
        gear[i] = 0;
        _gearT[i] = 0;
      } else if (gear[i] != want) {
        gear[i] = 0;
        _gearT[i] += dt;
        if (_gearT[i] >= Lever.shiftDelay) {
          gear[i] = want;
          _gearT[i] = 0;
          _notice('', NoticeKind.clunk);
          if (l.abs() > 0.45 && t - (_last['inv$i'] ?? -9) > 5) {
            _event('Inverseur ${i == 1 ? 'tribord' : 'bâbord'} embrayé avec les gaz ouverts : passez par le ralenti', -5);
            _notice('Embrayage brutal : repassez par le cran de ralenti', NoticeKind.bad);
            _last['inv$i'] = t;
          }
        }
      }
      ctrl.throttle[i] = (gear[i] != 0 && gear[i] == want) ? gear[i] * Lever.thrustFrac(l.abs()) : 0;
    }
  }

  // ---------- Pas de simulation ----------
  static const dt = 1 / 120;

  double _acc = 0;

  /// Avance la simulation de [seconds] (pas fixe de 1/120 s).
  void tick(double seconds) {
    _acc += seconds;
    while (_acc >= dt && !finished) {
      _step(dt);
      _acc -= dt;
    }
  }

  void _step(double dt) {
    _engineCmd(dt);
    final px = boat.x, py = boat.y, ppsi = boat.psi;
    final c = stopped ? Controls(throttle: [0, 0], rudder: ctrl.rudder) : ctrl;
    boat.step(c, env, t, dt);
    t += dt;

    for (final ln in boat.lines) {
      final tg = ln.tighten;
      if (tg != null && ln.rest > tg) ln.rest = math.max(tg, ln.rest - 0.35 * dt);
    }

    // Contacts
    final hits = marina.obstaclesHit(boat);
    if (hits.isNotEmpty) {
      final sp = boat.groundVelocity(env).len + boat.r.abs() * 6;
      boat
        ..x = px
        ..y = py
        ..psi = ppsi
        ..u *= -0.25
        ..v *= -0.25
        ..r *= -0.25;
      for (final h in hits) {
        if (t - (_last[h] ?? -9) > 2) {
          final k = sp / kn;
          if (k < 0.5 && cfg.prep[0]) {
            _event('Contact léger contre $h (${fmt(k)} nd), amorti par les pare-battages', -5);
            _notice('Contact léger contre $h');
          } else {
            _event('Choc contre $h à ${fmt(k)} nd${cfg.prep[0] ? '' : ', sans pare-battages'}', -20);
            _notice('Choc contre $h !', NoticeKind.bad);
          }
        }
        _last[h] = t;
      }
    }

    // Pendilles dans les hélices
    if (!stopped) {
      for (final i in marina.checkFouling(boat, ctrl)) {
        final side = i == 1 ? 'tribord' : 'bâbord';
        _event('Pendille voisine prise dans l\u2019hélice $side, moteur calé', -25);
        _notice('Pendille dans l\u2019hélice $side ! Moteur $side calé.', NoticeKind.bad);
      }
    }
    if (t % 0.5 < dt) {
      trail.add(V2(boat.x, boat.y));
      if (trail.length > 160) trail.removeAt(0);
    }

    // Équipage
    if (crew != null) {
      crewLeft -= dt;
      final d = dock;
      final holding = crew == CrewTask.lines ? (d.lateral.abs() < 2 && d.gap > 0.1 && d.gap < 3 && d.headingErr < 20) : true;
      if (!holding) {
        _notice('Trop loin : l\u2019équipier n\u2019a pas pu passer les amarres', NoticeKind.bad);
        _event('Amarres arrière ratées, bateau écarté de la place', -10);
        crew = null;
      } else if (crewLeft <= 0) {
        if (crew == CrewTask.lines) {
          marina.attachSternLines(boat);
          phase = Phase.sternLines;
          _event('Amarres arrière passées et tournées', 0);
          _notice('Amarres arrière tournées', NoticeKind.good);
          task = 'Gardez une marche avant lente sur les amarres, puis demandez la pendille.';
        } else {
          marina.attachPendille(boat);
          phase = Phase.pendille;
          _event('Pendille reprise et étarquée à l\u2019avant', 0);
          _notice('Pendille étarquée', NoticeKind.good);
          task = 'Le bateau est tenu : point mort et coupez les moteurs.';
        }
        crew = null;
      }
    }
    if (stopped && phase == Phase.pendille) {
      _stopWait -= dt;
      if (_stopWait <= 0) _finish();
    }
  }

  // ---------- Actions d'équipage ----------
  void passSternLines() {
    if (!canPassLines) return;
    if (!cfg.prep[1]) _event('Amarres non préparées : 6 s perdues à les sortir du coffre', -5);
    crew = CrewTask.lines;
    crewLeft = cfg.prep[1] ? 6 : 12;
    _notice('L\u2019équipier passe les amarres arrière… tenez la position');
  }

  void takePendille() {
    if (!canTakePendille) return;
    if (!cfg.prep[2]) _event('Personne à l\u2019avant : la pendille prend plus de temps', -5);
    crew = CrewTask.pendille;
    crewLeft = cfg.prep[2] ? 8 : 14;
    _notice('L\u2019équipier remonte la pendille vers l\u2019avant…');
  }

  void stopEngines() {
    if (!canStop) return;
    if (lever.any((v) => v.abs() >= Lever.neutral)) _event('Moteurs coupés sans repasser au point mort', -5);
    stopped = true;
    _stopWait = 4;
    neutralAll();
    ctrl.throttle[0] = 0;
    ctrl.throttle[1] = 0;
    task = 'Moteurs coupés. Le bateau se pose sur ses amarres…';
  }

  void _finish() {
    final d = dock;
    if (!(d.gap > 0.1 && d.gap < 3 && d.headingErr < 25)) _event('Bateau mal positionné une fois amarré', -15);
    if (t > 420) _event('Manœuvre longue (plus de 7 min)', -10);
    phase = Phase.finished;
  }

  int get stars => score >= 90 ? 3 : score >= 70 ? 2 : score >= 50 ? 1 : 0;

  List<String> get tips {
    bool has(String s) => events.any((e) => e.text.contains(s));
    final out = <String>[];
    if (has('Choc')) out.add('Dans les dix derniers mètres, ne dépassez pas 0,5 nœud. Un coup d\u2019avant bref suffit pour casser l\u2019erre.');
    if (has('hélice')) out.add('Restez à l\u2019écart des pendilles voisines près du quai, ou passez au point mort au moment de les survoler.');
    if (has('ratées')) out.add('Stabilisez le bateau à 1 ou 2 m du quai, cap à 180°, avant d\u2019envoyer l\u2019équipier aux amarres.');
    if (has('Inverseur')) out.add('Point mort, un temps, cran lent, puis seulement les gaz : l\u2019inverseur vous dira merci.');
    if (cfg.prep.contains(false)) out.add('La préparation se fait avant d\u2019entrer au port : c\u2019est la moitié de la réussite.');
    if (cfg.windKn >= 10) out.add('Par vent de travers, présentez-vous légèrement au vent de la place : la dérive vous ramènera dessus.');
    if (out.isEmpty) out.add('Propre. Essayez maintenant avec rafales et bateau chargé, ou sans les aides visuelles.');
    return out;
  }

  // Aide aux tests : place le bateau à l'arrêt.
  void place(double x, double y, double headingDeg) {
    boat
      ..x = x
      ..y = y
      ..psi = headingDeg * deg
      ..u = 0
      ..v = 0
      ..r = 0;
  }
}

String fmt(double v, [int d = 1]) => v.toStringAsFixed(d).replaceAll('.', ',');

String cardinal(double d) => const ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][(((d % 360) + 360) % 360 / 45).round() % 8];
