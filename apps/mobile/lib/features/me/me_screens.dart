import '../../core/widgets/placeholder_screen.dart';

class MeScreen extends PlaceholderScreen {
  const MeScreen({super.key}) : super(title: '내 정보 · 역할 전환', apis: const ['GET /auth/me']);
}
