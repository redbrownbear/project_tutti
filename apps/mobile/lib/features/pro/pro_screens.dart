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
import '../../core/i18n/i18n.dart';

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
              Headline(name.isEmpty ? tr('app.pro.001') : tr('app.pro.002', {'name': name})),
              const SizedBox(height: 16),
              Row(children: [
                _kpi(tr('status.submitted.expert'), n('submitted')),
                _kpi(tr('status.in_review.expert'), n('in_review')),
                _kpi(tr('status.feedback_completed.expert'), n('feedback_completed') + n('completed')),
              ]),
              if (intake != null) ...[
                const SizedBox(height: 12),
                SoftBox(
                  color: intake['paused'] == true ? Palette.orangeTint : Palette.soft,
                  child: Row(children: [
                    Badge2(intake['paused'] == true ? tr('app.pro.003') : intake['accepting'] == true ? tr('pro.172') : tr('pro.173'),
                        tone: intake['paused'] == true ? Tone.red : intake['accepting'] == true ? Tone.green : Tone.orange),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(tr('app.pro.005', {'intake': intake['thisWeekCount'] ?? 0, 'intake2': intake['weeklyLimit'] != null ? tr('app.pro.004', {'intake': intake['weeklyLimit']}) : ''}),
                          style: const TextStyle(fontSize: 13, color: Palette.sub)),
                    ),
                  ]),
                ),
              ],
              SectionHeader(tr('pro.002')),
              if (todo.isEmpty) EmptyState(compact: true, title: tr('pro.013')) else for (final o in todo) OrderCard(o, role: 'expert', onChanged: () => setState(() => _key = UniqueKey())),
              SectionHeader(tr('orders.304')),
              if (lq.isEmpty)
                EmptyState(compact: true, title: tr('pro.022'))
              else
                for (final o in lq)
                  LineCard(
                    onTap: () async {
                      await push(context, OrderScreen(orderId: '${o['id']}'));
                      if (mounted) setState(() => _key = UniqueKey());
                    },
                    child: Row(children: [
                      Badge2(o['status'] == 'scheduled' ? tr('status.scheduled.buyer') : tr('status.awaiting_confirmation.expert'), tone: o['status'] == 'scheduled' ? Tone.ink : Tone.orange),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                            '${(o['service'] as Map?)?['title'] ?? tr('nav.pro_lesson_tab')} · ${(o['lesson'] as Map?)?['startsAt'] != null ? dateText((o['lesson'] as Map)['startsAt'], withTime: true) : won(o['amountKrw'] as num?)}',
                            style: const TextStyle(fontSize: 13.5)),
                      ),
                      const Icon(Icons.chevron_right, color: Palette.mute),
                    ]),
                  ),
              if (totals != null) ...[
                SectionHeader(tr('pro.006'),
                    trailing: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProSettleScreen())), child: Text(tr('app.pro.006')))),
                KeyValues([
                  (tr('pro.023'), won(totals['pendingKrw'] as num?)),
                  (tr('pro.024'), won(((totals['payableKrw'] as num?) ?? 0) + ((totals['processingKrw'] as num?) ?? 0))),
                  (tr('my.reward_paid'), won(totals['paidKrw'] as num?)),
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
        appBar: AppBar(title: Text(tr('orders.031')), centerTitle: false),
        body: OrderList(
          role: 'expert',
          kind: 'crit',
          empty: tr('app.pro.007'),
          tabs: [
            (tr('app.pro.008'), (o) => ['submitted', 'in_review'].contains(o['status']) || ['waiting', 'resent'].contains((o['fixRequest'] as Map?)?['status'])),
            (tr('app.pro.009'), (o) => ['waiting_submission', 'revision_requested', 'paid', 'pending_payment'].contains(o['status'])),
            (tr('orders.131'), (o) => ['feedback_completed', 'completed', 'cancelled', 'refunded'].contains(o['status'])),
          ],
        ),
      );
}

/// 선생님 '레슨' 탭 — 받은 레슨 요청 · 예정 · 지난 레슨, 가능 시간 설정
class ProLessonsScreen extends StatelessWidget {
  const ProLessonsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('nav.pro_lesson_tab')), centerTitle: false, actions: [
          TextButton.icon(
            onPressed: () => push(context, const AvailabilityScreen()),
            icon: const Icon(Icons.schedule, size: 18),
            label: Text(tr('app.pro.010')),
          ),
        ]),
        body: OrderList(
          role: 'expert',
          kind: 'lesson',
          empty: tr('app.pro.011'),
          tabs: [
            (tr('status.awaiting_confirmation.expert'), (o) => ['awaiting_confirmation', 'pending_payment'].contains(o['status'])),
            (tr('app.pro.012'), (o) => o['status'] == 'scheduled'),
            (tr('orders.004'), (o) => ['completed', 'cancelled', 'refunded', 'rejected', 'expired'].contains(o['status'])),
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
  static List<String> get _days => [tr('app.pro.013'), tr('app.pro.014'), tr('app.pro.015'), tr('app.pro.016'), tr('app.pro.017'), tr('app.pro.018'), tr('app.pro.019')];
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
    if (mounted) toast(context, tr('app.pro.020'));
  }

  Future<String?> _pickDate(String? cur) async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, initialDate: DateTime.tryParse(cur ?? '') ?? now, firstDate: now.subtract(const Duration(days: 1)), lastDate: now.add(const Duration(days: 365)));
    return d == null ? null : ymd(d);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('pro_lessons.014'))),
      body: _error != null
          ? EmptyState(title: isNotReady(_error) ? tr('app.pro.021') : tr('common.load_failed'), body: errorText(_error!))
          : !_loaded
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 30), children: [
                  Note(tr('app.pro.022'), top: 0),
                  const SizedBox(height: 10),
                  Row(children: [
                    Text(tr('app.pro.023'), style: TextStyle(fontSize: 13)),
                    const SizedBox(width: 10),
                    Segmented(labels: [tr('pro_lessons.053'), tr('pro_lessons.054')], index: _biweekly ? 1 : 0, onChanged: (i) => setState(() => _biweekly = i == 1)),
                  ]),
                  const SizedBox(height: 12),
                  Row(children: [
                    const SizedBox(width: 34),
                    for (final d in _days) Expanded(child: Text(d, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, color: Palette.sub))),
                  ]),
                  for (final h in _hours)
                    Row(children: [
                      SizedBox(width: 34, child: Text(tr('pro_lessons.056', {'h': h}), style: const TextStyle(fontSize: 11, color: Palette.mute))),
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
                  Row(children: [
                    _Legend(color: Palette.ink, text: tr('pro_lessons.053')),
                    SizedBox(width: 14),
                    _Legend(color: Palette.orange, text: tr('pro_lessons.054')),
                  ]),
                  SectionHeader(tr('app.pro.024')),
                  Row(children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          final d = await _pickDate(_from);
                          if (d != null) setState(() => _from = d);
                        },
                        child: Text(_from == null ? tr('app.pro.025') : tr('app.pro.026', {'_from': _from})),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          final d = await _pickDate(_until);
                          if (d != null) setState(() => _until = d);
                        },
                        child: Text(_until == null ? tr('app.pro.027') : tr('app.pro.028', {'_until': _until})),
                      ),
                    ),
                  ]),
                  if (_from != null || _until != null)
                    TextButton(onPressed: () => setState(() => _from = _until = null), child: Text(tr('app.pro.029'))),
                  SectionHeader(tr('pro_lessons.061'),
                      trailing: TextButton(
                        onPressed: () async {
                          final d = await _pickDate(null);
                          if (d != null && !_offDays.contains(d)) setState(() => _offDays..add(d)..sort());
                        },
                        child: Text(tr('profile_v14.059')),
                      )),
                  if (_offDays.isEmpty) Note(tr('app.pro.030'), top: 0),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (final d in _offDays) InputChip(label: Text(d), onDeleted: () => setState(() => _offDays.remove(d))),
                  ]),
                ]),
      bottomNavigationBar: _loaded ? BottomCta(child: BusyButton(tr('common.save'), onPressed: _save)) : null,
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

  Future<(Json, Json?, Json?)> _load() async {
    final r = await Future.wait([
      Api.settlements(),
      Api.payoutAccount().then<Json?>((v) => v).catchError((_) => null),
      Api.selfSettlement().then<Json?>((v) => v).catchError((_) => null),
    ]);
    return (r[0]!, r[1], r[2]);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('pro.006')), centerTitle: false),
      body: AsyncView<(Json, Json?, Json?)>(
        key: _key,
        load: _load,
        builder: (context, data, reload) {
          final (st, pa, self) = data;
          final totals = (st['totals'] as Map?)?.cast<String, dynamic>() ?? const {};
          final list = [for (final s in (st['settlements'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
          return RefreshIndicator(
            onRefresh: () async => setState(() => _key = UniqueKey()),
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Note(tr('app.pro.031'), top: 0),
              const SizedBox(height: 12),
              Row(children: [
                _sum(tr('pro.023'), totals['pendingKrw'] as num?),
                _sum(tr('pro.024'), ((totals['payableKrw'] as num?) ?? 0) + ((totals['processingKrw'] as num?) ?? 0)),
                _sum(tr('my.reward_paid'), totals['paidKrw'] as num?),
              ]),
              if (pa != null) _account(pa),
              if (self != null && self['enabled'] == true) ..._self(self),
              SectionHeader(tr('app.pro.032')),
              if (list.isEmpty) EmptyState(compact: true, title: tr('pro.103'), body: tr('pro.104')),
              for (final s in list)
                LineCard(
                  onTap: s['orderId'] == null ? null : () => push(context, OrderScreen(orderId: '${s['orderId']}')),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Badge2(settleStatus[s['status']]?.$1 ?? '${s['status']}', tone: settleStatus[s['status']]?.$2 ?? Tone.mute),
                      const SizedBox(width: 6),
                      Badge2(productType[s['productType']] ?? '${s['productType'] ?? ''}'),
                      if (s['isTest'] == true) ...[const SizedBox(width: 6), Badge2(tr('pro.096'))],
                      const Spacer(),
                      Text(won(s['netKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                    ]),
                    const SizedBox(height: 6),
                    Text('${s['orderTitle'] ?? tr('pro.095')}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                    Text(
                        tr('app.pro.036', {'num': won(s['grossKrw'] as num?), 'num2': won(s['feeKrw'] as num?), 's': s['paidAt'] != null ? tr('app.pro.033', {'s': dateText(s['paidAt'])}) : s['payableAt'] != null ? tr('app.pro.034', {'s': dateText(s['payableAt'])}) : tr('app.pro.035', {'s': dateText(s['confirmedAt'])})}),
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
      SectionHeader(tr('pro.145')),
      if (a != null) ...[
        KeyValues([(tr('pro.140'), '$bank ${a['accountMasked'] ?? ''} · ${a['holderName'] ?? ''}'), (tr('pro.043'), st?.$1 ?? tr('pro.139'))]),
        if (st != null && st.$3.isNotEmpty) Note(st.$3),
      ] else
        Note(available ? tr('pro.141') : tr('pro.142'), top: 0),
      if (available) ...[
        const SizedBox(height: 10),
        BusyButton(a == null ? tr('pro.144') : tr('pro.143'), kind: BtnKind.secondary, onPressed: pa['provider'] == 'payple'
                ? _editPaypleAccount
                : pa['provider'] == 'bank'
                    ? _editBankAccount
                    : _editAccount),
      ],
    ]);
  }

  /// 자체 정산: 세무 정보(소득 구분 · 실명 · 원천징수 동의)와 지급 내역(원천세 · 차감 포함)
  List<Widget> _self(Json self) {
    final tp = (self['taxProfile'] as Map?)?.cast<String, dynamic>();
    final payouts = [for (final p in (self['payouts'] as List? ?? const [])) (p as Map).cast<String, dynamic>()];
    num open = 0;
    for (final a in (self['adjustments'] as List? ?? const [])) {
      final m = (a as Map).cast<String, dynamic>();
      if (m['status'] == 'open') open += (m['amountKrw'] as num?) ?? 0;
    }
    return [
      SectionHeader(tr('pro.self_tax_title')),
      if (tp != null)
        KeyValues([
          (tr('pro.self_income_type'), tr(tp['incomeType'] == 'business' ? 'pro.self_income_business' : 'pro.self_income_other')),
          (tr('pro.self_legal_name'), '${tp['legalName'] ?? ''}'),
        ])
      else
        Note(tr('pro.self_tax_none'), top: 0),
      const SizedBox(height: 10),
      BusyButton(tp == null ? tr('pro.self_tax_register') : tr('pro.self_tax_edit'), kind: BtnKind.secondary, onPressed: () => _editTax(tp)),
      SectionHeader(tr('pro.self_payouts')),
      if (open < 0) Note(tr('pro.self_open_adjust', {'amount': won(-open)}), top: 0),
      if (payouts.isEmpty) Note(tr('pro.self_no_payouts'), top: 0),
      for (final p in payouts)
        LineCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Badge2(selfPayoutStatus[p['status']]?.$1 ?? '${p['status']}', tone: selfPayoutStatus[p['status']]?.$2 ?? Tone.mute),
              const Spacer(),
              Text(won(p['amountKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
            const SizedBox(height: 6),
            Text(
                '${dateText(p['completedAt'] ?? p['createdAt'])} · ${tr('pro.self_gross')} ${won(p['grossKrw'] as num?)}'
                '${(p['adjustmentKrw'] as num? ?? 0) != 0 ? ' · ${tr('pro.self_deduction')} ${won(p['adjustmentKrw'] as num?)}' : ''}'
                ' · ${tr('pro.self_withholding')} ${won(((p['withholdingIncomeKrw'] as num?) ?? 0) + ((p['withholdingLocalKrw'] as num?) ?? 0))}',
                style: const TextStyle(fontSize: 12, color: Palette.mute)),
          ]),
        ),
    ];
  }

  Future<void> _editTax(Json? tp) async {
    final v = await showFormSheet(context,
        title: tr('pro.self_tax_title'),
        body: tr('pro.self_tax_body'),
        fields: [
          FieldSpec('incomeType', tr('pro.self_income_type'),
              type: FieldType.select,
              options: [('business', tr('pro.self_income_business')), ('other', tr('pro.self_income_other'))],
              value: '${tp?['incomeType'] ?? 'business'}'),
          FieldSpec('legalName', tr('pro.self_legal_name'), required: true, value: tp?['legalName'] as String?),
          FieldSpec('consent', tr('pro.self_consent'), type: FieldType.select, options: [('', '-'), ('yes', tr('pro.self_consent'))], value: ''),
        ],
        ok: tr('pro.156'));
    if (v == null || !mounted) return;
    if (v['consent'] != 'yes') {
      toast(context, tr('pro.self_consent_required'));
      return;
    }
    final body = <String, dynamic>{'incomeType': v['incomeType'], 'legalName': (v['legalName'] ?? '').trim(), 'consent': true};
    if (await runAction(context, () => Api.saveTaxProfile(body)) && mounted) {
      toast(context, tr('pro.158'));
      setState(() => _key = UniqueKey());
    }
  }

  /// 자체 정산: 은행 · 계좌번호 · 예금주(관리자가 지급 승인 때 세무 정보의 실명과 함께 확인)
  Future<void> _editBankAccount() async {
    final v = await showFormSheet(context,
        title: tr('pro.145'),
        body: tr('pro.self_bank_body'),
        fields: [
          FieldSpec('bankCode', tr('pro.148'), type: FieldType.select, options: banks, value: '004'),
          FieldSpec('accountNumber', tr('pro.149'), type: FieldType.number, required: true),
          FieldSpec('holderName', tr('pro.150'), required: true),
        ],
        ok: tr('pro.156'));
    if (v == null || !mounted) return;
    final body = <String, dynamic>{
      'bankCode': v['bankCode'],
      'accountNumber': (v['accountNumber'] ?? '').replaceAll(RegExp(r'\D'), ''),
      'holderName': (v['holderName'] ?? '').trim(),
    };
    if (await runAction(context, () => Api.savePayoutAccount(body)) && mounted) {
      toast(context, tr('pro.158'));
      setState(() => _key = UniqueKey());
    }
  }

  /// 페이플: 은행 · 계좌번호 · 예금주 · 생년월일(법인은 사업자번호)로 실명조회
  Future<void> _editPaypleAccount() async {
    final v = await showFormSheet(context,
        title: tr('pro.145'),
        body: tr('pro.payple_body'),
        fields: [
          FieldSpec('businessType', tr('pro.147'), type: FieldType.select, options: businessTypes, value: 'INDIVIDUAL'),
          FieldSpec('bankCode', tr('pro.148'), type: FieldType.select, options: banks, value: '004'),
          FieldSpec('accountNumber', tr('pro.149'), type: FieldType.number, required: true),
          FieldSpec('holderName', tr('pro.150'), required: true),
          FieldSpec('holderInfo', tr('pro.payple_holder_info'), type: FieldType.number, required: true),
          FieldSpec('companyName', tr('pro.payple_company')),
        ],
        ok: tr('pro.156'));
    if (v == null || !mounted) return;
    String digits(String? x) => (x ?? '').replaceAll(RegExp(r'\D'), '');
    final info = digits(v['holderInfo']);
    if (info.length != (v['businessType'] == 'CORPORATE' ? 10 : 6)) {
      toast(context, tr('pro.payple_info_invalid'));
      return;
    }
    final body = <String, dynamic>{
      'businessType': v['businessType'],
      'bankCode': v['bankCode'],
      'accountNumber': digits(v['accountNumber']),
      'holderName': v['holderName'],
      'holderInfo': info,
      if (v['businessType'] == 'CORPORATE' && (v['companyName'] ?? '').isNotEmpty) 'companyName': v['companyName'],
    };
    if (await runAction(context, () => Api.savePayoutAccount(body)) && mounted) {
      toast(context, tr('pro.158'));
      setState(() => _key = UniqueKey());
    }
  }

  Future<void> _editAccount() async {
    final v = await showFormSheet(context,
        title: tr('pro.145'),
        body: tr('app.pro.037'),
        fields: [
          FieldSpec('businessType', tr('pro.147'), type: FieldType.select, options: businessTypes, value: 'INDIVIDUAL'),
          FieldSpec('bankCode', tr('pro.148'), type: FieldType.select, options: banks, value: '004'),
          FieldSpec('accountNumber', tr('pro.149'), type: FieldType.number, required: true),
          FieldSpec('holderName', tr('pro.150'), required: true),
          FieldSpec('phone', tr('app.pro.038'), type: FieldType.phone, required: true, hint: '01012345678'),
          FieldSpec('email', tr('footer.biz_email'), type: FieldType.email, required: true),
          FieldSpec('companyName', tr('pro.153')),
          FieldSpec('representativeName', tr('pro.154')),
          FieldSpec('businessNumber', tr('pro.155')),
        ],
        ok: tr('pro.156'));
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
        toast(context, tr('pro.157'));
        return;
      }
      body['company'] = {'name': v['companyName'], 'representativeName': v['representativeName'], 'businessRegistrationNumber': digits(v['businessNumber'])};
    }
    if (await runAction(context, () => Api.savePayoutAccount(body)) && mounted) {
      toast(context, tr('pro.158'));
      setState(() => _key = UniqueKey());
    }
  }
}
