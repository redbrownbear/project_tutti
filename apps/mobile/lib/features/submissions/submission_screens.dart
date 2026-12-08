import '../../core/widgets/placeholder_screen.dart';

class SubmitScreen extends PlaceholderScreen {
  const SubmitScreen({super.key})
    : super(
        title: '결과물 제출',
        apis: const ['POST /uploads/presign', 'POST /uploads/complete', 'POST /orders/:id/submissions'],
      );
}
