import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../api/api_client.dart';

String won(num n) {
  final s = n.round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return '$b원';
}

String dateText(String? iso) {
  final d = iso == null ? null : DateTime.tryParse(iso)?.toLocal();
  return d == null ? '' : '${d.month}월 ${d.day}일';
}

const orderStatusLabel = {
  'pending_payment': '결제 대기',
  'paid': '결제 완료',
  'waiting_submission': '자료 대기',
  'submitted': '선생님 확인 중',
  'in_review': '코멘트 작성 중',
  'feedback_delivered': '코멘트 도착',
  'completed': '확정',
  'cancelled': '취소',
  'refunded': '환불',
};

/// 서버에서 불러오는 화면: 로딩 · 오류(준비 중 · 서버 없음 포함) · 다시 시도를 한곳에서 처리한다.
class AsyncView<T> extends StatefulWidget {
  const AsyncView({super.key, required this.load, required this.builder});

  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, VoidCallback reload) builder;

  @override
  State<AsyncView<T>> createState() => _AsyncViewState<T>();
}

class _AsyncViewState<T> extends State<AsyncView<T>> {
  late Future<T> _f = widget.load();

  void _reload() => setState(() => _f = widget.load());

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<T>(
      future: _f,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
        }
        if (snap.hasError) {
          final e = snap.error;
          final notReady = e is ApiException && (e.notReady || e.code == 'no_server');
          return EmptyState(
            title: notReady ? '준비 중이에요' : '불러오지 못했어요',
            body: e is ApiException ? e.message : '잠시 뒤 다시 시도해 주세요.',
            action: notReady ? null : TextButton(onPressed: _reload, child: const Text('다시 시도')),
          );
        }
        return widget.builder(context, snap.data as T, _reload);
      },
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.title, this.body, this.action});

  final String title;
  final String? body;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 8),
      child: Column(
        children: [
          Text(title, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700, color: Palette.sub)),
          if (body != null) ...[
            const SizedBox(height: 4),
            Text(body!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: Palette.mute)),
          ],
          if (action != null) ...[const SizedBox(height: 8), action!],
        ],
      ),
    );
  }
}

/// 시안의 섹션 제목(골드 · 가는 줄).
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.trailing});

  final String text;
  final String? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 28, bottom: 10),
      child: Row(
        children: [
          Text(text, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 1.6, color: Palette.gold)),
          if (trailing != null) ...[
            const SizedBox(width: 6),
            Text(trailing!, style: const TextStyle(fontSize: 12, color: Palette.mute)),
          ],
          const SizedBox(width: 10),
          const Expanded(child: Divider(color: Palette.line, height: 1)),
        ],
      ),
    );
  }
}

class Headline extends StatelessWidget {
  const Headline(this.text, {super.key, this.lead});

  final String text;
  final String? lead;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(text, style: const TextStyle(fontFamily: 'serif', fontSize: 23, height: 1.45, fontWeight: FontWeight.w500, color: Palette.ink)),
        if (lead != null) ...[
          const SizedBox(height: 6),
          Text(lead!, style: const TextStyle(fontSize: 13.5, height: 1.7, color: Palette.sub)),
        ],
      ],
    );
  }
}

/// 테두리 카드(목록 한 줄).
class LineCard extends StatelessWidget {
  const LineCard({super.key, required this.child, this.onTap, this.highlight = false});

  final Widget child;
  final VoidCallback? onTap;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: highlight ? Palette.ink : Palette.line, width: highlight ? 1.5 : 1),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.all(14), child: child),
        ),
      ),
    );
  }
}

class SoftBox extends StatelessWidget {
  const SoftBox({super.key, required this.child, this.color = Palette.soft});

  final Widget child;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(14)),
      child: DefaultTextStyle.merge(style: const TextStyle(fontSize: 13.5, color: Palette.sub, height: 1.5), child: child),
    );
  }
}

class StatusTag extends StatelessWidget {
  const StatusTag(this.status, {super.key});

  final String status;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status) {
      'feedback_delivered' || 'completed' => (Palette.okSoft, Palette.ok),
      'cancelled' || 'refunded' => (Palette.soft, Palette.mute),
      'waiting_submission' || 'pending_payment' => (Palette.goldSoft, Palette.gold),
      _ => (Palette.green, Colors.white),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
      child: Text(orderStatusLabel[status] ?? status, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: fg)),
    );
  }
}

void toast(BuildContext context, String msg) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));

/// 버튼 동작을 실행하고 오류를 토스트로 알린다.
Future<void> runAction(BuildContext context, Future<void> Function() f) async {
  try {
    await f();
  } on ApiException catch (e) {
    if (context.mounted) toast(context, e.message);
  }
}
