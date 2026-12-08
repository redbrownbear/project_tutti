import '../../core/widgets/placeholder_screen.dart';

class SettlementListScreen extends PlaceholderScreen {
  const SettlementListScreen({super.key}) : super(title: '정산 내역', apis: const ['GET /settlements']);
}
