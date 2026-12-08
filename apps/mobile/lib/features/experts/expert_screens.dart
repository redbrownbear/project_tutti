import '../../core/widgets/placeholder_screen.dart';

class ExpertListScreen extends PlaceholderScreen {
  const ExpertListScreen({super.key}) : super(title: '전문가 찾기', apis: const ['GET /experts']);
}

class ExpertDetailScreen extends PlaceholderScreen {
  const ExpertDetailScreen({super.key})
    : super(title: '전문가 상세 · 서비스', apis: const ['GET /experts/:id', 'GET /experts/:id/services']);
}
