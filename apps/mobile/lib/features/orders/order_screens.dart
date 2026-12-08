import '../../core/widgets/placeholder_screen.dart';

class OrderNewScreen extends PlaceholderScreen {
  const OrderNewScreen({super.key}) : super(title: '주문 · 결제', apis: const ['POST /orders', 'POST /payments/*']);
}

class OrderListScreen extends PlaceholderScreen {
  const OrderListScreen({super.key}) : super(title: '내 주문', apis: const ['GET /orders']);
}

class OrderDetailScreen extends PlaceholderScreen {
  const OrderDetailScreen({super.key}) : super(title: '주문 상세', apis: const ['GET /orders/:id']);
}
