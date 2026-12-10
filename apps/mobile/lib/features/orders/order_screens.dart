import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/widgets.dart';
import '../../core/ui/youtube.dart';
import '../lesson/lesson_room_screen.dart';

/// 내 코멘트(시안 s-orders) — 진행 중 / 지난 신청. role=buyer.
class OrdersScreen extends StatelessWidget {
  const OrdersScreen({super.key, this.role = 'buyer'});

  final String role;

  @override
  Widget build(BuildContext context) {
    return AsyncView<Json>(
      load: () => Api.orders(role: role),
      builder: (context, data, reload) {
        final orders = [for (final o in (data['orders'] as List? ?? const [])) o as Json];
        return RefreshIndicator(
          onRefresh: () async => reload(),
          child: ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
            Headline(role == 'buyer' ? '내 코멘트' : '받은 요청'),
            if (orders.isEmpty)
              EmptyState(
                title: role == 'buyer' ? '아직 신청한 코멘트가 없어요' : '아직 받은 요청이 없어요',
                body: role == 'buyer' ? '홈에서 선생님을 골라 연주 코멘트를 신청해 보세요.' : null,
              ),
            for (final o in orders) OrderTile(order: o),
          ]),
        );
      },
    );
  }
}

class OrderTile extends StatelessWidget {
  const OrderTile({super.key, required this.order});

  final Json order;

  @override
  Widget build(BuildContext context) {
    final s = (order['service'] as Json?) ?? const {};
    return LineCard(
      onTap: () => Navigator.pushNamed(context, Routes.order, arguments: order['id']),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          StatusTag('${order['status']}'),
          const Spacer(),
          Text(dateText(order['createdAt'] as String?), style: const TextStyle(fontSize: 12, color: Palette.mute)),
        ]),
        const SizedBox(height: 6),
        Text('${s['title'] ?? '연주 코멘트'}', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
        Text('${s['expertDisplayName'] ?? ''} 선생님 · ${won(order['amountKrw'] as num? ?? 0)}',
            style: const TextStyle(fontSize: 12, color: Palette.mute)),
      ]),
    );
  }
}

const _steps = ['waiting_submission', 'submitted', 'in_review', 'feedback_delivered', 'completed'];
const _stepLabels = ['자료', '확인', '작성', '도착', '확정'];

/// 신청 상세(시안 s-order) — 단계 · 결제 · 자료 올리기 · 코멘트 보기 · 확정 · 취소.
class OrderScreen extends StatelessWidget {
  const OrderScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final id = ModalRoute.of(context)!.settings.arguments as String;
    return Scaffold(
      appBar: AppBar(title: const Text('신청 상세')),
      body: AsyncView<(Json, Json)>(
        load: () async {
          final o = await Api.order(id);
          final order = o['order'] as Json;
          // 레슨은 올린 자료가 없다
          if ((order['service'] as Json?)?['kind'] == 'lesson') return (order, const <String, dynamic>{});
          final subs = await Api.submissions(id);
          return (o['order'] as Json, subs);
        },
        builder: (context, data, reload) {
          final o = data.$1;
          final subs = [for (final s in (data.$2['submissions'] as List? ?? const [])) s as Json];
          final status = '${o['status']}';
          final buyer = o['myRole'] == 'buyer';
          final s = (o['service'] as Json?) ?? const {};
          final at = _steps.indexOf(status);
          Future<void> act(Future<Json> Function() f, String done) => runAction(context, () async {
                await f();
                if (context.mounted) toast(context, done);
                reload();
              });
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
            Row(children: [StatusTag(status)]),
            const SizedBox(height: 8),
            Headline('${s['title'] ?? '연주 코멘트'}'),
            Text('${s['expertDisplayName'] ?? ''} 선생님 · ${won(o['amountKrw'] as num? ?? 0)}',
                style: const TextStyle(color: Palette.sub)),
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Row(children: [
                for (var i = 0; i < _steps.length; i++)
                  Expanded(
                    child: Column(children: [
                      Icon(Icons.circle, size: 10, color: at >= i ? Palette.green : Palette.line),
                      Text(_stepLabels[i],
                          style: TextStyle(fontSize: 11, color: at >= i ? Palette.ink : Palette.mute, fontWeight: at >= i ? FontWeight.w800 : null)),
                    ]),
                  ),
              ]),
            ),
            if (buyer && status == 'pending_payment') ...[
              const SizedBox(height: 18),
              FilledButton(onPressed: () => act(() => Api.pay(id), '결제했어요'), child: const Text('카드로 결제하기')),
            ],
            if (buyer && status == 'waiting_submission') ...[
              const SizedBox(height: 18),
              FilledButton(onPressed: () => Navigator.pushNamed(context, Routes.submit, arguments: id), child: const Text('영상과 악보 올리기')),
            ],
            if (!buyer && status == 'submitted') ...[
              const SizedBox(height: 18),
              FilledButton(onPressed: () => act(() => Api.startReview(id), '코멘트 작성을 시작했어요'), child: const Text('코멘트 쓰기 시작')),
            ],
            if (!buyer && status == 'in_review') ...[
              const SizedBox(height: 18),
              FilledButton(onPressed: () => act(() => Api.finishReview(id), '코멘트를 보냈어요'), child: const Text('코멘트 보내기')),
            ],
            const SectionTitle('올린 자료'),
            if (subs.isEmpty) const EmptyState(title: '아직 올린 자료가 없어요'),
            for (final sub in subs)
              LineCard(
                onTap: () => Navigator.pushNamed(context, Routes.result, arguments: sub['id']),
                child: Row(children: [
                  const Text('🎬 '),
                  Expanded(child: Text('${sub['seq']}번째 제출${sub['score'] != null ? ' · 악보 포함' : ''}')),
                  Text(dateText(sub['createdAt'] as String?), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                ]),
              ),
            if (buyer && status == 'feedback_delivered') ...[
              const SizedBox(height: 18),
              FilledButton(onPressed: () => act(() => Api.completeOrder(id), '확정했어요'), child: const Text('코멘트 확인 · 확정하기')),
              OutlinedButton(onPressed: () => act(() => Api.askFollowUp(id), ''), child: const Text('추가 질문하기 (1회)')),
            ],
            if (buyer && status == 'completed')
              OutlinedButton(onPressed: () => act(() => Api.writeReview(id), ''), child: const Text('리뷰 쓰기')),
            if (lessonRoomState(o).ok || lessonRoomState(o).text != null) ...[
              const SizedBox(height: 18),
              FilledButton(
                onPressed: lessonRoomState(o).ok ? () => Navigator.pushNamed(context, Routes.lessonRoom, arguments: id) : null,
                child: Text(((o['lesson'] as Json?)?['room'] as Json?)?['testMode'] == true ? '테스트 영상으로 입장(${buyer ? '수강생' : '선생님'})' : '레슨 입장'),
              ),
              if (lessonRoomState(o).text != null)
                Text(lessonRoomState(o).text!, style: const TextStyle(fontSize: 12, color: Palette.mute)),
            ],
            if (buyer && (status == 'pending_payment' || status == 'waiting_submission'))
              TextButton(onPressed: () => act(() => Api.cancelOrder(id), '취소했어요'), child: const Text('신청 취소')),
          ]);
        },
      ),
    );
  }
}

/// 자료 올리기 — 연주(필수) + 악보(선택). 영상 코멘트는 유튜브 링크로도 낼 수 있다.
/// 기기 파일 고르기는 패키지 승인 후 붙인다(웹에서는 파일 · 얼굴 모자이크까지 된다).
class SubmitScreen extends StatefulWidget {
  const SubmitScreen({super.key});

  @override
  State<SubmitScreen> createState() => _SubmitScreenState();
}

class _SubmitScreenState extends State<SubmitScreen> {
  final _link = TextEditingController();
  final _note = TextEditingController();
  String? _videoId;

  @override
  void dispose() {
    _link.dispose();
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final orderId = ModalRoute.of(context)!.settings.arguments as String;
    return Scaffold(
      appBar: AppBar(title: const Text('자료 올리기')),
      body: AsyncView<Json>(
        load: () => Api.order(orderId),
        builder: (context, data, _) {
          final video = ((data['order'] as Json)['service'] as Json?)?['mediaType'] == 'video';
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
            const Headline('연주와 악보를 올려 주세요', lead: '올린 파일은 신청한 선생님만 볼 수 있어요.'),
            const SectionTitle('1. 연주 영상 또는 녹음'),
            LineCard(onTap: () => runAction(context, () async => Api.pickAndUpload()), child: const Center(child: Text('🎬  ＋ 파일 고르기 · 바로 녹화'))),
            if (video) ...[
              const SectionTitle('또는 유튜브 링크', trailing: '‘일부 공개’ 영상'),
              TextField(
                controller: _link,
                keyboardType: TextInputType.url,
                decoration: const InputDecoration(hintText: 'https://youtu.be/...'),
                onChanged: (v) => setState(() => _videoId = youtubeIdOf(v)),
              ),
              if (_link.text.trim().isNotEmpty && _videoId == null)
                const Padding(padding: EdgeInsets.only(top: 6), child: Text('유튜브 영상 주소가 아니에요.', style: TextStyle(fontSize: 12, color: Palette.mute))),
              if (_videoId != null) ...[
                const SizedBox(height: 12),
                YoutubeView(_videoId!),
                const SizedBox(height: 12),
                TextField(controller: _note, maxLength: 1000, maxLines: 3, decoration: const InputDecoration(hintText: '선생님께 남길 말(선택) — 특히 봐 주었으면 하는 부분')),
                FilledButton(
                  onPressed: () => runAction(context, () async {
                    await Api.submitYoutube(orderId, youtubeUrl: _link.text.trim(), note: _note.text.trim());
                    if (!context.mounted) return;
                    toast(context, '제출했어요. 선생님이 확인하면 알림이 가요.');
                    Navigator.pop(context);
                  }),
                  child: const Text('링크로 제출하기'),
                ),
              ],
            ],
            const SectionTitle('2. 악보', trailing: 'PDF나 사진'),
            LineCard(onTap: () => runAction(context, () async => Api.pickAndUpload()), child: const Center(child: Text('📄  ＋ 악보 고르기 · 촬영'))),
          ]);
        },
      ),
    );
  }
}

/// 코멘트 결과(시안 s-result) — 내 연주 · 필기한 악보 · 평점 · 한줄평.
class ResultScreen extends StatelessWidget {
  const ResultScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final id = ModalRoute.of(context)!.settings.arguments as String;
    return Scaffold(
      appBar: AppBar(title: const Text('내 코멘트')),
      body: AsyncView<Json>(
        load: () => Api.submission(id),
        builder: (context, data, _) {
          final s = data['submission'] as Json;
          final media = s['media'] as Json;
          final youtube = s['youtube'] as Json?;
          final score = s['score'] as Json?;
          Future<void> open(String mediaId) => runAction(context, () async {
                await Api.mediaAccess(mediaId);
                // TODO 받은 5분짜리 주소를 플레이어/뷰어로 연다(video_player 등 패키지 승인 후).
                if (context.mounted) toast(context, '보기 주소를 받았어요. 앱 안 플레이어는 준비 중이에요.');
              });
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
            Headline('${s['seq']}번째 제출'),
            if (s['note'] != null) SoftBox(child: Text('내가 남긴 말: “${s['note']}”')),
            const SectionTitle('내 연주'),
            if (youtube != null)
              YoutubeView('${youtube['id']}')
            else
              LineCard(
                onTap: media['expired'] == true ? null : () => open('${media['id']}'),
                child: Text(media['expired'] == true ? '보관 기간이 지나 원본을 볼 수 없어요' : '▶  연주 열기'),
              ),
            if (score != null) ...[
              const SectionTitle('올린 악보'),
              LineCard(onTap: score['expired'] == true ? null : () => open('${score['id']}'), child: const Text('📄  악보 열기')),
            ],
            const SectionTitle('필기한 악보 · 평점 · 한줄평'),
            AsyncView<Json>(load: () => Api.feedbackPages(id), builder: (_, _, _) => const SizedBox.shrink()),
          ]);
        },
      ),
    );
  }
}
