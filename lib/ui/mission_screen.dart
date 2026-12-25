// Écran de mission : briefing, simulation, débriefing.
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';

import '../game/mooring_game.dart';
import 'cockpit.dart';
import 'harbour_painter.dart';

class MissionScreen extends StatefulWidget {
  const MissionScreen({super.key});
  @override
  State<MissionScreen> createState() => _MissionScreenState();
}

class _MissionScreenState extends State<MissionScreen> with SingleTickerProviderStateMixin {
  final cfg = GameConfig();
  late MooringGame game;
  late final Ticker _ticker;
  final _frame = ValueNotifier<int>(0);
  final cam = Camera();
  Duration _last = Duration.zero;
  bool mapView = false, paused = true, briefing = true, debrief = false;
  double _uiAcc = 0;
  String? toast;
  NoticeKind toastKind = NoticeKind.info;
  final Map<String, int> best = {};
  int _toastId = 0;

  @override
  void initState() {
    super.initState();
    game = _newGame();
    _ticker = createTicker(_onTick)..start();
  }

  MooringGame _newGame() => MooringGame(cfg, onNotice: _onNotice);

  void _onNotice(String m, NoticeKind k) {
    if (k == NoticeKind.clunk) {
      HapticFeedback.lightImpact();
      return;
    }
    if (k == NoticeKind.bad) HapticFeedback.heavyImpact();
    final id = ++_toastId;
    setState(() {
      toast = m;
      toastKind = k;
    });
    Future.delayed(const Duration(milliseconds: 2800), () {
      if (mounted && id == _toastId) setState(() => toast = null);
    });
  }

  void _onTick(Duration now) {
    final dt = ((now - _last).inMicroseconds / 1e6).clamp(0.0, 0.1);
    _last = now;
    if (!paused && !briefing && !debrief) {
      game.tick(dt);
      if (game.finished) {
        final prev = best[cfg.scenarioId] ?? 0;
        if (game.score > prev) best[cfg.scenarioId] = game.score;
        _prevBest = prev;
        setState(() => debrief = true);
      }
    }
    _frame.value++;
    _uiAcc += dt;
    if (_uiAcc > 0.1) {
      _uiAcc = 0;
      if (!briefing) setState(() {});
    }
  }

  int _prevBest = 0;

  void _start() {
    setState(() {
      game = _newGame();
      cam.init = false;
      briefing = false;
      debrief = false;
      paused = false;
    });
  }

  @override
  void dispose() {
    _ticker.dispose();
    _frame.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Palette.panel,
      body: LayoutBuilder(builder: (context, c) {
        final portrait = c.maxWidth < 900 || c.maxHeight > c.maxWidth;
        final stage = _stage();
        final panel = CockpitPanel(game: game, compact: portrait);
        return Stack(children: [
          portrait
              ? Column(children: [Expanded(child: stage), SizedBox(height: c.maxHeight * 0.46, child: panel)])
              : Row(children: [Expanded(child: stage), SizedBox(width: 340, child: panel)]),
          if (briefing) _overlay(_Briefing(cfg: cfg, onGo: _start, onChanged: () => setState(() {}))),
          if (debrief) _overlay(_Debrief(game: game, prevBest: _prevBest, onRetry: _start, onConditions: () => setState(() {
                debrief = false;
                briefing = true;
              }))),
        ]);
      }),
    );
  }

  Widget _overlay(Widget child) => Positioned.fill(
        child: Container(
          color: const Color(0xD90B161C),
          alignment: Alignment.center,
          padding: const EdgeInsets.all(16),
          child: SafeArea(child: child),
        ),
      );

  Widget _stage() {
    return ClipRect(
      child: Stack(children: [
        Positioned.fill(child: CustomPaint(painter: HarbourPainter(game, cam, mapView, _frame))),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(children: [
              Flexible(
                child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(color: Palette.sea.withValues(alpha: 0.7), borderRadius: BorderRadius.circular(10)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  const Text('ManaSail', style: TextStyle(color: Palette.ink, fontSize: 18, fontWeight: FontWeight.w700)),
                  Text('Amarrage à la pendille · ${cfg.scenarioName}${cfg.loaded ? ' · chargé' : ''}',
                      style: const TextStyle(color: Palette.quiet, fontSize: 12), maxLines: 1, overflow: TextOverflow.ellipsis),
                ]),
              ),
              ),
              const Spacer(),
              _Seg(left: 'Carte', right: 'Bateau', rightOn: !mapView, onChanged: (r) => setState(() => mapView = !r)),
              const SizedBox(width: 8),
              _TopButton(paused ? 'Reprendre' : 'Pause', () => setState(() => paused = !paused)),
            ]),
          ),
        ),
        if (toast != null && toast!.isNotEmpty)
          Positioned(
            top: 76,
            left: 0,
            right: 0,
            child: Center(
              child: Container(
                constraints: const BoxConstraints(maxWidth: 560),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(
                  color: toastKind == NoticeKind.bad ? const Color(0xF0A52A1F) : toastKind == NoticeKind.good ? const Color(0xF01F7A46) : const Color(0xF0132028),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(toast!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
              ),
            ),
          ),
        Positioned(
          left: 10,
          bottom: 10,
          child: SafeArea(
            child: Container(
              constraints: const BoxConstraints(maxWidth: 460),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(color: const Color(0xE6132028), borderRadius: BorderRadius.circular(12)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                const Text('Mission', style: TextStyle(color: Palette.label, fontSize: 12, fontWeight: FontWeight.w600)),
                Text(game.task, style: const TextStyle(color: Color(0xFFE9F3F5), fontSize: 15)),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}

class _Seg extends StatelessWidget {
  final String left, right;
  final bool rightOn;
  final ValueChanged<bool> onChanged;
  const _Seg({required this.left, required this.right, required this.rightOn, required this.onChanged});
  @override
  Widget build(BuildContext context) {
    Widget b(String t, bool on, bool isRight) => GestureDetector(
          onTap: () => onChanged(isRight),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(color: on ? const Color(0xFFE9F3F5) : Colors.transparent, borderRadius: BorderRadius.circular(9)),
            child: Text(t, style: TextStyle(color: on ? Palette.ink : const Color(0xFFCFE0E6), fontWeight: FontWeight.w600)),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: const Color(0xE6132028), borderRadius: BorderRadius.circular(12)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [b(left, !rightOn, false), b(right, rightOn, true)]),
    );
  }
}

class _TopButton extends StatelessWidget {
  final String text;
  final VoidCallback onTap;
  const _TopButton(this.text, this.onTap);
  @override
  Widget build(BuildContext context) => Material(
        color: const Color(0xE6132028),
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12), child: Text(text, style: const TextStyle(color: Color(0xFFE9F3F5), fontWeight: FontWeight.w600))),
        ),
      );
}

// ---------- Briefing ----------
class _Briefing extends StatelessWidget {
  final GameConfig cfg;
  final VoidCallback onGo, onChanged;
  const _Briefing({required this.cfg, required this.onGo, required this.onChanged});

  static const prepLabels = [
    'Pare-battages en place des deux bords, à hauteur des voisins',
    'Amarres arrière préparées, lovées, tournées à bord',
    'Équipier à l\u2019avant avec la gaffe, prêt pour la pendille',
    'Arrivée annoncée à la capitainerie (VHF canal du port), place attribuée',
  ];
  static const steps = [
    'Préparer le bateau avant l\u2019entrée : pare-battages, amarres, gaffe.',
    'S\u2019annoncer à la capitainerie et attendre l\u2019attribution de la place.',
    'Repérer la place, les pendilles et le vent. Se présenter en marche arrière, à 0,5 nœud maximum.',
    'Diriger avec les moteurs plutôt qu\u2019avec la barre : un moteur en avant, l\u2019autre en arrière pour pivoter.',
    'À 1 ou 2 mètres du quai, tenir la position : l\u2019équipier passe les amarres arrière.',
    'Garder une marche avant lente sur les amarres pendant que l\u2019équipier remonte la pendille et l\u2019étarque à l\u2019avant.',
    'Point mort, couper les moteurs, régler les amarres, sortir la passerelle.',
  ];

  @override
  Widget build(BuildContext context) {
    void set(VoidCallback f) {
      f();
      onChanged();
    }

    final conditions = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const _H4('Conditions'),
      for (final s in scenarios)
        Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: _Choice(title: s.name, note: s.note, on: cfg.scenarioId == s.id, onTap: () => set(() => cfg.apply(s))),
        ),
      _SliderRow('Vent', cfg.windKn, 0, 25, 25, '${cfg.windKn.round()} nd', (v) => set(() => cfg..windKn = v..scenarioId = 'libre')),
      _SliderRow('Vient du', cfg.windFrom, 0, 350, 35, '${cardinal(cfg.windFrom)} · ${cfg.windFrom.round()}°', (v) => set(() => cfg..windFrom = v..scenarioId = 'libre')),
      _SliderRow('Courant', cfg.currentKn, 0, 2, 20, '${fmt(cfg.currentKn)} nd', (v) => set(() => cfg..currentKn = v..scenarioId = 'libre')),
      _SliderRow('Porte vers', cfg.currentToward, 0, 350, 35, '${cardinal(cfg.currentToward)} · ${cfg.currentToward.round()}°', (v) => set(() => cfg..currentToward = v..scenarioId = 'libre')),
      Wrap(spacing: 8, runSpacing: 8, children: [
        _Chip('Rafales', cfg.gusts, () => set(() => cfg.gusts = !cfg.gusts)),
        _Chip('Bateau chargé', cfg.loaded, () => set(() => cfg.loaded = !cfg.loaded)),
        _Chip('Aides visuelles', cfg.help, () => set(() => cfg.help = !cfg.help)),
      ]),
    ]);
    final prep = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const _H4('Préparation avant d\u2019entrer au port'),
      for (var i = 0; i < 4; i++)
        CheckboxListTile(
          value: cfg.prep[i],
          onChanged: (v) => set(() => cfg.prep[i] = v ?? false),
          title: Text(prepLabels[i], style: const TextStyle(fontSize: 15)),
          controlAffinity: ListTileControlAffinity.leading,
          contentPadding: EdgeInsets.zero,
          dense: true,
          activeColor: Palette.teal,
        ),
      Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Material(
          color: const Color(0xFFE9F1F3),
          borderRadius: BorderRadius.circular(12),
          clipBehavior: Clip.antiAlias,
          child: ExpansionTile(
            title: const Text('Rappel de la manœuvre en 7 étapes', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var i = 0; i < steps.length; i++) Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Text('${i + 1}. ${steps[i]}')),
              const SizedBox(height: 8),
              const Text('Bienséance : pare-battages côté voisins, demander un coup de main sur le quai, ne jamais prendre ni couper la pendille d\u2019une autre place, pas d\u2019hélice au-dessus des pendilles voisines.',
                  style: TextStyle(fontSize: 13, color: Palette.quiet)),
            ],
          ),
          ),
        ),
      ),
    ]);
    return _Card(
      child: LayoutBuilder(builder: (context, c) {
        final wide = c.maxWidth > 700;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          const Text('Amarrage cul à quai, à la pendille', style: TextStyle(fontSize: 32, fontWeight: FontWeight.w700, height: 1.05)),
          const SizedBox(height: 6),
          const Text('Rentrez votre catamaran de 42 pieds en marche arrière dans la place libre, tenez-le pendant que l\u2019équipage passe les amarres arrière, puis reprenez la pendille à l\u2019avant.',
              style: TextStyle(color: Palette.quiet, fontSize: 16)),
          const SizedBox(height: 16),
          wide
              ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: conditions), const SizedBox(width: 18), Expanded(child: prep)])
              : Column(children: [conditions, const SizedBox(height: 16), prep]),
          const SizedBox(height: 18),
          Row(children: [
            const Expanded(child: Text('Manettes : faites glisser la poignée, ou touchez au-dessus ou en dessous pour avancer d\u2019un cran.', style: TextStyle(fontSize: 13, color: Palette.quiet))),
            const SizedBox(width: 12),
            _Primary('Larguer les amarres', onGo),
          ]),
        ]);
      }),
    );
  }
}

// ---------- Débriefing ----------
class _Debrief extends StatelessWidget {
  final MooringGame game;
  final int prevBest;
  final VoidCallback onRetry, onConditions;
  const _Debrief({required this.game, required this.prevBest, required this.onRetry, required this.onConditions});
  @override
  Widget build(BuildContext context) {
    final st = game.stars, t = game.elapsed;
    final title = st >= 2 ? 'Bien amarré, Capt\u2019n' : st > 0 ? 'Amarré, mais pas sans frayeurs' : 'Amarré… les voisins s\u2019en souviendront';
    final bestTxt = game.score > prevBest
        ? (prevBest > 0 ? 'Nouveau record sur ce scénario (ancien : $prevBest).' : 'Premier score enregistré sur ce scénario.')
        : 'Record sur ce scénario : $prevBest.';
    final left = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(title, style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w700, height: 1.05)),
      Text('★' * st + '☆' * (3 - st), style: const TextStyle(fontSize: 40, color: Color(0xFFD99A12), letterSpacing: 4)),
      Text('${game.score}', style: const TextStyle(fontSize: 64, fontWeight: FontWeight.w700, height: 1)),
      Text('points · ${t ~/ 60} min ${(t % 60).round().toString().padLeft(2, '0')} s · ${game.cfg.scenarioName.toLowerCase()}', style: const TextStyle(color: Palette.quiet)),
      const SizedBox(height: 8),
      Text(bestTxt, style: const TextStyle(fontSize: 13, color: Palette.quiet)),
    ]);
    final right = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const _H4('Ce qui s\u2019est passé'),
      for (final e in game.events)
        Container(
          padding: const EdgeInsets.symmetric(vertical: 7),
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(0xFFDDE7EA)))),
          child: Row(children: [
            Expanded(child: Text(e.text, style: const TextStyle(fontSize: 15))),
            Text(e.points != 0 ? '${e.points}' : '✓', style: TextStyle(fontWeight: FontWeight.w700, color: e.points < 0 ? const Color(0xFFB02B1F) : const Color(0xFF1F7A46))),
          ]),
        ),
      const SizedBox(height: 12),
      const _H4('Pour la prochaine fois'),
      for (final s in game.tips) Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Text('• $s')),
    ]);
    return _Card(
      child: LayoutBuilder(builder: (context, c) {
        final wide = c.maxWidth > 700;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          wide
              ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: left), const SizedBox(width: 18), Expanded(child: right)])
              : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [left, const SizedBox(height: 16), right]),
          const SizedBox(height: 18),
          Wrap(alignment: WrapAlignment.end, spacing: 10, runSpacing: 10, children: [
            _Secondary('Changer les conditions', onConditions),
            _Primary('Recommencer', onRetry),
          ]),
        ]);
      }),
    );
  }
}

// ---------- Petits composants ----------
class _Card extends StatelessWidget {
  final Widget child;
  const _Card({required this.child});
  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 880),
        child: Material(
          color: const Color(0xFFF6F9FA),
          borderRadius: BorderRadius.circular(18),
          elevation: 12,
          child: SingleChildScrollView(padding: const EdgeInsets.all(26), child: DefaultTextStyle.merge(style: const TextStyle(color: Palette.ink), child: child)),
        ),
      );
}

class _H4 extends StatelessWidget {
  final String t;
  const _H4(this.t);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(t, style: const TextStyle(color: Color(0xFF0A6F70), fontWeight: FontWeight.w600, fontSize: 14)),
      );
}

class _Choice extends StatelessWidget {
  final String title, note;
  final bool on;
  final VoidCallback onTap;
  const _Choice({required this.title, required this.note, required this.on, required this.onTap});
  @override
  Widget build(BuildContext context) => Material(
        color: on ? Palette.ink : const Color(0xFFE3EDF0),
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: TextStyle(color: on ? Colors.white : Palette.ink, fontSize: 16)),
              Text(note, style: TextStyle(color: (on ? Colors.white : Palette.ink).withValues(alpha: 0.75), fontSize: 13)),
            ]),
          ),
        ),
      );
}

class _SliderRow extends StatelessWidget {
  final String label, out;
  final double value, min, max;
  final int divisions;
  final ValueChanged<double> onChanged;
  const _SliderRow(this.label, this.value, this.min, this.max, this.divisions, this.out, this.onChanged);
  @override
  Widget build(BuildContext context) => Row(children: [
        SizedBox(width: 90, child: Text(label, style: const TextStyle(fontSize: 15))),
        Expanded(child: Slider(value: value.clamp(min, max), min: min, max: max, divisions: divisions, activeColor: Palette.teal, onChanged: onChanged)),
        SizedBox(width: 84, child: Text(out, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w600))),
      ]);
}

class _Chip extends StatelessWidget {
  final String t;
  final bool on;
  final VoidCallback onTap;
  const _Chip(this.t, this.on, this.onTap);
  @override
  Widget build(BuildContext context) => Material(
        color: on ? Palette.teal : const Color(0xFFE3EDF0),
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11), child: Text(t, style: TextStyle(color: on ? Colors.white : Palette.ink, fontSize: 15))),
        ),
      );
}

class _Primary extends StatelessWidget {
  final String t;
  final VoidCallback onTap;
  const _Primary(this.t, this.onTap);
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(backgroundColor: Palette.pink, minimumSize: const Size(0, 48), padding: const EdgeInsets.symmetric(horizontal: 24)),
        onPressed: onTap,
        child: Text(t, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
      );
}

class _Secondary extends StatelessWidget {
  final String t;
  final VoidCallback onTap;
  const _Secondary(this.t, this.onTap);
  @override
  Widget build(BuildContext context) => FilledButton(
        style: FilledButton.styleFrom(backgroundColor: const Color(0xFFE3EDF0), foregroundColor: Palette.ink, minimumSize: const Size(0, 48)),
        onPressed: onTap,
        child: Text(t, style: const TextStyle(fontWeight: FontWeight.w600)),
      );
}
