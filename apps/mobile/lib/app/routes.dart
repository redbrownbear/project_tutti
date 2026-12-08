import 'package:material_ui/material_ui.dart';

import '../features/experts/teacher_screen.dart';
import '../features/lesson/lesson_room_screen.dart';
import '../features/lesson/lesson_screens.dart';
import '../features/my/my_screens.dart';
import '../features/orders/order_screens.dart';
import '../features/request/request_screen.dart';
import 'shell.dart';

/// 화면 경로 — 시안 app_v9의 화면(s-*)과 맞춘다. id는 arguments로 넘긴다.
abstract final class Routes {
  static const shell = '/';
  static const teacher = '/teacher';
  static const request = '/request';
  static const order = '/order';
  static const submit = '/order/submit';
  static const result = '/result';
  static const lesson = '/lesson';
  static const join = '/join';
  static const notifications = '/notifications';
  static const lessonRoom = '/lesson/room';

  static final Map<String, WidgetBuilder> table = {
    shell: (_) => const Shell(),
    teacher: (_) => const TeacherScreen(),
    request: (_) => const RequestScreen(),
    order: (_) => const OrderScreen(),
    submit: (_) => const SubmitScreen(),
    result: (_) => const ResultScreen(),
    lesson: (_) => const LessonScreen(),
    join: (_) => const JoinScreen(),
    notifications: (_) => const NotificationsScreen(),
    lessonRoom: (_) => const LessonRoomScreen(),
  };
}
