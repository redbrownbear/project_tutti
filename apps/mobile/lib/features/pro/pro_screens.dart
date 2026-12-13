import 'package:material_ui/material_ui.dart';

import '../onboarding/onboarding.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../orders/order_screen.dart';
import '../orders/orders_screen.dart';

/// 선생님 홈 — 지금 할 일 · 레슨 예약 요청 · 접수 상태 · 정산 요약(웹 pro.js proHomePage).
class ProHomeScreen extends StatefulWidget {
  const ProHomeScreen({super.key});

  @override
  State<ProHomeScreen> createState() => _ProHomeScreenState();
}

class _ProHomeScreenState extends State<ProHomeScreen> {
  Key _key = UniqueKey();

  @override
  void initState() {
    super.initState();
    // 승인 뒤 처음 온 선생님: 이용 안내(앱 v14 선생님 5장)를 한 번 보여 준다
    Api.myProfile().then((r) {
      final p = r['profile'] as Map?;
      if (p != null && (p['tutorial'] as Map?)?['teacher'] == null && mounted) showTutorial(context, 'teacher');
    }).catchError((_) {});
  }

  Future<Json> _load() async {
    final r = await Future.wait([
      Api.orders(role: 'expert', kind: 'crit'),
      Api.orders(role: 'expert', kind: 'lesson').catchError((_) => <String, dynamic>{'orders': []}),
      Api.settlements().catchError((_) => <String, dynamic>{}),
      Api.intake().catchError((_) => <String, dynamic>{}),
    ]);
    return {'crit': r[0]['orders'] ?? [], 'lesson': r[1]['orders'] ?? [], 'totals': r[2]['totals'], 'intake': r[3]['intake']};
  }

  @override
  Widget build(BuildContext context) {
    final name = '${auth.expert?['displayName'] ?? auth.user?.name ?? ''}';
    return Scaffold(
      appBar: AppBar(title: const Wordmark(size: 18), centerTitle: false),
      body: AsyncView<Json>(
        key: _key,
        load: _load,
        builder: (context, d, reload) {
          final crit = [for (final o in d['crit'] as List) (o as Map).cast<String, dynamic>()];
          final lessons = [for (final o in d['lesson'] as List) (o as Map).cast<String, dynamic>()];
          int n(String s) => crit.where((o) => o['status'] == s).length;
          final todo = crit.where((o) => o['status'] == 'submitted' || o['status'] == 'in_review' || (o['fixRequest'] as Map?)?['status'] == 'waiting').toList();
          final lq = lessons.where((o) => o['status'] == 'awaiting_confirmation' || o['status'] == 'scheduled').toList();
          final totals = (d['totals'] as Map?)?.cast<String, dynamic>();
          final intake = (d['intake'] as Map?)?.cast<String, dynamic>();
          return RefreshIndicator(
            onRefresh: () async => setState(() => _key = UniqueKey()),
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Headline(name.isEmpty ? '선생님,\n받은 요청을 확인해 보세요' : '$name 선생님,\n받은 요청을 확인해 보세요'),
              const SizedBox(height: 16),
              Row(children: [
                _kpi('수락 대기', n('submitted')),
                _kpi('작성 중', n('in_review')),
                _kpi('전달 완료', n('feedback_completed') + n('completed')),
              ]),
              if (intake != null) ...[
                const SizedBox(height: 12),
                SoftBox(
                  color: intake['paused'] == true ? Palette.orangeTint : Palette.soft,
                  child: Row(children: [
                    Badge2(intake['paused'] == true ? '접수 멈춤' : intake['accepting'] == true ? '받는 중' : '이번 주 마감',
                        tone: intake['paused'] == true ? Tone.red : intake['accepting'] == true ? Tone.green : Tone.orange),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text('이번 주 ${intake['thisWeekCount'] ?? 0}건${intake['weeklyLimit'] != null ? ' / ${intake['weeklyLimit']}건' : ''}',
                          style: const TextStyle(fontSize: 13, color: Palette.sub)),
                    ),
                  ]),
                ),
              ],
              const SectionHeader('지금 할 일'),
              if (todo.isEmpty) const EmptyState(compact: true, title: '지금 처리할 요청이 없어요') else for (final o in todo) OrderCard(o, role: 'expert', onChanged: () => setState(() => _key = UniqueKey())),
              const SectionHeader('레슨 예약'),
              if (lq.isEmpty)
                const EmptyState(compact: true, title: '새 레슨 요청이 없어요')
              else
                for (final o in lq)
                  LineCard(
                    onTap: () async {
                      await push(context, OrderScreen(orderId: '${o['id']}'));
                      if (mounted) setState(() => _key = UniqueKey());
                    },
                    child: Row(children: [
                      Badge2(o['status'] == 'scheduled' ? '레슨 예정' : '예약 요청', tone: o['status'] == 'scheduled' ? Tone.ink : Tone.orange),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                            '${(o['service'] as Map?)?['title'] ?? '레슨'} · ${(o['lesson'] as Map?)?['startsAt'] != null ? dateText((o['lesson'] as Map)['startsAt'], withTime: true) : won(o['amountKrw'] as num?)}',
                            style: const TextStyle(fontSize: 13.5)),
                      ),
                      const Icon(Icons.chevron_right, color: Palette.mute),
                    ]),
                  ),
              if (totals != null) ...[
                SectionHeader('정산',
                    trailing: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProSettleScreen())), child: const Text('정산 내역 · 계좌'))),
                KeyValues([
                  ('지급 예정', won(totals['pendingKrw'] as num?)),
                  ('지급 대상', won(((totals['payableKrw'] as num?) ?? 0) + ((totals['processingKrw'] as num?) ?? 0))),
                  ('지급 완료', won(totals['paidKrw'] as num?)),
                ]),
              ],
            ]),
          );
        },
      ),
    );
  }

  Widget _kpi(String label, int n) => Expanded(
        child: Container(
          margin: const EdgeInsets.only(right: 8),
          padding: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(Radii.card)),
          child: Column(children: [
            Text('$n', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            const SizedBox(height: 2),
            Text(label, style: const TextStyle(fontSize: 12, color: Palette.sub)),
          ]),
        ),
      );
}

/// 선생님 '요청' 탭 — 할 일 · 대기 · 완료
class ProRequestsScreen extends StatelessWidget {
  const ProRequestsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('받은 요청'), centerTitle: false),
        body: OrderList(
          role: 'expert',
          kind: 'crit',
          empty: '여기에는 요청이 없어요',
          tabs: [
            ('할 일', (o) => ['submitted', 'in_review'].contains(o['status']) || ['waiting', 'resent'].contains((o['fixRequest'] as Map?)?['status'])),
            ('대기', (o) => ['waiting_submission', 'revision_requested', 'paid', 'pending_payment'].contains(o['status'])),
            ('완료', (o) => ['feedback_completed', 'completed', 'cancelled', 'refunded'].contains(o['status'])),
          ],
        ),
      );
}

/// 선생님 '레슨' 탭 — 받은 레슨 요청 · 예정 · 지난 레슨, 가능 시간 설정
class ProLessonsScreen extends StatelessWidget {
  const ProLessonsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('레슨'), centerTitle: false, actions: [
          TextButton.icon(
            onPressed: () => push(context, const AvailabilityScreen()),
            icon: const Icon(Icons.schedule, size: 18),
            label: const Text('가능 시간'),
          ),
        ]),
        body: OrderList(
          role: 'expert',
          kind: 'lesson',
          empty: '여기에는 레슨이 없어요',
          tabs: [
            ('예약 요청', (o) => ['awaiting_confirmation', 'pending_payment'].contains(o['status'])),
            ('예정', (o) => o['status'] == 'scheduled'),
            ('지난 레슨', (o) => ['completed', 'cancelled', 'refunded', 'rejected', 'expired'].contains(o['status'])),
          ],
        ),
      );
}

/// 레슨 가능 시간(한국 시간) — 요일 × 시간 칸(매주 · 격주), 쉬는 날, 레슨 기간. 서버 PUT /experts/profile/availability
class AvailabilityScreen extends StatefulWidget {
  const AvailabilityScreen({super.key});

  @override
  State<AvailabilityScreen> createState() => _AvailabilityScreenState();
}

class _AvailabilityScreenState extends State<AvailabilityScreen> {
  static const _days = ['일', '월', '화', '수', '목', '금', '토'];
  static final _hours = [for (var h = 6; h <= 23; h++) h];

  /// (요일, 시) → 'weekly' | 'biweekly'
  final Map<(int, int), String> _slots = {};
  final List<String> _offDays = [];
  String? _from;
  String? _until;
  bool _loaded = false;
  Object? _error;
  bool _biweekly = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await Api.availability();
      final a = (r['availability'] as Map?)?.cast<String, dynamic>() ?? const {};
      for (final s in (a['slots'] as List? ?? const []).cast<Map>()) {
        _slots[((s['weekday'] as num).toInt(), (s['hour'] as num).toInt())] = '${s['cycle'] ?? 'weekly'}';
      }
      _offDays.addAll([for (final d in (a['offDays'] as List? ?? const [])) '$d']);
      _from = a['lessonFrom'] as String?;
      _until = a['lessonUntil'] as String?;
      setState(() => _loaded = true);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _save() async {
    await Api.setAvailability({
      'slots': [for (final e in _slots.entries) {'weekday': e.key.$1, 'hour': e.key.$2, 'cycle': e.value}],
      'offDays': _offDays,
      'lessonFrom': _from,
      'lessonUntil': _until,
    });
    if (mounted) toast(context, '레슨 가능 시간을 저장했어요');
  }

  Future<String?> _pickDate(String? cur) async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, initialDate: DateTime.tryParse(cur ?? '') ?? now, firstDate: now.subtract(const Duration(days: 1)), lastDate: now.add(const Duration(days: 365)));
    return d == null ? null : ymd(d);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('레슨 가능 시간')),
      body: _error != null
          ? EmptyState(title: isNotReady(_error) ? '준비 중이에요' : '불러오지 못했어요', body: errorText(_error!))
          : !_loaded
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 30), children: [
                  const Note('한국 시간(KST) 기준 60분 칸이에요. 칸을 누르면 열리고, 다시 누르면 닫혀요. 수강생은 열린 칸 중 빈 시간만 예약할 수 있어요.', top: 0),
                  const SizedBox(height: 10),
                  Row(children: [
                    const Text('새로 여는 칸', style: TextStyle(fontSize: 13)),
                    const SizedBox(width: 10),
                    Segmented(labels: const ['매주', '격주'], index: _biweekly ? 1 : 0, onChanged: (i) => setState(() => _biweekly = i == 1)),
                  ]),
                  const SizedBox(height: 12),
                  Row(children: [
                    const SizedBox(width: 34),
                    for (final d in _days) Expanded(child: Text(d, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, color: Palette.sub))),
                  ]),
                  for (final h in _hours)
                    Row(children: [
                      SizedBox(width: 34, child: Text('$h시', style: const TextStyle(fontSize: 11, color: Palette.mute))),
                      for (var w = 0; w < 7; w++)
                        Expanded(
                          child: GestureDetector(
                            onTap: () => setState(() => _slots.containsKey((w, h)) ? _slots.remove((w, h)) : _slots[(w, h)] = _biweekly ? 'biweekly' : 'weekly'),
                            child: Container(
                              height: 26,
                              margin: const EdgeInsets.all(1.5),
                              decoration: BoxDecoration(
                                color: switch (_slots[(w, h)]) { 'weekly' => Palette.ink, 'biweekly' => Palette.orange, _ => Palette.soft },
                                borderRadius: BorderRadius.circular(4),
                              ),
                            ),
                          ),
                        ),
                    ]),
                  const SizedBox(height: 6),
                  const Row(children: [
                    _Legend(color: Palette.ink, text: '매주'),
                    SizedBox(width: 14),
                    _Legend(color: Palette.orange, text: '격주'),
                  ]),
                  const SectionHeader('레슨 기간 (선택)'),
                  Row(children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          final d = await _pickDate(_from);
                          if (d != null) setState(() => _from = d);
                        },
                        child: Text(_from == null ? '시작일 없음' : '$_from부터'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          final d = await _pickDate(_until);
                          if (d != null) setState(() => _until = d);
                        },
                        child: Text(_until == null ? '끝나는 날 없음' : '$_until까지'),
                      ),
                    ),
                  ]),
                  if (_from != null || _until != null)
                    TextButton(onPressed: () => setState(() => _from = _until = null), child: const Text('기간 지우기')),
                  SectionHeader('쉬는 날',
                      trailing: TextButton(
                        onPressed: () async {
                          final d = await _pickDate(null);
                          if (d != null && !_offDays.contains(d)) setState(() => _offDays..add(d)..sort());
                        },
                        child: const Text('+ 추가'),
                      )),
                  if (_offDays.isEmpty) const Note('쉬는 날이 없어요.', top: 0),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (final d in _offDays) InputChip(label: Text(d), onDeleted: () => setState(() => _offDays.remove(d))),
                  ]),
                ]),
      bottomNavigationBar: _loaded ? BottomCta(child: BusyButton('저장', onPressed: _save)) : null,
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend({required this.color, required this.text});
  final Color color;
  final String text;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 12, height: 12, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 5),
        Text(text, style: const TextStyle(fontSize: 12, color: Palette.sub)),
      ]);
}

/// 정산 — 합계 · 내역 · 정산 계좌(토스페이먼츠 지급대행)
class ProSettleScreen extends StatefulWidget {
  const ProSettleScreen({super.key});

  @override
  State<ProSettleScreen> createState() => _ProSettleScreenState();
}

class _ProSettleScreenState extends State<ProSettleScreen> {
  Key _key = UniqueKey();

  Future<(Json, Json?)> _load() async {
    final r = await Future.wait([Api.settlements(), Api.payoutAccount().then<Json?>((v) => v).catchError((_) => null)]);
    return (r[0]!, r[1]);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('정산'), centerTitle: false),
      body: AsyncView<(Json, Json?)>(
        key: _key,
        load: _load,
        builder: (context, data, reload) {
          final (st, pa) = data;
          final totals = (st['totals'] as Map?)?.cast<String, dynamic>() ?? const {};
          final list = [for (final s in (st['settlements'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
          return RefreshIndicator(
            onRefresh: () async => setState(() => _key = UniqueKey()),
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              const Note('코멘트를 보내거나 레슨을 마치면 수수료를 뺀 금액이 정산돼요. 지급일이 지나면 등록한 계좌로 보내 드려요.', top: 0),
              const SizedBox(height: 12),
              Row(children: [
                _sum('지급 예정', totals['pendingKrw'] as num?),
                _sum('지급 대상', ((totals['payableKrw'] as num?) ?? 0) + ((totals['processingKrw'] as num?) ?? 0)),
                _sum('지급 완료', totals['paidKrw'] as num?),
              ]),
              if (pa != null) _account(pa),
              const SectionHeader('정산 내역'),
              if (list.isEmpty) const EmptyState(compact: true, title: '아직 정산 내역이 없어요', body: '코멘트를 보내면 여기에 쌓여요.'),
              for (final s in list)
                LineCard(
                  onTap: s['orderId'] == null ? null : () => push(context, OrderScreen(orderId: '${s['orderId']}')),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Badge2(settleStatus[s['status']]?.$1 ?? '${s['status']}', tone: settleStatus[s['status']]?.$2 ?? Tone.mute),
                      const SizedBox(width: 6),
                      Badge2(productType[s['productType']] ?? '${s['productType'] ?? ''}'),
                      if (s['isTest'] == true) ...[const SizedBox(width: 6), const Badge2('테스트')],
                      const Spacer(),
                      Text(won(s['netKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                    ]),
                    const SizedBox(height: 6),
                    Text('${s['orderTitle'] ?? '주문'}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                    Text(
                        '금액 ${won(s['grossKrw'] as num?)} · 수수료 ${won(s['feeKrw'] as num?)} · ${s['paidAt'] != null ? '${dateText(s['paidAt'])} 지급' : s['payableAt'] != null ? '${dateText(s['payableAt'])} 지급 예정' : '${dateText(s['confirmedAt'])} 확정'}',
                        style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
            ]),
          );
        },
      ),
    );
  }

  Widget _sum(String label, num? v) => Expanded(
        child: Container(
          margin: const EdgeInsets.only(right: 6),
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
          decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(Radii.card)),
          child: Column(children: [
            Text(label, style: const TextStyle(fontSize: 11.5, color: Palette.sub)),
            const SizedBox(height: 4),
            FittedBox(child: Text(won(v), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700))),
          ]),
        ),
      );

  Widget _account(Json pa) {
    final a = (pa['account'] as Map?)?.cast<String, dynamic>();
    final available = pa['available'] == true;
    final st = a?['status'] == null ? null : sellerStatus[a!['status']];
    final bank = banks.where((b) => b.$1 == a?['bankCode']).firstOrNull?.$2 ?? '${a?['bankCode'] ?? ''}';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionHeader('정산 계좌'),
      if (a != null) ...[
        KeyValues([('계좌', '$bank ${a['accountMasked'] ?? ''} · ${a['holderName'] ?? ''}'), ('상태', st?.$1 ?? '확인 중')]),
        if (st != null && st.$3.isNotEmpty) Note(st.$3),
      ] else
        Note(available ? '정산금을 받을 계좌를 등록해 주세요. 본인 명의 계좌만 받을 수 있어요.' : '정산 계좌 등록은 곧 열려요.', top: 0),
      if (available) ...[
        const SizedBox(height: 10),
        BusyButton(a == null ? '계좌 등록' : '계좌 바꾸기', kind: BtnKind.secondary, onPressed: _editAccount),
      ],
    ]);
  }

  Future<void> _editAccount() async {
    final v = await showFormSheet(context,
        title: '정산 계좌',
        body: '토스페이먼츠 지급대행으로 보내 드려요. 개인 · 개인사업자는 입력한 휴대폰으로 본인인증 문자가 가요.',
        fields: [
          FieldSpec('businessType', '구분', type: FieldType.select, options: businessTypes, value: 'INDIVIDUAL'),
          FieldSpec('bankCode', '은행', type: FieldType.select, options: banks, value: '004'),
          const FieldSpec('accountNumber', '계좌번호(숫자만)', type: FieldType.number, required: true),
          const FieldSpec('holderName', '예금주', required: true),
          const FieldSpec('phone', '휴대폰(숫자만)', type: FieldType.phone, required: true, hint: '01012345678'),
          const FieldSpec('email', '이메일', type: FieldType.email, required: true),
          const FieldSpec('companyName', '상호(사업자만)'),
          const FieldSpec('representativeName', '대표자(사업자만)'),
          const FieldSpec('businessNumber', '사업자등록번호(사업자만, 숫자 10자리)'),
        ],
        ok: '등록');
    if (v == null || !mounted) return;
    String digits(String? x) => (x ?? '').replaceAll(RegExp(r'\D'), '');
    final body = <String, dynamic>{
      'businessType': v['businessType'],
      'bankCode': v['bankCode'],
      'accountNumber': digits(v['accountNumber']),
      'holderName': v['holderName'],
      'phone': digits(v['phone']),
      'email': v['email'],
    };
    if (v['businessType'] != 'INDIVIDUAL') {
      if (v['companyName']!.isEmpty || v['representativeName']!.isEmpty || digits(v['businessNumber']).length != 10) {
        toast(context, '사업자는 상호 · 대표자 · 사업자등록번호를 모두 입력해 주세요.');
        return;
      }
      body['company'] = {'name': v['companyName'], 'representativeName': v['representativeName'], 'businessRegistrationNumber': digits(v['businessNumber'])};
    }
    if (await runAction(context, () => Api.savePayoutAccount(body)) && mounted) {
      toast(context, '정산 계좌를 등록했어요');
      setState(() => _key = UniqueKey());
    }
  }
}
