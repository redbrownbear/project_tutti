import '../../core/widgets/placeholder_screen.dart';

class ExpertProfileScreen extends PlaceholderScreen {
  const ExpertProfileScreen({super.key})
    : super(title: '전문가 프로필', apis: const ['GET /experts/profile', 'PATCH /experts/profile']);
}

class ExpertServicesScreen extends PlaceholderScreen {
  const ExpertServicesScreen({super.key})
    : super(title: '서비스 관리', apis: const ['GET /experts/profile/services', 'POST /expert-services']);
}

class ExpertOrdersScreen extends PlaceholderScreen {
  const ExpertOrdersScreen({super.key}) : super(title: '받은 주문', apis: const ['GET /orders?role=expert']);
}
