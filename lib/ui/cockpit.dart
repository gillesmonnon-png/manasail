// Panneau cockpit : instruments, manettes monolevier, barre à roue, équipage.
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../game/mooring_game.dart';
import '../sim/sim.dart';
import 'harbour_painter.dart';

class CockpitPanel extends StatefulWidget {
  final MooringGame game;
  final bool compact;
  const CockpitPanel({super.key, required this.game, this.compact = false});
  @override
  State<CockpitPanel> createState() => _CockpitPanelState();
}

class _CockpitPanelState extends State<CockpitPanel> {
  bool coupled = false;
  MooringGame get g => widget.game;

  @override
  Widget build(BuildContext context) {
    final gv = g.boat.groundVelocity(g.env);
    final f = g.boat.forces(g.ctrl, g.env, g.t).apparent;
    final awa = (math.atan2(f.vay, -f.vax) / deg).round();
    final d = g.dock;
    final near = d.gap < 30 && d.lateral.abs() < 15;
    final dials = [
      _Dial('Vitesse sol', fmt(gv.len / kn), 'nd'),
      _Dial('Cap compas', g.boat.headingDeg.round().toString().padLeft(3, '0'), '°'),
      _Dial('Vent apparent', fmt(f.va / kn, 0), 'nd · ${awa.abs()}° ${awa == 0 ? '' : awa < 0 ? 'Td' : 'Bd'}'),
      _Dial('Poupe → quai', near ? fmt(math.max(0, d.gap)) : '–', 'm', alert: near && d.gap < 0.6),
    ];
    final throttles = _Block(
      title: 'Manettes moteur',
      trailing: 'bâbord · tribord',
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: _engine(0)),
        const SizedBox(width: 8),
        GestureDetector(
          onTap: () => setState(() {
            coupled = !coupled;
            if (coupled) g.setLever(0, g.lever[0], coupled: true);
          }),
          child: Container(
            width: 40,
            height: widget.compact ? 150 : 190,
            decoration: BoxDecoration(color: coupled ? Palette.teal : const Color(0xFF24384A), borderRadius: BorderRadius.circular(10)),
            alignment: Alignment.center,
            child: const RotatedBox(quarterTurns: 3, child: Text('Coupler', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600))),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(child: _engine(1)),
      ]),
    );
    final wheel = _Block(
      title: 'Barre à roue',
      child: Row(children: [
        WheelControl(value: g.ctrl.rudder, size: widget.compact ? 100 : 120, onChanged: (v) => setState(() => g.ctrl.rudder = v)),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Safrans', style: TextStyle(color: Palette.label, fontSize: 13)),
            Text('${(g.ctrl.rudder * 35).abs().round()}° ${g.ctrl.rudder > 0.01 ? 'Td' : g.ctrl.rudder < -0.01 ? 'Bd' : ''}',
                style: const TextStyle(color: Palette.white, fontSize: 26, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            _SmallButton('Barre au centre', () => setState(() => g.ctrl.rudder = 0)),
          ]),
        ),
      ]),
    );
    final crew = _Block(
      title: 'Équipage',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _CrewButton('Passer les amarres arrière', g.phase != Phase.approach ? '✓' : g.crew == CrewTask.lines ? '${g.crewLeft.ceil()} s' : '—',
            ready: g.canPassLines, done: g.phase != Phase.approach, onTap: g.passSternLines),
        const SizedBox(height: 8),
        _CrewButton('Reprendre la pendille à l\u2019avant', g.phase.index >= Phase.pendille.index ? '✓' : g.crew == CrewTask.pendille ? '${g.crewLeft.ceil()} s' : '—',
            ready: g.canTakePendille, done: g.phase.index >= Phase.pendille.index, onTap: g.takePendille),
        const SizedBox(height: 8),
        _CrewButton('Point mort et couper les moteurs', '⏻', ready: g.canStop, done: g.stopped, onTap: g.stopEngines),
        const SizedBox(height: 8),
        Row(children: [
          const Expanded(child: Text('Score en cours', style: TextStyle(color: Palette.label, fontSize: 13, fontWeight: FontWeight.w600))),
          Text('${g.score}', style: const TextStyle(color: Palette.white, fontSize: 18, fontWeight: FontWeight.w600)),
        ]),
      ]),
    );

    if (widget.compact) {
      // Portrait : instruments sur une ligne, manettes et barre côte à côte
      return Container(
        color: Palette.panel,
        padding: const EdgeInsets.all(10),
        child: SingleChildScrollView(
          child: Column(children: [
            Row(children: [for (final x in dials) Expanded(child: Padding(padding: const EdgeInsets.all(3), child: x))]),
            const SizedBox(height: 8),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: throttles), const SizedBox(width: 8), Expanded(child: Column(children: [wheel, const SizedBox(height: 8), crew]))]),
          ]),
        ),
      );
    }
    return Container(
      color: Palette.panel,
      padding: const EdgeInsets.all(12),
      child: SingleChildScrollView(
        child: Column(children: [
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio: 2.1,
            children: dials,
          ),
          const SizedBox(height: 10),
          throttles,
          const SizedBox(height: 10),
          wheel,
          const SizedBox(height: 10),
          crew,
        ]),
      ),
    );
  }

  Widget _engine(int i) {
    final l = g.lever[i], a = l.abs();
    final label = g.boat.fouled[i]
        ? 'calé'
        : g.stopped
            ? 'coupé'
            : a < Lever.neutral
                ? 'N · 800 tr'
                : g.gear[i] == 0
                    ? 'inverseur…'
                    : '${l > 0 ? 'AV' : 'AR'} ${Lever.rpm(a)} tr';
    return Column(children: [
      ThrottleLever(
        value: l,
        height: widget.compact ? 150 : 190,
        dead: g.boat.fouled[i],
        onChanged: (v) {
          final before = g.lever[i];
          setState(() => g.setLever(i, v, coupled: coupled));
          if (g.lever[i] != before && (g.lever[i].abs() == Lever.cran || g.lever[i] == 0)) HapticFeedback.selectionClick();
        },
        onStep: (dir) {
          setState(() => g.stepLever(i, dir, coupled: coupled));
          HapticFeedback.selectionClick();
        },
      ),
      const SizedBox(height: 6),
      Text(i == 0 ? 'Bâbord' : 'Tribord', style: const TextStyle(color: Palette.label, fontSize: 12, fontWeight: FontWeight.w600)),
      Text(label, style: const TextStyle(color: Palette.white, fontSize: 17, fontWeight: FontWeight.w600)),
    ]);
  }
}

/// Manette monolevier. Glisser = déplacement relatif depuis la position actuelle (pas de saut au toucher).
/// Toucher sans glisser au-dessus ou en dessous de la poignée = un cran.
class ThrottleLever extends StatefulWidget {
  final double value, height;
  final bool dead;
  final ValueChanged<double> onChanged;
  final ValueChanged<int> onStep;
  const ThrottleLever({super.key, required this.value, required this.height, required this.onChanged, required this.onStep, this.dead = false});
  @override
  State<ThrottleLever> createState() => _ThrottleLeverState();
}

class _ThrottleLeverState extends State<ThrottleLever> {
  static const knobH = 44.0;
  double? _startValue;
  double _dy = 0;
  bool _moved = false;

  double get _travel => widget.height - knobH;
  double _knobTop(double v) => (1 - (v + 1) / 2) * _travel;

  @override
  Widget build(BuildContext context) {
    final v = widget.value, a = v.abs();
    final txt = a < Lever.neutral ? 'N' : a < Lever.cranEnd ? (v > 0 ? 'AV lent' : 'AR lent') : '${v > 0 ? 'AV' : 'AR'} ${Lever.gasPercent(a)}%';
    final colors = widget.dead
        ? [const Color(0xFF555566), const Color(0xFF555566)]
        : a < Lever.neutral
            ? [const Color(0xFFE9F3F5), const Color(0xFFB9CDD4)]
            : v > 0
                ? [const Color(0xFFC9F2D8), const Color(0xFF7FCF9D)]
                : [const Color(0xFFFFD3CC), const Color(0xFFEE8E80)];
    double band(double val) => _knobTop(val) + knobH / 2;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onVerticalDragStart: (_) {
        _startValue = widget.value;
        _dy = 0;
        _moved = false;
      },
      onVerticalDragUpdate: (e) {
        _dy += e.delta.dy;
        if (!_moved && _dy.abs() < 8) return;
        _moved = true;
        widget.onChanged((_startValue ?? widget.value) - _dy / _travel);
      },
      onVerticalDragEnd: (_) => _startValue = null,
      onTapUp: (e) {
        final top = _knobTop(widget.value);
        if (e.localPosition.dy < top) {
          widget.onStep(1);
        } else if (e.localPosition.dy > top + knobH) {
          widget.onStep(-1);
        }
      },
      child: Container(
        height: widget.height,
        decoration: BoxDecoration(color: Palette.dial, border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(14)),
        child: Stack(children: [
          // crans « lent » avant et arrière, et le point mort
          for (final c in [Lever.cranEnd, -Lever.neutral])
            Positioned(
              left: 4,
              right: 4,
              top: band(c),
              height: band(c - (Lever.cranEnd - Lever.neutral)) - band(c),
              child: Container(
                decoration: const BoxDecoration(color: Color(0xFF24384A), border: Border.symmetric(horizontal: BorderSide(color: Color(0xFF4D6876)))),
                alignment: Alignment.centerRight,
                padding: const EdgeInsets.only(right: 6),
                child: const Text('lent', style: TextStyle(color: Color(0xFF6F8F9B), fontSize: 10.5, fontWeight: FontWeight.w600)),
              ),
            ),
          const Positioned(top: 6, left: 0, right: 0, child: Text('AVANT', textAlign: TextAlign.center, style: TextStyle(color: Color(0xFF6F8F9B), fontSize: 12, fontWeight: FontWeight.w600))),
          const Positioned(bottom: 6, left: 0, right: 0, child: Text('ARRIÈRE', textAlign: TextAlign.center, style: TextStyle(color: Color(0xFF6F8F9B), fontSize: 12, fontWeight: FontWeight.w600))),
          Positioned(
            left: 8,
            right: 8,
            top: _knobTop(v),
            height: knobH,
            child: Container(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: colors),
                borderRadius: BorderRadius.circular(10),
                boxShadow: const [BoxShadow(color: Color(0xFF6F8F9B), offset: Offset(0, 2)), BoxShadow(color: Color(0x88000000), blurRadius: 14, offset: Offset(0, 6))],
              ),
              alignment: Alignment.center,
              child: Text(txt, style: const TextStyle(color: Palette.ink, fontWeight: FontWeight.w700, fontSize: 15)),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Barre à roue : on la tourne du doigt, 1,5 tour de butée à butée.
class WheelControl extends StatefulWidget {
  final double value, size;
  final ValueChanged<double> onChanged;
  const WheelControl({super.key, required this.value, required this.onChanged, this.size = 120});
  @override
  State<WheelControl> createState() => _WheelControlState();
}

class _WheelControlState extends State<WheelControl> {
  double? _lastAngle;
  double _start = 0, _acc = 0;

  double _angle(Offset p) => math.atan2(p.dy - widget.size / 2, p.dx - widget.size / 2);

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onPanStart: (e) {
        _lastAngle = _angle(e.localPosition);
        _start = widget.value;
        _acc = 0;
      },
      onPanUpdate: (e) {
        final a = _angle(e.localPosition);
        var d = a - (_lastAngle ?? a);
        if (d > math.pi) d -= 2 * math.pi;
        if (d < -math.pi) d += 2 * math.pi;
        _acc += d;
        _lastAngle = a;
        widget.onChanged((_start + _acc / (3 * math.pi)).clamp(-1.0, 1.0));
      },
      onDoubleTap: () => widget.onChanged(0),
      child: SizedBox(
        width: widget.size,
        height: widget.size,
        child: Transform.rotate(angle: widget.value * 3 * math.pi, child: CustomPaint(painter: _WheelPainter())),
      ),
    );
  }
}

class _WheelPainter extends CustomPainter {
  @override
  void paint(Canvas c, Size s) {
    final ctr = s.center(Offset.zero), r = s.width * 0.42;
    final p = Paint()
      ..color = const Color(0xFFCFE0E6)
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    c.drawCircle(ctr, r, p..strokeWidth = 7);
    c.drawCircle(ctr, r * 0.18, p..strokeWidth = 5);
    p.strokeWidth = 4;
    for (var i = 0; i < 8; i++) {
      final a = i * math.pi / 4;
      c.drawLine(ctr + Offset(math.cos(a), math.sin(a)) * r * 0.18, ctr + Offset(math.cos(a), math.sin(a)) * r, p);
    }
    c.drawCircle(ctr + Offset(0, -r), 5, Paint()..color = Palette.pink);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}

class _Dial extends StatelessWidget {
  final String label, value, unit;
  final bool alert;
  const _Dial(this.label, this.value, this.unit, {this.alert = false});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(color: Palette.dial, border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(12)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
          Text(label, style: const TextStyle(color: Palette.label, fontSize: 11.5, fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text.rich(TextSpan(children: [
              TextSpan(text: value, style: TextStyle(color: alert ? const Color(0xFFFFB2A6) : Palette.white, fontSize: 28, fontWeight: FontWeight.w600, fontFeatures: const [FontFeature.tabularFigures()])),
              TextSpan(text: ' $unit', style: const TextStyle(color: Palette.label, fontSize: 13)),
            ])),
          ),
        ]),
      );
}

class _Block extends StatelessWidget {
  final String title;
  final String? trailing;
  final Widget child;
  const _Block({required this.title, required this.child, this.trailing});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: Palette.panel2, borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(title, style: const TextStyle(color: Palette.label, fontSize: 13, fontWeight: FontWeight.w600))),
            if (trailing != null) Text(trailing!, style: const TextStyle(color: Palette.label, fontSize: 12)),
          ]),
          const SizedBox(height: 8),
          child,
        ]),
      );
}

class _SmallButton extends StatelessWidget {
  final String text;
  final VoidCallback onTap;
  const _SmallButton(this.text, this.onTap);
  @override
  Widget build(BuildContext context) => Material(
        color: const Color(0xFF24384A),
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), child: Text(text, style: const TextStyle(color: Colors.white))),
        ),
      );
}

class _CrewButton extends StatelessWidget {
  final String text, status;
  final bool ready, done;
  final VoidCallback onTap;
  const _CrewButton(this.text, this.status, {required this.ready, required this.done, required this.onTap});
  @override
  Widget build(BuildContext context) {
    final bg = ready ? Palette.pink : done ? const Color(0xFF1F5A3A) : const Color(0xFF24384A);
    final fg = done && !ready ? const Color(0xFFC9F2D8) : Colors.white;
    return Opacity(
      opacity: ready || done ? 1 : 0.45,
      child: Material(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: ready ? onTap : null,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 44),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Row(children: [
                Expanded(child: Text(text, style: TextStyle(color: fg, fontWeight: FontWeight.w600))),
                Text(status, style: TextStyle(color: fg)),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
