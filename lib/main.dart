import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'ui/mission_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  runApp(const ManaSailApp());
}

class ManaSailApp extends StatelessWidget {
  const ManaSailApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'ManaSail',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(colorSchemeSeed: const Color(0xFF0A8F8F), useMaterial3: true),
        home: const MissionScreen(),
      );
}
