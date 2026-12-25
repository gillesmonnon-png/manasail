// Dessin du port vu du dessus, façon carte marine.
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../game/mooring_game.dart';
import '../sim/sim.dart';

class Palette {
  static const sea = Color(0xFFCFE5EE), sea2 = Color(0xFFBCD9E6), land = Color(0xFFEFE2BD), quay = Color(0xFFB9AD8E);
  static const ink = Color(0xFF10232C), quiet = Color(0xFF4C6470), pink = Color(0xFFC2187A), teal = Color(0xFF0A8F8F);
  static const panel = Color(0xFF132028), panel2 = Color(0xFF1B2B35), dial = Color(0xFF0A1419), line = Color(0xFF2B3D47);
  static const label = Color(0xFF8FB3BF), white = Color(0xFFF4FBFD), fwd = Color(0xFF2F9E5B), rev = Color(0xFFD1392B), rope = Color(0xFFE0801B);
}

class Camera {
  double x = 0, y = -27, s = 10;
  bool init = false;
}

class HarbourPainter extends CustomPainter {
  final MooringGame g;
  final Camera cam;
  final bool mapView;
  HarbourPainter(this.g, this.cam, this.mapView, Listenable repaint) : super(repaint: repaint);

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    final boat = g.boat;
    final tx = mapView ? 0.0 : boat.x, ty = mapView ? -27.0 : boat.y;
    final ts = mapView ? math.min(w / 96, h / 82) : math.max(10.0, math.min(w, h) / 34);
    if (!cam.init) {
      cam
        ..x = tx
        ..y = ty
        ..s = ts
        ..init = true;
    }
    cam.x += (tx - cam.x) * 0.12;
    cam.y += (ty - cam.y) * 0.12;
    cam.s += (ts - cam.s) * 0.12;
    final s = cam.s;
    double sx(double x) => w / 2 + (x - cam.x) * s;
    double sy(double y) => h / 2 - (y - cam.y) * s;
    Offset o(double x, double y) => Offset(sx(x), sy(y));

    canvas.drawRect(Offset.zero & size, Paint()..color = Palette.sea);

    // Quadrillage 10 m
    final grid = Paint()
      ..color = Palette.sea2
      ..strokeWidth = 1;
    final x0 = ((cam.x - w / 2 / s) / 10).floor() * 10.0, y0 = ((cam.y - h / 2 / s) / 10).floor() * 10.0;
    for (var x = x0; x < cam.x + w / 2 / s; x += 10) {
      canvas.drawLine(Offset(sx(x), 0), Offset(sx(x), h), grid);
    }
    for (var y = y0; y < cam.y + h / 2 / s; y += 10) {
      canvas.drawLine(Offset(0, sy(y)), Offset(w, sy(y)), grid);
    }

    // Terre, quai, ponton d'en face
    canvas.drawRect(Rect.fromLTRB(0, 0, w, math.max(0, sy(0))), Paint()..color = Palette.land);
    canvas.drawRect(Rect.fromLTWH(0, sy(0) - 1.6 * s, w, 1.6 * s), Paint()..color = Palette.quay);
    for (var k = -4; k <= 4; k++) {
      for (final dx in [-3.6, 3.6]) {
        canvas.drawCircle(o(slotX(k) + dx, -0.3), math.max(2.5, 0.3 * s), Paint()..color = const Color(0xFF4A4A44));
      }
    }
    canvas.drawRect(Rect.fromLTWH(0, sy(-60), w, 2.2 * s), Paint()..color = Palette.quay);
    canvas.drawRect(Rect.fromLTRB(0, sy(-62.2), w, math.max(sy(-62.2), h)), Paint()..color = Palette.land);
    if (sy(0) > 30) _text(canvas, 'QUAI', o(22, 2.6), 12, Palette.quiet, bold: true);

    // Pendilles
    final pendTaken = boat.lines.any((l) => l.name == 'pendille');
    for (final p in g.marina.pendilles) {
      final mine = p.slot == 0;
      final c = mine ? Palette.pink : Palette.pink.withValues(alpha: 0.45);
      if (!(mine && pendTaken)) _dashed(canvas, o(p.ax, p.ay), o(p.bx, p.by), c, mine ? 2 : 1.4, 0.8 * s, 0.6 * s);
      canvas.drawCircle(o(p.bx, p.by), math.max(3, 0.4 * s), Paint()..color = mine ? Palette.pink : Palette.pink.withValues(alpha: 0.5));
    }

    // Place cible
    if (g.cfg.help && g.phase == Phase.approach) {
      final r = Rect.fromLTWH(sx(-cata42.beam / 2 - 0.4), sy(-0.4), (cata42.beam + 0.8) * s, (cata42.length + 0.6) * s);
      _dashedRect(canvas, r, Palette.pink);
      _text(canvas, 'VOTRE PLACE', o(cata42.beam / 4, -cata42.length / 2), math.max(12, 1.3 * s), Palette.pink, bold: true, center: true);
    }

    for (final m in g.marina.neighbours) {
      _other(canvas, m, sx, sy, s);
    }
    for (final m in g.marina.opposite) {
      _other(canvas, m, sx, sy, s);
    }

    // Sillage
    for (var i = 0; i < g.trail.length; i++) {
      final p = g.trail[i], k = i / g.trail.length;
      canvas.drawCircle(o(p.x, p.y), math.max(1, 0.12 * s * k), Paint()..color = Colors.white.withValues(alpha: 0.6 * k));
    }

    // Amarres
    for (final ln in boat.lines) {
      final p = boat.toWorld(ln.bx, ln.by);
      canvas.drawLine(o(p.x, p.y), o(ln.ax, ln.ay), Paint()
        ..color = Palette.rope
        ..strokeWidth = math.max(2, 0.12 * s));
    }

    _cata(canvas, o(boat.x, boat.y), s);
    _hud(canvas);
  }

  void _other(Canvas c, MooredBoat m, double Function(double) sx, double Function(double) sy, double s) {
    final r = m.rect;
    c.save();
    c.translate(sx(r.x + r.w / 2), sy(r.y + r.h / 2));
    if (m.bowNorth) c.rotate(math.pi);
    final w = r.w * s, h = r.h * s;
    final fill = Paint()..color = const Color(0xFFF4F6F6);
    final stroke = Paint()
      ..color = const Color(0xFF7D8D94)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    if (m.cata) {
      final hw = 1.5 * s;
      for (final x in [-w / 2, w / 2 - hw]) {
        final p = _hullPath(x, -h / 2, hw, h);
        c.drawPath(p, fill);
        c.drawPath(p, stroke);
      }
      final deck = Rect.fromLTWH(-w / 2 + hw, -h / 2 + h * 0.15, w - 2 * hw, h * 0.55);
      c.drawRect(deck, Paint()..color = const Color(0xFFE6EAEB));
      c.drawRect(deck, stroke);
    } else {
      final p = Path()
        ..moveTo(-w / 2, -h / 2)
        ..lineTo(w / 2, -h / 2)
        ..quadraticBezierTo(w / 2, h * 0.25, 0, h / 2)
        ..quadraticBezierTo(-w / 2, h * 0.25, -w / 2, -h / 2)
        ..close();
      c.drawPath(p, fill);
      c.drawPath(p, stroke);
      c.drawRect(Rect.fromLTWH(-w * 0.28, -h * 0.4, w * 0.56, h * 0.3), Paint()..color = const Color(0xFFDDE3E5));
    }
    c.restore();
  }

  /// Coque vue du dessus, étrave vers le bas (y+).
  Path _hullPath(double x, double y, double w, double h) => Path()
    ..moveTo(x, y)
    ..lineTo(x + w, y)
    ..lineTo(x + w, y + h * 0.7)
    ..quadraticBezierTo(x + w, y + h, x + w / 2, y + h)
    ..quadraticBezierTo(x, y + h, x, y + h * 0.7)
    ..close();

  void _cata(Canvas c, Offset at, double s) {
    final sp = cata42, b = g.boat;
    final l = sp.length * s, bw = sp.beam * s, hw = sp.hullW * s;
    c.save();
    c.translate(at.dx, at.dy);
    c.rotate(b.psi);
    final fill = Paint()..color = Colors.white;
    final stroke = Paint()
      ..color = const Color(0xFF0A6F70)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2;
    for (final x in [-bw / 2, bw / 2 - hw]) {
      final p = Path()
        ..moveTo(x, l / 2)
        ..lineTo(x + hw, l / 2)
        ..lineTo(x + hw, -l * 0.25)
        ..quadraticBezierTo(x + hw, -l / 2, x + hw / 2, -l / 2)
        ..quadraticBezierTo(x, -l / 2, x, -l * 0.25)
        ..close();
      c.drawPath(p, fill);
      c.drawPath(p, stroke);
    }
    final deck = Rect.fromLTWH(-bw / 2 + hw, -l * 0.18, bw - 2 * hw, l * 0.62);
    c.drawRect(deck, Paint()..color = const Color(0xFFEEF6F6));
    c.drawRect(deck, stroke);
    c.drawRect(Rect.fromLTWH(-bw / 2 + hw + 3, l * 0.18, bw - 2 * hw - 6, l * 0.24), Paint()..color = const Color(0xFFD4E8EA));
    final net = Paint()
      ..color = const Color(0x730A6F70)
      ..strokeWidth = 1;
    for (var i = 1; i < 6; i++) {
      final yy = -l * 0.18 - i * (l * 0.27 / 6);
      c.drawLine(Offset(-bw / 2 + hw, yy), Offset(bw / 2 - hw, yy), net);
    }
    final rig = Paint()
      ..color = const Color(0xFF0A3D3D)
      ..strokeWidth = math.max(2, 0.15 * s);
    c.drawCircle(Offset(0, -l * 0.13), math.max(2.5, 0.22 * s), Paint()..color = const Color(0xFF0A3D3D));
    c.drawLine(Offset(0, -l * 0.13), Offset(0, l * 0.2), rig);

    // Safrans
    final rd = g.ctrl.rudder * sp.rudderMax;
    for (final ex in [-sp.enginesY, sp.enginesY]) {
      c.save();
      c.translate(ex * s, -sp.rudderX * s);
      c.rotate(-rd);
      c.drawLine(Offset.zero, Offset(0, 0.9 * s), Paint()
        ..color = Palette.ink
        ..strokeWidth = math.max(2, 0.12 * s));
      c.restore();
    }
    // Poussées
    for (var i = 0; i < 2; i++) {
      final ex = (i == 0 ? -sp.enginesY : sp.enginesY) * s, ey = -sp.enginesX * s;
      if (b.fouled[i]) {
        _text(c, '✕', Offset(ex, ey - 0.5 * s), math.max(12, s), Palette.rev, bold: true, center: true);
        continue;
      }
      final len = b.thrust[i] / sp.tMax * 4.5 * s;
      if (len.abs() < 2) continue;
      _arrow(c, Offset(ex, ey), Offset(ex, ey - len), b.thrust[i] > 0 ? Palette.fwd : Palette.rev, math.max(3, 0.22 * s));
    }
    c.restore();
  }

  void _hud(Canvas c) {
    const x = 52.0, y = 128.0, r = 34.0;
    c.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(x - 44, y - 48, 230, 96), const Radius.circular(12)), Paint()..color = const Color(0xD9132028));
    c.drawCircle(const Offset(x, y), r, Paint()
      ..color = const Color(0xFF3C5562)
      ..style = PaintingStyle.stroke);
    _text(c, 'N', const Offset(x, y - r - 14), 11, Palette.label, bold: true, center: true);
    final gf = gustFactor(g.t, g.env.gusts);
    final wk = g.env.wind.len * gf / kn;
    if (wk > 0.2) {
      final a = math.atan2(g.env.wind.x, g.env.wind.y);
      _arrow(c, Offset(x - math.sin(a) * r * 0.9, y + math.cos(a) * r * 0.9), Offset(x + math.sin(a) * r * 0.7, y - math.cos(a) * r * 0.7), const Color(0xFF9FD8FF), 3);
    }
    final ck = g.env.current.len / kn;
    if (ck > 0.05) {
      final a = math.atan2(g.env.current.x, g.env.current.y);
      _arrow(c, Offset(x - math.sin(a) * r * 0.5, y + math.cos(a) * r * 0.5), Offset(x + math.sin(a) * r * 0.5, y - math.cos(a) * r * 0.5), const Color(0xFFF0A35E), 2.5);
    }
    _text(c, 'Vent ${fmt(wk, 0)} nd ${cardinal(g.cfg.windFrom)}', const Offset(x + 48, y - 26), 15, const Color(0xFFE9F3F5), bold: true);
    _text(c, g.env.gusts > 0 ? (gf > 1.12 ? 'rafale' : 'rafales possibles') : 'établi', const Offset(x + 48, y - 6), 12, gf > 1.12 ? const Color(0xFFFFD18A) : Palette.label);
    _text(c, ck > 0.05 ? 'Courant ${fmt(ck)} nd → ${cardinal(g.cfg.currentToward)}' : 'Pas de courant', const Offset(x + 48, y + 12), 13, const Color(0xFFF0C8A0), bold: true);
  }

  void _arrow(Canvas c, Offset a, Offset b, Color col, double w) {
    final ang = math.atan2(b.dy - a.dy, b.dx - a.dx), hl = math.max(7.0, w * 2.6);
    c.drawLine(a, b - Offset(math.cos(ang), math.sin(ang)) * hl * 0.6, Paint()
      ..color = col
      ..strokeWidth = w
      ..strokeCap = StrokeCap.round);
    final p = Path()
      ..moveTo(b.dx, b.dy)
      ..lineTo(b.dx - hl * math.cos(ang - 0.45), b.dy - hl * math.sin(ang - 0.45))
      ..lineTo(b.dx - hl * math.cos(ang + 0.45), b.dy - hl * math.sin(ang + 0.45))
      ..close();
    c.drawPath(p, Paint()..color = col);
  }

  void _dashed(Canvas c, Offset a, Offset b, Color col, double w, double dash, double gap) {
    final d = (b - a).distance;
    if (d < 1) return;
    final dir = (b - a) / d;
    final p = Paint()
      ..color = col
      ..strokeWidth = w;
    for (var t = 0.0; t < d; t += dash + gap) {
      c.drawLine(a + dir * t, a + dir * math.min(d, t + dash), p);
    }
  }

  void _dashedRect(Canvas c, Rect r, Color col) {
    _dashed(c, r.topLeft, r.topRight, col, 2, 6, 5);
    _dashed(c, r.topRight, r.bottomRight, col, 2, 6, 5);
    _dashed(c, r.bottomRight, r.bottomLeft, col, 2, 6, 5);
    _dashed(c, r.bottomLeft, r.topLeft, col, 2, 6, 5);
  }

  void _text(Canvas c, String s, Offset at, double size, Color col, {bool bold = false, bool center = false}) {
    final tp = TextPainter(
      text: TextSpan(text: s, style: TextStyle(color: col, fontSize: size, fontWeight: bold ? FontWeight.w600 : FontWeight.w400)),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(c, center ? at - Offset(tp.width / 2, 0) : at);
  }

  @override
  bool shouldRepaint(covariant HarbourPainter old) => true;
}
