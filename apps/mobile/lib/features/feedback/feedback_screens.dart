import '../../core/widgets/placeholder_screen.dart';

/// 사용자가 받은 피드백 — 재생 위치 이동 · 위치 강조.
class FeedbackViewScreen extends PlaceholderScreen {
  const FeedbackViewScreen({super.key})
    : super(
        title: '피드백 보기',
        apis: const ['GET /submissions/:id', 'GET /submissions/:id/comments', 'GET /media/:id/access'],
      );
}

/// 전문가 검토 — 시간 · 위치 · 일반 코멘트와 음성 피드백.
class ReviewScreen extends PlaceholderScreen {
  const ReviewScreen({super.key})
    : super(
        title: '제출물 검토',
        apis: const ['POST /submissions/:id/comments', 'PATCH /comments/:id', 'POST /uploads/presign'],
      );
}
