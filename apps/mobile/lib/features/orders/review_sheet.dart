import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/ui/widgets.dart';

class ReviewInput {
  const ReviewInput(this.stars, this.tags, this.body);
  final int stars;
  final List<String> tags;
  final String? body;
}

const reviewTags = ['꼼꼼해요', '바로 써먹어요', '설명이 쉬워요', '친절해요', '동기부여가 돼요', '실력이 늘었어요'];

/// 리뷰 쓰기 — 별 5개 + 태그 + 후기(선택). 선생님 프로필에 이름 일부를 가리고 보여요.
Future<ReviewInput?> showReviewSheet(BuildContext context) => showModalBottomSheet<ReviewInput>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => const _ReviewSheet(),
    );

class _ReviewSheet extends StatefulWidget {
  const _ReviewSheet();

  @override
  State<_ReviewSheet> createState() => _ReviewSheetState();
}

class _ReviewSheetState extends State<_ReviewSheet> {
  int _stars = 5;
  final Set<String> _tags = {};
  final _body = TextEditingController();

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 22),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('리뷰 쓰기', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const Note('선생님 프로필에 이름 일부를 가리고 보여요.', top: 4),
          const SizedBox(height: 16),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            for (var i = 1; i <= 5; i++)
              IconButton(
                tooltip: '별 $i개',
                onPressed: () => setState(() => _stars = i),
                icon: Icon(i <= _stars ? Icons.star : Icons.star_border, size: 34, color: Palette.orange),
              ),
          ]),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final t in reviewTags)
              PickChip(t, selected: _tags.contains(t), onTap: () => setState(() => _tags.contains(t) ? _tags.remove(t) : _tags.add(t))),
          ]),
          const SizedBox(height: 14),
          TextField(controller: _body, minLines: 3, maxLines: 5, maxLength: 1000, decoration: const InputDecoration(hintText: '후기(선택)')),
          const SizedBox(height: 10),
          FilledButton(
            onPressed: () => Navigator.pop(context, ReviewInput(_stars, _tags.toList(), _body.text.trim().isEmpty ? null : _body.text.trim())),
            child: const Text('올리기'),
          ),
        ]),
      ),
    );
  }
}
