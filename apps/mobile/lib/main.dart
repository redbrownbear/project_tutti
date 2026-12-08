import 'package:material_ui/material_ui.dart';

import 'app/routes.dart';

void main() {
  runApp(const LessonNoteApp());
}

class LessonNoteApp extends StatelessWidget {
  const LessonNoteApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '레슨노트',
      theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: Colors.indigo)),
      initialRoute: Routes.home,
      routes: Routes.table,
    );
  }
}
