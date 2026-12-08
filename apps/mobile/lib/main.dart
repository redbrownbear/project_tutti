import 'package:material_ui/material_ui.dart';

import 'app/routes.dart';
import 'app/theme.dart';

void main() {
  runApp(const LessonNoteApp());
}

class LessonNoteApp extends StatelessWidget {
  const LessonNoteApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '레슨링크',
      theme: buildTheme(),
      initialRoute: Routes.shell,
      routes: Routes.table,
    );
  }
}
