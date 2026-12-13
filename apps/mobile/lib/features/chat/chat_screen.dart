import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../orders/order_screen.dart';

/// 채팅(앱 v14 채팅 탭) — 결제한 레슨 · 코멘트가 있으면 수강생 · 선생님 대화방이 열린다(웹 pages/chat.js와 같은 흐름).
/// 레슨 요청 카드: 선생님 확정 · 시간 제안, 수강생 제안 시간 확정. 선생님 "+ 결제 요청"(레슨 1회 · 코멘트 길이), 수강생은 여기서 결제.
const _chip = {'awaiting_accept': '수락 대기', 'change_proposed': '시간 변경 제안', 'confirmed': '확정', 'bill_open': '결제 요청'};

class ChatListScreen extends StatelessWidget {
  const ChatListScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('채팅')),
      body: AsyncView<Json>(
        load: Api.chatThreads,
        builder: (context, d, reload) {
          final threads = ((d['threads'] as List?) ?? const []).cast<Map>();
          if (threads.isEmpty) {
            return const EmptyState(title: '아직 대화가 없어요', body: '레슨이나 코멘트를 결제하면 선생님과의 대화방이 열려요.');
          }
          return RefreshIndicator(
            onRefresh: () async => reload(),
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 30), children: [
              for (final t in threads)
                LineCard(
                  onTap: () async {
                    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatRoomScreen(threadId: '${t['id']}')));
                    reload();
                  },
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Flexible(child: Text('${(t['other'] as Map?)?['displayName'] ?? '이름 없음'}', style: const TextStyle(fontWeight: FontWeight.w700))),
                          if (_chip[t['chip']] != null) ...[const SizedBox(width: 6), _Tag(_chip[t['chip']]!)],
                          if ((t['unread'] as num? ?? 0) > 0) ...[const SizedBox(width: 6), _Tag('${t['unread']}', strong: true)],
                        ]),
                        const SizedBox(height: 4),
                        Text(_lastText(t['lastMessage'] as Map?), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Palette.sub)),
                      ]),
                    ),
                    Text(dateText(t['lastMessageAt'], withTime: true), style: const TextStyle(fontSize: 11.5, color: Palette.mute)),
                  ]),
                ),
            ]),
          );
        },
      ),
    );
  }

  static String _lastText(Map? m) {
    if (m == null) return '';
    return switch (m['kind']) { 'text' => '${m['body'] ?? ''}', 'bill' => '결제 요청', 'order' => '새 신청', _ => '${m['body'] ?? ''}' };
  }
}

/// 주문 화면 "채팅 열기": 상대와의 대화방을 열고 들어간다
Future<void> openChatWith(BuildContext context, String userId) async {
  try {
    final r = await Api.openChat(userId);
    if (!context.mounted) return;
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatRoomScreen(threadId: '${r['threadId']}')));
  } catch (e) {
    if (context.mounted) toast(context, errorText(e));
  }
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, {this.strong = false});
  final String text;
  final bool strong;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: strong ? Palette.orange : Palette.orangeTint, borderRadius: BorderRadius.circular(20)),
        child: Text(text, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: strong ? Colors.white : Palette.orangeDark)),
      );
}

class ChatRoomScreen extends StatefulWidget {
  const ChatRoomScreen({super.key, required this.threadId});
  final String threadId;

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  Json? _thread;
  List<Json> _messages = [];
  Object? _error;
  Timer? _poll;
  final _input = TextEditingController();
  final _scroll = ScrollController();

  bool get _expert => _thread?['role'] == 'expert';

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => _load(quiet: true));
  }

  @override
  void dispose() {
    _poll?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load({bool quiet = false}) async {
    try {
      final r = await Api.chatMessages(widget.threadId);
      if (!mounted) return;
      final before = _messages.length;
      setState(() {
        _thread = (r['thread'] as Map).cast<String, dynamic>();
        _messages = ((r['messages'] as List?) ?? const []).map((m) => (m as Map).cast<String, dynamic>()).toList();
        _error = null;
      });
      if (_messages.length != before) {
        Api.readChat(widget.threadId).catchError((_) => <String, dynamic>{});
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
        });
      }
    } catch (e) {
      if (!quiet && mounted) setState(() => _error = e);
    }
  }

  Future<void> _send() async {
    final t = _input.text.trim();
    if (t.isEmpty) return;
    final ok = await runAction(context, () => Api.sendChat(widget.threadId, t));
    if (ok) {
      _input.clear();
      _load();
    }
  }

  Future<void> _act(Future<void> Function() f, String done) async {
    if (await runAction(context, f)) {
      if (mounted) toast(context, done);
      _load();
    }
  }

  Future<DateTime?> _pickTime() async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 90)), initialDate: now.add(const Duration(days: 3)));
    if (d == null || !mounted) return null;
    final t = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 19, minute: 0));
    if (t == null) return null;
    return DateTime(d.year, d.month, d.day, t.hour, t.minute);
  }

  Future<void> _propose(String orderId) async {
    final at = await _pickTime();
    if (at == null || !mounted) return;
    _act(() => Api.lessonChange(orderId, startsAt: at.toUtc().toIso8601String()), '시간을 제안했어요');
  }

  Future<void> _payBill(Json bill) async {
    final ok = await runAction(context, () async {
      final r = await Api.orderFromBill('${bill['id']}');
      if (!mounted) return;
      final res = await startPayment(context, '${(r['order'] as Map)['id']}');
      if (res != null && mounted) toast(context, res.message);
    });
    if (ok) _load();
  }

  Future<void> _newBill() async {
    final svcs = ((await Api.myServices().catchError((_) => <String, dynamic>{}))['services'] as List? ?? const [])
        .map((s) => (s as Map).cast<String, dynamic>())
        .where((s) => s['isActive'] != false && (s['kind'] == 'lesson' || (s['kind'] ?? 'crit') == 'crit'))
        .toList();
    if (!mounted) return;
    if (svcs.isEmpty) return toast(context, '먼저 레슨 · 코멘트 상품을 만들어 주세요.');
    final v = await showFormSheet(context, title: '결제 요청', body: '레슨은 1회, 코멘트는 곡 · 길이를 정해 보내요. 금액은 상품 가격으로 서버가 계산해요.', fields: [
      FieldSpec('serviceId', '상품', type: FieldType.select, required: true, options: [for (final s in svcs) ('${s['id']}', '${s['kind'] == 'lesson' ? '레슨' : '코멘트'} · ${s['title']}')]),
      const FieldSpec('mode', '레슨 방식(레슨만)', type: FieldType.select, options: [('online', '온라인'), ('offline', '대면')]),
      const FieldSpec('minutes', '코멘트 길이(코멘트만)', type: FieldType.select, options: [('4', '4분'), ('6', '6분'), ('8', '8분')]),
      const FieldSpec('piece', '곡(코멘트만, 선택)', maxLength: 100),
    ]);
    if (v == null || !mounted) return;
    final svc = svcs.firstWhere((s) => '${s['id']}' == v['serviceId']);
    Json body;
    if (svc['kind'] == 'lesson') {
      final at = await _pickTime();
      if (at == null) return;
      body = {'kind': 'lesson', 'serviceId': svc['id'], 'mode': v['mode'] ?? 'online', 'startsAt': at.toUtc().toIso8601String()};
    } else {
      body = {'kind': 'crit', 'serviceId': svc['id'], 'minutes': int.tryParse(v['minutes'] ?? '4') ?? 4, if ((v['piece'] ?? '').isNotEmpty) 'piece': v['piece']};
    }
    _act(() => Api.sendBill(widget.threadId, body), '결제 요청을 보냈어요');
  }

  Widget _orderCard(Json o) {
    final l = (o['lesson'] as Map?)?.cast<String, dynamic>();
    final change = (l?['openChange'] as Map?)?.cast<String, dynamic>();
    final waiting = l != null && o['status'] == 'scheduled' && l['confirmedAt'] == null;
    final mine = change != null && change['requestedBy'] == (_expert ? 'expert' : 'buyer');
    return SoftBox(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${o['title'] ?? '신청'}', style: const TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text([
          if (l != null) '${l['mode'] == 'online' ? '온라인' : '대면'} · ${dateText(l['startsAt'], withTime: true)}',
          won(o['amountKrw'] as num?),
          if (waiting) '선생님 확정 대기',
        ].join(' · '), style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
        if (change != null) Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text('시간 변경 제안: ${dateText(change['proposedStartsAt'], withTime: true)}${change['message'] != null ? ' · ${change['message']}' : ''}', style: const TextStyle(fontSize: 12.5)),
        ),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 6, children: [
          if (_expert && waiting && change == null) FilledButton(onPressed: () => _act(() => Api.confirmLesson('${o['id']}'), '레슨을 확정했어요'), child: const Text('확정하기')),
          if (l != null && change == null && o['status'] == 'scheduled') OutlinedButton(onPressed: () => _propose('${o['id']}'), child: Text(_expert ? '시간 변경 제안' : '다른 시간 요청')),
          if (change != null && !mine && change['proposedStartsAt'] != null)
            FilledButton(onPressed: () => _act(() => Api.respondLessonChange('${o['id']}', accept: true), '시간을 확정했어요'), child: const Text('이 시간으로 확정')),
          TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => OrderScreen(orderId: '${o['id']}'))), child: const Text('주문 보기')),
        ]),
      ]),
    );
  }

  Widget _billCard(Json b) {
    final open = b['status'] == 'open';
    return SoftBox(
      color: Palette.orangeTint,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('결제 요청 · ${b['serviceTitle'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text([
          if (b['kind'] == 'lesson') '${b['mode'] == 'offline' ? '대면' : '온라인'} 레슨 1회 · ${dateText(b['startsAt'], withTime: true)}',
          if (b['kind'] == 'crit') '코멘트 ${b['minutes']}분${b['piece'] != null ? ' · ${b['piece']}' : ''}',
          won(b['amountKrw'] as num?),
          switch (b['status']) { 'paid' => '결제 완료', 'cancelled' => '취소됨', _ => '결제 대기' },
        ].join(' · '), style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
        if (open) ...[
          const SizedBox(height: 8),
          Wrap(spacing: 8, children: [
            if (!_expert) FilledButton(onPressed: () => _payBill(b), child: const Text('결제하기')),
            if (_expert) OutlinedButton(onPressed: () => _act(() => Api.cancelBill('${b['id']}'), '결제 요청을 취소했어요'), child: const Text('요청 취소')),
          ]),
        ],
      ]),
    );
  }

  Widget _bubble(Json m) {
    if (m['kind'] == 'order' && m['order'] != null) return _orderCard((m['order'] as Map).cast<String, dynamic>());
    if (m['kind'] == 'bill' && m['bill'] != null) return _billCard((m['bill'] as Map).cast<String, dynamic>());
    if (m['kind'] == 'system') {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Center(child: Text('${m['body'] ?? ''}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, color: Palette.mute))),
      );
    }
    final me = m['senderId'] == auth.user?.id;
    return Align(
      alignment: me ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(top: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        constraints: const BoxConstraints(maxWidth: 280),
        decoration: BoxDecoration(color: me ? Palette.ink : Palette.soft, borderRadius: BorderRadius.circular(Radii.card)),
        child: Text('${m['body'] ?? ''}', style: TextStyle(color: me ? Colors.white : Palette.ink, height: 1.45)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final other = (_thread?['other'] as Map?)?['displayName'] ?? '채팅';
    return Scaffold(
      appBar: AppBar(title: Text('$other'), actions: [
        if (_expert) TextButton(onPressed: _newBill, child: const Text('+ 결제 요청')),
      ]),
      body: Column(children: [
        Expanded(
          child: _thread == null
              ? (_error != null
                  ? EmptyState(title: '불러오지 못했어요', body: errorText(_error!), action: OutlinedButton(onPressed: _load, child: const Text('다시 시도')))
                  : const Center(child: CircularProgressIndicator(strokeWidth: 2)))
              : ListView(controller: _scroll, padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), children: [for (final m in _messages) _bubble(m)]),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 8, 8),
            child: Row(children: [
              Expanded(
                child: TextField(controller: _input, minLines: 1, maxLines: 4, maxLength: 2000, decoration: const InputDecoration(hintText: '메시지', counterText: '')),
              ),
              IconButton(onPressed: _send, icon: const Icon(Icons.send)),
            ]),
          ),
        ),
      ]),
    );
  }
}
