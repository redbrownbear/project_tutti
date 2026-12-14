import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/widgets.dart';
import '../orders/order_screen.dart';
import '../../core/i18n/i18n.dart';

/// 레슨 시간 응답 → 날짜(yyyy-mm-dd, KST) → [(시작 시각, 예약 가능)]. 두 모양을 받는다:
/// `{days:[{date, slots:[{startsAt|start, available}]}]}` 또는 `{slots:[{startsAt, available}]}`.
Map<String, List<(DateTime, bool)>> parseSlots(Json r) {
  final out = <String, List<(DateTime, bool)>>{};
  void add(Map s, [String? date]) {
    final t = DateTime.tryParse('${s['startsAt'] ?? s['start'] ?? ''}');
    if (t == null) return;
    // 서버 시각(UTC 포함)을 한국 시간 날짜로 묶는다
    final kst = t.toUtc().add(const Duration(hours: 9));
    final key = date ?? ymd(kst);
    (out[key] ??= []).add((t, s['available'] != false));
  }

  for (final d in (r['days'] as List? ?? const []).cast<Map>()) {
    for (final s in (d['slots'] as List? ?? const []).cast<Map>()) {
      add(s, '${d['date']}');
    }
  }
  for (final s in (r['slots'] as List? ?? const []).cast<Map>()) {
    add(s);
  }
  for (final l in out.values) {
    l.sort((a, b) => a.$1.compareTo(b.$1));
  }
  return out;
}

/// 한국 시간 시:분
String kstHm(DateTime t) => hm(t.toUtc().add(const Duration(hours: 9)));

/// 1:1 레슨 예약 — 달력에서 날짜 · 빈 시간을 고르고 예약 요청(선생님 확정 → 결제). 시간은 모두 한국 시간(KST).
class BookingScreen extends StatefulWidget {
  const BookingScreen({super.key, required this.expert, required this.service, required this.mode});
  final Json expert;
  final Json service;
  final String mode;

  @override
  State<BookingScreen> createState() => _BookingScreenState();
}

class _BookingScreenState extends State<BookingScreen> {
  Map<String, List<(DateTime, bool)>>? _slots;
  bool _slotsReady = true;
  Json _policy = const {};
  Object? _error;
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  String? _day;
  DateTime? _at;
  final _note = TextEditingController();

  Json get _opt => ((widget.service['lessonOptions'] as Map?)?[widget.mode] as Map?)?.cast<String, dynamic>() ?? const {};
  int get _duration => (((widget.service['lessonOptions'] as Map?)?['durationMin']) as num?)?.toInt() ?? 60;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final now = DateTime.now();
    try {
      // 서버는 한 번에 62일까지 — 오늘부터 61일 뒤까지
      final r = await Api.lessonSlots('${widget.expert['id']}',
          from: ymd(now), to: ymd(now.add(const Duration(days: 61))), mode: widget.mode, serviceId: '${widget.service['id']}');
      if (!mounted) return;
      setState(() {
        // 가능 시간을 아직 정하지 않은 선생님은 희망 시간을 직접 골라 요청한다
        _slotsReady = r['configured'] != false;
        _slots = parseSlots(r);
        _policy = (r['policy'] as Map?)?.cast<String, dynamic>() ?? const {};
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _slotsReady = !isNotReady(e);
        _error = _slotsReady ? e : null;
      });
    }
  }

  Future<void> _pickManually() async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, initialDate: now.add(const Duration(days: 1)), firstDate: now, lastDate: now.add(const Duration(days: 180)));
    if (d == null || !mounted) return;
    final t = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 19, minute: 0));
    if (t == null) return;
    setState(() => _at = DateTime(d.year, d.month, d.day, t.hour, t.minute));
  }

  Future<void> _submit() async {
    final at = _at!;
    if (!at.isAfter(DateTime.now())) throw ApiException(0, 'past', tr('lesson.future_time'));
    final r = await Api.createLessonOrder('${widget.service['id']}', mode: widget.mode, startsAt: at.toUtc().toIso8601String(), note: _note.text.trim());
    if (!mounted) return;
    final order = (r['order'] as Map).cast<String, dynamic>();
    // 앱 v14 선결제: 결제 대기로 만들어지면 바로 결제창을 연다. 결제 뒤 선생님이 확정한다
    if (order['status'] == 'pending_payment') {
      final pay = await startPayment(context, '${order['id']}');
      if (!mounted) return;
      toast(context, pay?.ok == true ? tr('app.booking.001') : tr('app.booking.002'));
    } else {
      toast(context, tr('teacher.requested'));
    }
    Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => OrderScreen(orderId: '${order['id']}')));
  }

  @override
  Widget build(BuildContext context) {
    final name = '${widget.expert['displayName'] ?? tr('common.teacher')}';
    return Scaffold(
      appBar: AppBar(title: Text(tr('orders.304'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 30), children: [
        Row(children: [
          Avatar(name: name, url: widget.expert['photoUrl'] as String?, size: 44, radius: Radii.card),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('app.booking.003', {'name': name, 'mode': widget.mode == 'online' ? tr('method.online') : tr('method.offline')}), style: const TextStyle(fontWeight: FontWeight.w700)),
              Text(tr('app.booking.004', {'num': won(_opt['priceKrw'] as num?), '_duration': _duration, 'location': _opt['location'] != null ? ' · ${_opt['location']}' : ''}),
                  style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
            ]),
          ),
        ]),
        if (widget.mode == 'online') SoftBox(child: Text(tr('app.booking.005'))),
        SectionHeader(tr('app.booking.006')),
        if (!_slotsReady) ...[
          Note(tr('app.booking.007'), top: 0),
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: _pickManually, icon: const Icon(Icons.event, size: 18), label: Text(_at == null ? tr('app.booking.008') : dateText(_at!.toIso8601String(), withTime: true))),
        ] else if (_error != null)
          EmptyState(compact: true, title: tr('app.booking.009'), body: errorText(_error!), action: OutlinedButton(onPressed: _load, child: Text(tr('common.retry'))))
        else if (_slots == null)
          const Padding(padding: EdgeInsets.all(30), child: Center(child: CircularProgressIndicator(strokeWidth: 2)))
        else ...[
          _calendar(),
          const SizedBox(height: 14),
          if (_day != null) _times(_slots![_day] ?? const []),
        ],
        SectionHeader(tr('app.booking.010')),
        TextField(controller: _note, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(hintText: tr('app.booking.011'))),
        if (_policy['freeCancelHours'] is num)
          Note(tr('app.booking.012', {'_policy': _policy['freeCancelHours']})),
        if (_policy['roomOpenBeforeMin'] is num && widget.mode == 'online')
          Note(tr('app.booking.013', {'_policy': _policy['roomOpenBeforeMin']})),
        Note(tr('app.booking.014')),
      ]),
      bottomNavigationBar: BottomCta(
        note: _at == null ? null : tr('app.booking.015', {'withTime': dateText(_at!.toIso8601String(), withTime: true), '_duration': _duration}),
        child: BusyButton(tr('lesson.send_request'), onPressed: _at == null ? null : _submit),
      ),
    );
  }

  Widget _calendar() {
    final first = DateTime(_month.year, _month.month, 1);
    final days = DateTime(_month.year, _month.month + 1, 0).day;
    final lead = first.weekday % 7; // 일요일 시작
    final today = DateTime.now();
    return Column(children: [
      Row(children: [
        IconButton(
          onPressed: _month.isAfter(DateTime(today.year, today.month)) ? () => setState(() => _month = DateTime(_month.year, _month.month - 1)) : null,
          icon: const Icon(Icons.chevron_left),
        ),
        Expanded(child: Text(tr('app.booking.016', {'year': _month.year, 'month': _month.month}), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700))),
        IconButton(onPressed: () => setState(() => _month = DateTime(_month.year, _month.month + 1)), icon: const Icon(Icons.chevron_right)),
      ]),
      Row(children: [
        for (final w in [tr('app.booking.017'), tr('app.booking.018'), tr('app.booking.019'), tr('app.booking.020'), tr('app.booking.021'), tr('app.booking.022'), tr('app.booking.023')])
          Expanded(child: Text(w, textAlign: TextAlign.center, style: const TextStyle(fontSize: 11.5, color: Palette.mute))),
      ]),
      const SizedBox(height: 6),
      GridView.count(
        crossAxisCount: 7,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        childAspectRatio: 1,
        children: [
          for (var i = 0; i < lead; i++) const SizedBox.shrink(),
          for (var d = 1; d <= days; d++)
            Builder(builder: (context) {
              final key = ymd(DateTime(_month.year, _month.month, d));
              final open = (_slots![key] ?? const []).any((s) => s.$2 && s.$1.isAfter(DateTime.now()));
              final sel = _day == key;
              return GestureDetector(
                onTap: open ? () => setState(() {
                      _day = key;
                      _at = null;
                    }) : null,
                child: Container(
                  margin: const EdgeInsets.all(3),
                  decoration: BoxDecoration(color: sel ? Palette.ink : Colors.transparent, shape: BoxShape.circle),
                  alignment: Alignment.center,
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text('$d', style: TextStyle(fontSize: 13.5, color: sel ? Colors.white : open ? Palette.ink : Palette.faint, fontWeight: open ? FontWeight.w600 : FontWeight.w400)),
                    if (open && !sel) const CircleAvatar(radius: 2, backgroundColor: Palette.orange),
                  ]),
                ),
              );
            }),
        ],
      ),
      if (_slots!.isEmpty) Note(tr('app.booking.024')),
    ]);
  }

  Widget _times(List<(DateTime, bool)> slots) => Wrap(spacing: 8, runSpacing: 8, children: [
        for (final s in slots)
          Builder(builder: (context) {
            final ok = s.$2 && s.$1.isAfter(DateTime.now());
            final sel = _at == s.$1.toLocal();
            return InkWell(
              onTap: ok ? () => setState(() => _at = s.$1.toLocal()) : null,
              child: Container(
                width: 76,
                padding: const EdgeInsets.symmetric(vertical: 10),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: sel ? Palette.ink : Palette.paper,
                  border: Border.all(color: sel ? Palette.ink : Palette.line),
                  borderRadius: BorderRadius.circular(Radii.control),
                ),
                child: Text(kstHm(s.$1),
                    style: TextStyle(
                      fontSize: 13.5,
                      color: sel ? Colors.white : ok ? Palette.ink : Palette.faint,
                      decoration: ok ? null : TextDecoration.lineThrough,
                    )),
              ),
            );
          }),
      ]);
}
