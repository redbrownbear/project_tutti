import 'package:material_ui/material_ui.dart';

/// 시안 app_v9(v4 테마) 색 — 흰 바탕 + 골드, 짙은 초록 버튼.
abstract final class Palette {
  static const bg = Color(0xFFF3EFE6);
  static const ink = Color(0xFF1A1814);
  static const sub = Color(0xFF5F574A);
  static const mute = Color(0xFF9B917F);
  static const line = Color(0xFFE8E1D1);
  static const soft = Color(0xFFFAF7F0);
  static const gold = Color(0xFF8A6A1F);
  static const goldSoft = Color(0xFFF8F1DF);
  static const ok = Color(0xFF4F6B3A);
  static const okSoft = Color(0xFFF1F4EA);
  static const red = Color(0xFFB4553D);
  static const green = Color(0xFF23473D);
  static const paper = Color(0xFFFBF8F0);
}

ThemeData buildTheme() {
  final base = ThemeData(
    colorScheme: ColorScheme.fromSeed(seedColor: Palette.green, primary: Palette.green, surface: Colors.white),
    scaffoldBackgroundColor: Colors.white,
    useMaterial3: true,
  );
  return base.copyWith(
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: Palette.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(fontSize: 14, color: Palette.mute, fontWeight: FontWeight.w600),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Palette.green,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Palette.ink,
        minimumSize: const Size.fromHeight(46),
        side: const BorderSide(color: Palette.line, width: 1.5),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Palette.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Palette.line, width: 1.5)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
    ),
    navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: Palette.goldSoft),
  );
}
