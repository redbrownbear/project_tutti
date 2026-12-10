import 'package:material_ui/material_ui.dart';

import '../features/my/my_sub_screens.dart';
import '../features/notes/note_screen.dart';
import '../features/orders/order_screen.dart';
import '../features/orders/result_screen.dart';
import '../features/teacher/teacher_screen.dart';

final navKey = GlobalKey<NavigatorState>();
final messengerKey = GlobalKey<ScaffoldMessengerState>();

Future<T?> push<T>(BuildContext context, Widget screen) =>
    Navigator.of(context).push<T>(MaterialPageRoute(builder: (_) => screen));

/// 서버 알림의 링크(웹 경로, 예: `/orders/<id>`) → 앱 화면. 모르는 링크면 false.
bool openLink(String? link, {NavigatorState? nav}) {
  final n = nav ?? navKey.currentState;
  if (link == null || link.isEmpty || n == null) return false;
  final path = Uri.tryParse(link.startsWith('#') ? link.substring(1) : link)?.path ?? '';
  final seg = path.split('/').where((s) => s.isNotEmpty).toList();
  Widget? screen;
  if (seg.length >= 2 && seg[0] == 'orders') screen = OrderScreen(orderId: seg[1]);
  if (seg.length >= 2 && seg[0] == 'submissions') screen = ResultScreen(submissionId: seg[1]);
  if (seg.length >= 2 && seg[0] == 'teachers') screen = TeacherScreen(expertId: seg[1]);
  if (seg.length >= 2 && seg[0] == 'notes') screen = NoteScreen(noteId: seg[1]);
  if (seg.isNotEmpty && seg[0] == 'help') screen = const HelpScreen();
  if (screen == null) return false;
  n.push(MaterialPageRoute(builder: (_) => screen!));
  return true;
}
