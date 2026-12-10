import 'package:material_ui/material_ui.dart';

/// 브랜드북 v10 색. 흰 바탕(Paper) · 먹(Ink) · 오렌지 포인트 하나.
abstract final class Palette {
  static const paper = Color(0xFFFFFFFF);
  static const ink = Color(0xFF191917);
  static const orange = Color(0xFFFB4913);
  static const orangeDark = Color(0xFFC4360A);
  static const orangeTint = Color(0xFFFFF0E9);
  static const line = Color(0xFFD8D8D1);
  static const line2 = Color(0xFFECEBE5);
  static const soft = Color(0xFFF3F2ED);
  static const sub = Color(0xFF5E5E58);
  static const mute = Color(0xFF8C8C85);
  static const faint = Color(0xFFC9C8C1);
  static const ok = Color(0xFF2F6B4F);
  static const okSoft = Color(0xFFEEF4EF);
  static const danger = Color(0xFFE5322D);
  static const kakao = Color(0xFFFEE500);
  static const naver = Color(0xFF03C75A);
}

/// 모서리: 카드 12, 입력 · 버튼 8.
abstract final class Radii {
  static const card = 12.0;
  static const control = 8.0;
}

const fontFamily = 'Pretendard';

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Palette.ink,
    primary: Palette.ink,
    onPrimary: Colors.white,
    secondary: Palette.orange,
    surface: Palette.paper,
    onSurface: Palette.ink,
    error: Palette.danger,
  );
  final control = RoundedRectangleBorder(borderRadius: BorderRadius.circular(Radii.control));
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, fontFamily: fontFamily, scaffoldBackgroundColor: Palette.paper);
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: Palette.ink, displayColor: Palette.ink),
    dividerTheme: const DividerThemeData(color: Palette.line2, thickness: 1, space: 1),
    appBarTheme: const AppBarTheme(
      backgroundColor: Palette.paper,
      foregroundColor: Palette.ink,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(fontFamily: fontFamily, fontSize: 16, color: Palette.ink, fontWeight: FontWeight.w600),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Palette.ink,
        foregroundColor: Colors.white,
        disabledBackgroundColor: Palette.line,
        disabledForegroundColor: Colors.white,
        minimumSize: const Size.fromHeight(52),
        shape: control,
        textStyle: const TextStyle(fontFamily: fontFamily, fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: .3),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Palette.ink,
        minimumSize: const Size.fromHeight(48),
        side: const BorderSide(color: Palette.line),
        shape: control,
        textStyle: const TextStyle(fontFamily: fontFamily, fontSize: 14, fontWeight: FontWeight.w600),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: Palette.orangeDark,
        textStyle: const TextStyle(fontFamily: fontFamily, fontSize: 13, fontWeight: FontWeight.w600),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Palette.paper,
      isDense: true,
      hintStyle: const TextStyle(color: Palette.mute, fontSize: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(Radii.control), borderSide: const BorderSide(color: Palette.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(Radii.control), borderSide: const BorderSide(color: Palette.line)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(Radii.control), borderSide: const BorderSide(color: Palette.ink)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 13, vertical: 13),
    ),
    chipTheme: const ChipThemeData(
      backgroundColor: Palette.paper,
      selectedColor: Palette.ink,
      side: BorderSide(color: Palette.line),
      labelStyle: TextStyle(fontFamily: fontFamily, fontSize: 13, color: Palette.ink),
      secondaryLabelStyle: TextStyle(fontFamily: fontFamily, fontSize: 13, color: Colors.white),
      shape: StadiumBorder(),
      showCheckmark: false,
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.all(Colors.white),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Palette.ink : Palette.line),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Palette.ink : Colors.transparent),
      side: const BorderSide(color: Palette.faint, width: 1.4),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Palette.paper,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: Palette.line,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(Radii.card))),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Palette.paper,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Radii.card)),
    ),
    snackBarTheme: const SnackBarThemeData(
      backgroundColor: Palette.ink,
      contentTextStyle: TextStyle(fontFamily: fontFamily, fontSize: 13, color: Colors.white),
      behavior: SnackBarBehavior.floating,
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Palette.ink, linearTrackColor: Palette.line2),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Palette.paper,
      surfaceTintColor: Colors.transparent,
      indicatorColor: Colors.transparent,
      height: 62,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
            fontFamily: fontFamily,
            fontSize: 11,
            fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w400,
            color: s.contains(WidgetState.selected) ? Palette.ink : Palette.mute,
          )),
      iconTheme: WidgetStateProperty.resolveWith(
          (s) => IconThemeData(size: 22, color: s.contains(WidgetState.selected) ? Palette.ink : Palette.mute)),
    ),
    tabBarTheme: const TabBarThemeData(
      labelColor: Palette.ink,
      unselectedLabelColor: Palette.mute,
      indicatorColor: Palette.orange,
      dividerColor: Palette.line2,
      labelStyle: TextStyle(fontFamily: fontFamily, fontSize: 14, fontWeight: FontWeight.w600),
      unselectedLabelStyle: TextStyle(fontFamily: fontFamily, fontSize: 14),
    ),
  );
}
