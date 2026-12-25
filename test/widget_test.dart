import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:manasail/main.dart';

void main() {
  testWidgets('l\u2019app démarre sur le briefing, en paysage tablette', (tester) async {
    tester.view.physicalSize = const Size(2360, 1640);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(const ManaSailApp());
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.text('Larguer les amarres'), findsOneWidget);
    await tester.ensureVisible(find.text('Larguer les amarres'));
    await tester.tap(find.text('Larguer les amarres'));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Manettes moteur'), findsOneWidget);
  });

  testWidgets('portrait tablette : pas de débordement', (tester) async {
    tester.view.physicalSize = const Size(1640, 2360);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(const ManaSailApp());
    await tester.pump(const Duration(milliseconds: 100));
    await tester.ensureVisible(find.text('Larguer les amarres'));
    await tester.tap(find.text('Larguer les amarres'));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Équipage'), findsOneWidget);
  });
}
