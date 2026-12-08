import 'package:material_ui/material_ui.dart';

import '../features/auth/auth_screens.dart';
import '../features/experts/expert_screens.dart';
import '../features/expert_studio/expert_studio_screens.dart';
import '../features/feedback/feedback_screens.dart';
import '../features/home/home_screens.dart';
import '../features/me/me_screens.dart';
import '../features/orders/order_screens.dart';
import '../features/settlements/settlement_screens.dart';
import '../features/submissions/submission_screens.dart';

/// 화면 경로 — docs/architecture/mvp-structure.md 6장과 맞춘다. id는 arguments로 넘긴다.
abstract final class Routes {
  static const home = '/';
  static const login = '/login';
  static const me = '/me';
  static const experts = '/experts';
  static const expertDetail = '/experts/detail';
  static const orderNew = '/orders/new';
  static const orders = '/orders';
  static const orderDetail = '/orders/detail';
  static const submit = '/orders/submit';
  static const feedback = '/submissions/detail';
  static const expertProfile = '/expert/profile';
  static const expertServices = '/expert/services';
  static const expertOrders = '/expert/orders';
  static const review = '/expert/review';
  static const expertSettlements = '/expert/settlements';

  static final Map<String, WidgetBuilder> table = {
    home: (_) => const HomeScreen(),
    login: (_) => const LoginScreen(),
    me: (_) => const MeScreen(),
    experts: (_) => const ExpertListScreen(),
    expertDetail: (_) => const ExpertDetailScreen(),
    orderNew: (_) => const OrderNewScreen(),
    orders: (_) => const OrderListScreen(),
    orderDetail: (_) => const OrderDetailScreen(),
    submit: (_) => const SubmitScreen(),
    feedback: (_) => const FeedbackViewScreen(),
    expertProfile: (_) => const ExpertProfileScreen(),
    expertServices: (_) => const ExpertServicesScreen(),
    expertOrders: (_) => const ExpertOrdersScreen(),
    review: (_) => const ReviewScreen(),
    expertSettlements: (_) => const SettlementListScreen(),
  };
}
