import '../../core/widgets/placeholder_screen.dart';

class LoginScreen extends PlaceholderScreen {
  const LoginScreen({super.key}) : super(title: '로그인', apis: const ['Firebase Auth', 'GET /auth/me']);
}
