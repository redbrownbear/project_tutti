import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../chat/chat_screen.dart';
import '../lesson/lesson_room_screen.dart';
import '../my/my_sub_screens.dart';
import '../notes/note_screen.dart';
import '../pay/pay_screens.dart';
import '../request/request_screen.dart';
import '../request/submit_screen.dart';
import 'result_screen.dart';
import 'review_sheet.dart';
import '../../core/i18n/i18n.dart';

/// 주문 상세 — 수강생 · 선생님 모두 쓴다(서버가 myRole을 알려 준다). 할 수 있는 일은 상태에 따라 버튼으로.
class OrderScreen extends StatefulWidget {
  const OrderScreen({super.key, required this.orderId});
  final String orderId;

  @override
  State<OrderScreen> createState() => _OrderScreenState();
}

class _OrderScreenState extends State<OrderScreen> {
  final _view = GlobalKey<AsyncViewState<(Json, List<Json>)>>();

  Future<(Json, List<Json>)> _load() async {
    final o = ((await Api.order(widget.orderId))['order'] as Map).cast<String, dynamic>();
    final kind = (o['service'] as Map?)?['kind'];
    // 코멘트는 결제 전에 영상을 먼저 올린다(그래서 결제 대기에서도 올린 자료를 읽는다)
    final noSubs = ['paid', 'waiting_submission'].contains(o['status']) || kind == 'lesson' || kind == 'note';
    final subs = noSubs
        ? <Json>[]
        : [for (final s in ((await Api.submissions(widget.orderId))['submissions'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
    return (o, subs);
  }

  void _reload() => _view.currentState?.reload();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('app.order.001'))),
      body: AsyncView<(Json, List<Json>)>(key: _view, load: _load, builder: (context, d, _) => _body(d.$1, d.$2)),
    );
  }

  Widget _body(Json o, List<Json> subs) {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final role = '${o['myRole'] ?? 'buyer'}';
    final kind = s['kind'];
    final steps = kind == 'lesson' ? lessonSteps : kind == 'note' ? noteSteps : critSteps;
    final idx = stepIndex(steps, displayStatus(o));
    final lesson = (o['lesson'] as Map?)?.cast<String, dynamic>();
    return RefreshIndicator(
      onRefresh: () async => _reload(),
      child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 48), children: [
        Row(children: [
          OrderStatusBadge(displayStatus(o), role: role),
          const Spacer(),
          if (role == 'expert' && ['submitted', 'in_review'].contains(o['status']) && dDay(o['dueAt']) != null)
            Text('${o['status'] == 'submitted' ? tr('orders.065') : tr('orders.066')} ${dDay(o['dueAt'])} · ${dateText(o['dueAt'], withTime: true)}', style: const TextStyle(fontSize: 12, color: Palette.danger)),
        ]),
        const SizedBox(height: 10),
        Headline('${s['title'] ?? tr('method.comment')}',
            lead: tr('app.order.003', {'s': role == 'expert' ? tr('orders.008') : tr('app.order.002', {'s': s['expertDisplayName'] ?? ''}), 'Map': trData((s['category'] as Map?)?['name']), 'o': dateText(o['createdAt'])})),
        if (o['status'] == 'cancelled') SoftBox(child: Text(tr('orders.033'))),
        SectionHeader(tr('orders.069')),
        StepsBar(labels: [for (final x in steps) x.$1], current: idx),
        ..._statusGuide(o, role),
        if (lesson != null) ..._lessonInfo(lesson, o),
        if (kind == 'note') ...[
          SectionHeader(tr('orders.046')),
          ['paid', 'completed'].contains(o['status'])
              ? OutlinedButton(onPressed: () => push(context, NoteScreen(noteId: '${o['noteId']}')), child: Text(tr('orders.044')))
              : Note(tr('orders.045'), top: 0),
        ],
        if (kind != 'lesson' && kind != 'note') ...[
          SectionHeader(tr('app.order.004', {'s': mediaType[s['mediaType']] ?? ''})),
          if (subs.isEmpty)
            Note(o['status'] == 'waiting_submission' ? tr('lesson.no_materials') : o['status'] == 'pending_payment' ? tr('orders.055') : tr('orders.056'), top: 0)
          else
            for (final x in subs)
              LineCard(
                onTap: () async {
                  await push(context, ResultScreen(submissionId: '${x['id']}'));
                  _reload();
                },
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(tr('app.order.005', {'x': x['seq'], 'Map': mediaType[(x['media'] as Map?)?['fileType']] ?? ''}), style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text('${x['youtube'] != null ? tr('submit.youtube_link') : bytesText((x['media'] as Map?)?['fileSize'] as num?)} · ${dateText(x['createdAt'], withTime: true)}'
                          '${(x['media'] as Map?)?['expired'] == true ? tr('orders.048') : ''}',
                          style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    ]),
                  ),
                  const Icon(Icons.chevron_right, color: Palette.mute),
                ]),
              ),
        ],
        ..._fixCard(o, role),
        ..._followUp(o, role),
        SectionHeader(tr('app.order.006')),
        KeyValues([
          (tr('orders.071'), '${o['id']}'.substring(0, 8)),
          ...lengthRows(o),
          (tr('request.pay_amount'), won(o['amountKrw'] as num?)),
          if (o['paidAt'] != null) (tr('step.paid'), dateText(o['paidAt'], withTime: true)),
        ]),
        const SizedBox(height: 18),
        ..._actions(o, subs, role),
        if ((o['history'] as List?)?.isNotEmpty ?? false) ...[
          SectionHeader(tr('orders.070')),
          for (final h in [...(o['history'] as List)].reversed.cast<Map>())
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Padding(padding: EdgeInsets.only(top: 6, right: 10), child: CircleAvatar(radius: 3, backgroundColor: Palette.line)),
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: statusOf(h['to'] as String?).of(role), style: const TextStyle(fontWeight: FontWeight.w600)),
                    TextSpan(
                        text: '  ${dateText(h['at'], withTime: true)}${h['byMe'] == true ? tr('orders.058') : ''}${h['reason'] != null ? ' · ${h['reason']}' : ''}',
                        style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ])),
                ),
              ]),
            ),
        ],
        const SizedBox(height: 10),
        if (role == 'buyer')
          TextButton(
            onPressed: () => askInquiry(context, orderId: '${o['id']}', title: tr('app.order.007', {'s': s['title'] ?? ''})),
            style: TextButton.styleFrom(foregroundColor: Palette.sub),
            child: Text(tr('app.order.008')),
          ),
      ]),
    );
  }

  List<Widget> _statusGuide(Json o, String role) {
    final st = o['status'];
    String? text;
    var hl = false;
    final accept = awaitingAccept(o);
    final by = dateText((o['lesson'] as Map?)?['respondBy'], withTime: true);
    if (accept) {
      text = role == 'buyer'
          ? tr('app.order.009', {'by': by})
          : tr('app.order.010', {'by': by});
      return [LineCard(highlight: role == 'expert', child: Text(text, style: const TextStyle(fontSize: 13.5, height: 1.55)))];
    }
    if (role == 'buyer') {
      text = switch (st) {
        'pending_payment' => tr('app.order.011'),
        'waiting_submission' => tr('app.order.012'),
        'submitted' => tr('app.order.013'),
        'in_review' => tr('orders.217'),
        'revision_requested' => tr('app.order.014', {'o': _fixReason(o)}),
        'feedback_completed' => tr('app.order.015'),
        'awaiting_confirmation' => tr('orders.323'),
        'refunded' when o['noResponse'] == 'accept' => tr('app.order.016'),
        'refunded' when o['noResponse'] == 'deliver' => tr('app.order.017'),
        _ => null,
      };
      hl = st == 'revision_requested' || st == 'feedback_completed';
    } else {
      text = switch (st) {
        'submitted' => tr('app.order.018'),
        'in_review' => tr('app.order.019'),
        'revision_requested' => tr('app.order.020'),
        'awaiting_confirmation' => tr('app.order.021'),
        _ => null,
      };
    }
    if (text == null) return const [];
    return [LineCard(highlight: hl, child: Text(text, style: const TextStyle(fontSize: 13.5, height: 1.55)))];
  }

  String _fixReason(Json o) =>
      '${[...(o['history'] as List? ?? const [])].reversed.cast<Map>().where((h) => h['to'] == 'revision_requested').firstOrNull?['reason'] ?? ''}';

  List<Widget> _lessonInfo(Json l, Json o) => [
        SectionHeader(tr('orders.304')),
        KeyValues([
          (tr('chat.mode'), l['mode'] == 'offline' ? tr('method.offline') : tr('app.order.022')),
          (tr('teacher.rule_time_k'), tr('app.order.023', {'withTime': dateText(l['startsAt'], withTime: true), 'l': l['durationMin'] ?? ''})),
          if (l['location'] != null) (tr('teacher.rule_place_k'), '${l['location']}'),
          if (l['respondBy'] != null && (o['status'] == 'awaiting_confirmation' || awaitingAccept(o))) (awaitingAccept(o) ? tr('orders.065') : tr('orders.285'), dateText(l['respondBy'], withTime: true)),
          if (l['rejectReason'] != null) (tr('orders.292'), '${l['rejectReason']}'),
        ]),
        if (l['buyerNote'] != null) SoftBox(child: Text('${l['buyerNote']}')),
        if (l['freeCancelUntil'] != null && o['status'] != 'cancelled') Note(tr('app.order.024', {'withTime': dateText(l['freeCancelUntil'], withTime: true)})),
        if (l['cancelReasonText'] != null) Note(tr('app.order.025', {'l': l['cancelReasonText']})),
        ..._openChange(l, o),
        Note(tr('lesson.kst_note')),
      ];

  /// 코멘트 보완 요청(수강생 → 선생님) 진행 — 기한 · 횟수는 서버 정책값
  List<Widget> _fixCard(Json o, String role) {
    final f = (o['fixRequest'] as Map?)?.cast<String, dynamic>();
    if (f == null) return const [];
    final id = '${o['id']}';
    final reason = fixReasons.where((r) => r.$1 == f['reasonCode']).firstOrNull?.$2 ?? '${f['reasonCode']}';
    final statusText = {
      'waiting': tr('orders.256'),
      'resent': tr('app.order.026'),
      'replied': tr('app.order.027'),
      'escalated': tr('app.order.028'),
      'closed': tr('app.order.029'),
    };
    final open = f['status'] == 'waiting' || f['status'] == 'resent';
    return [
      SectionHeader(tr('orders.103')),
      LineCard(
        highlight: role == 'expert' && open,
        margin: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(reason, style: const TextStyle(fontWeight: FontWeight.w700))),
            Badge2(statusText[f['status']] ?? '${f['status']}', tone: open ? Tone.orange : Tone.mute),
          ]),
          if (f['body'] != null) Note('${f['body']}', top: 6),
          if (open && f['respondBy'] != null) Note(tr('app.order.030', {'withTime': dateText(f['respondBy'], withTime: true)}), top: 4),
          if (f['replyBody'] != null) SoftBox(child: Text(tr('app.order.031', {'f': f['replyBody']}), style: const TextStyle(height: 1.55))),
          if (f['closedNote'] != null) Note('${f['closedNote']}'),
          if (role == 'expert' && open) ...[
            const SizedBox(height: 10),
            BusyButton(tr('app.order.032'), onPressed: () async {
              final v = await showFormSheet(context,
                  title: tr('app.order.033'),
                  body: tr('app.order.034'),
                  fields: [FieldSpec('body', tr('app.order.035'), type: FieldType.textarea, required: true, maxLength: 2000)],
                  ok: tr('lesson.send'));
              if (v == null) return;
              await _do(() => Api.fixRequestReply(id, v['body']!), tr('app.order.036'));
            }),
          ],
          if (role == 'buyer' && f['status'] == 'replied') ...[
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: BusyButton(tr('orders.119'), kind: BtnKind.secondary, onPressed: () => _do(() => Api.fixRequestResend(id), tr('app.order.037')))),
              const SizedBox(width: 8),
              Expanded(
                child: BusyButton(tr('orders.108'), kind: BtnKind.secondary, onPressed: () async {
                  final v = await showFormSheet(context,
                      title: tr('orders.108'), fields: [FieldSpec('note', tr('lesson.message_optional'), type: FieldType.textarea, maxLength: 1000)], ok: tr('app.order.038'));
                  if (v == null) return;
                  await _do(() => Api.fixRequestEscalate(id, v['note']), tr('app.order.039'));
                }),
              ),
            ]),
          ],
        ]),
      ),
    ];
  }

  /// 열린 시간 변경 요청(부탁 · 제안) — 상대가 보낸 것이면 받아들이기 · 거절
  List<Widget> _openChange(Json l, Json o) {
    final req = (l['changeRequests'] as List? ?? const []).cast<Map>().where((r) => r['status'] == 'open').lastOrNull;
    if (req == null) return const [];
    final role = '${o['myRole'] ?? 'buyer'}';
    final mine = req['requestedBy'] == role;
    final who = req['requestedBy'] == 'expert' ? tr('common.teacher') : tr('common.student');
    final id = '${o['id']}';
    return [
      LineCard(
        highlight: !mine,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(tr('app.order.042', {'who': who, 'req': req['requestedBy'] == 'expert' ? tr('app.order.040') : tr('app.order.041')}), style: const TextStyle(fontWeight: FontWeight.w700)),
          if (req['proposedStartsAt'] != null) Note(tr('app.order.043', {'withTime': dateText(req['proposedStartsAt'], withTime: true)}), top: 4),
          if (req['message'] != null) Note('${req['message']}', top: 4),
          if (req['respondBy'] != null) Note(tr('app.order.044', {'withTime': dateText(req['respondBy'], withTime: true)}), top: 4),
          if (mine)
            Note(tr('app.order.045'))
          else ...[
            const SizedBox(height: 10),
            Row(children: [
              Expanded(
                child: BusyButton(tr('orders.152'), kind: BtnKind.secondary, onPressed: () => _do(() => Api.respondLessonChange(id, accept: false), tr('app.order.046'))),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: BusyButton(tr('chat.accept'), onPressed: () async {
                  String? at;
                  if (req['proposedStartsAt'] == null) {
                    // 시간 없이 온 부탁이면 내가 새 시간을 고른다
                    final picked = await _pickDateTime(parseTime(l['startsAt']));
                    if (picked == null) return;
                    at = picked.toUtc().toIso8601String();
                  }
                  await _do(() => Api.respondLessonChange(id, accept: true, startsAt: at), tr('orders.150'));
                }),
              ),
            ]),
          ],
        ]),
      ),
    ];
  }

  Future<DateTime?> _pickDateTime(DateTime? from) async {
    final start = from ?? DateTime.now().add(const Duration(days: 1));
    final date = await showDatePicker(
        context: context, initialDate: start.isBefore(DateTime.now()) ? DateTime.now() : start, firstDate: DateTime.now(), lastDate: DateTime.now().add(const Duration(days: 180)));
    if (date == null || !mounted) return null;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(start));
    if (time == null) return null;
    return DateTime(date.year, date.month, date.day, time.hour, time.minute);
  }

  List<Widget> _followUp(Json o, String role) {
    final q = (o['question'] as Map?)?.cast<String, dynamic>();
    final r = (o['review'] as Map?)?.cast<String, dynamic>();
    return [
      if (q != null) ...[
        SectionHeader(tr('teacher.rule_followup_k')),
        Text('Q. ${q['question']}', style: const TextStyle(fontWeight: FontWeight.w600)),
        Note(dateText(q['askedAt'], withTime: true), top: 2),
        if (q['answer'] != null) ...[
          const SizedBox(height: 10),
          Text('A. ${q['answer']}', style: const TextStyle(height: 1.6)),
          if (q['answerFileId'] != null)
            TextButton(onPressed: () => openMedia(context, '${q['answerFileId']}'), child: Text(tr('orders.274'))),
        ] else
          Note(role == 'expert' ? tr('orders.275') : tr('orders.276')),
      ],
      if (r != null) ...[
        SectionHeader(role == 'expert' ? tr('orders.278') : tr('orders.279')),
        Text('${'★' * (r['stars'] as num).toInt()}${'☆' * (5 - (r['stars'] as num).toInt())}', style: const TextStyle(color: Palette.orange, fontSize: 16)),
        if ((r['tags'] as List?)?.isNotEmpty ?? false)
          Padding(padding: const EdgeInsets.only(top: 6), child: Wrap(spacing: 6, runSpacing: 6, children: [for (final t in r['tags'] as List) Badge2('$t')])),
        if (r['body'] != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${r['body']}', style: const TextStyle(height: 1.6))),
      ],
    ];
  }

  Future<void> _do(Future<void> Function() f, String done) async {
    await f();
    if (!mounted) return;
    toast(context, done);
    _reload();
  }

  List<Widget> _actions(Json o, List<Json> subs, String role) {
    final id = '${o['id']}';
    final st = o['status'];
    final kind = (o['service'] as Map?)?['kind'];
    // 영상 없이 먼저 결제하는 코멘트(정책 crit_upload_before_pay=false로 만든 주문)
    final payFirst = (o['service'] as Map?)?['payBeforeUpload'] == true;
    final latest = subs.isEmpty ? null : subs.last;
    Widget gap(Widget w) => Padding(padding: const EdgeInsets.only(bottom: 8), child: w);
    final viewBtn = latest == null
        ? null
        : gap(BusyButton(role == 'expert' ? tr('orders.196') : tr('orders.199'), kind: role == 'expert' && st == 'in_review' ? BtnKind.primary : BtnKind.secondary, onPressed: () async {
            await push(context, ResultScreen(submissionId: '${latest['id']}'));
            _reload();
          }));

    if (kind == 'lesson') return _lessonActions(o, role).map(gap).toList();

    if (role == 'expert') {
      return [
        if (st == 'submitted') ...[
          gap(BusyButton(tr('orders.080'), onPressed: () => _do(() => Api.startReview(id), tr('orders.081')))),
          Padding(padding: EdgeInsets.only(bottom: 8), child: Note(tr('app.order.047'))),
        ],
        if (st == 'in_review') ...[
          ?viewBtn,
          gap(BusyButton(tr('orders.083'), kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: tr('orders.083'), body: tr('app.order.048'), ok: tr('lesson.send'))) return;
            await _do(() => Api.finishReview(id), tr('orders.086'));
          })),
          gap(BusyButton(tr('status.revision_requested.buyer'), kind: BtnKind.secondary, onPressed: () => _revision(id))),
        ],
        if (st == 'submitted' || st == 'in_review')
          gap(BusyButton(tr('app.order.049'), kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: tr('orders.099'), body: tr('app.order.050'), ok: tr('orders.101'))) return;
            await _do(() => Api.extendDeadline(id), tr('orders.102'));
          })),
        if (o['question'] != null && (o['question'] as Map)['answer'] == null) ...[
          ?viewBtn,
          gap(BusyButton(tr('orders.163'), onPressed: () => _answer(o))),
        ],
        if (!['submitted', 'in_review'].contains(st) && !(o['question'] != null && (o['question'] as Map)['answer'] == null)) ?viewBtn,
      ];
    }

    final askBtn = o['question'] == null
        ? gap(BusyButton(tr('orders.159'), kind: BtnKind.secondary, onPressed: () async {
            final v = await showFormSheet(context,
                title: tr('orders.159'),
                body: tr('orders.160'),
                fields: [FieldSpec('q', tr('orders.161'), type: FieldType.textarea, required: true, maxLength: 1000)],
                ok: tr('lesson.send'));
            if (v == null) return;
            await _do(() => Api.askFollowUp(id, v['q']!), tr('orders.162'));
          }))
        : null;
    return switch (st) {
      // 코멘트는 영상을 먼저 올려야 금액이 정해진다
      'pending_payment' when kind != 'lesson' && kind != 'note' && !payFirst && subs.isEmpty => [
          gap(BusyButton(tr('app.order.051', {'Map': mediaType[(o['service'] as Map?)?['mediaType']] ?? tr('request.material')}), onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          Note(tr('orders.207')),
          gap(BusyButton(tr('submit.pay_no_video', {'amount': won(o['amountKrw'] as num?)}), kind: BtnKind.secondary, onPressed: () async {
            await push(context, PayScreen(orderId: id));
            _reload();
          })),
          Note(tr('submit.pay_no_video_note')),
          gap(BusyButton(tr('orders.073'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('orders.073'), tr('orders.074')))),
        ],
      'pending_payment' when kind != 'lesson' && kind != 'note' && !payFirst => [
          gap(BusyButton(tr('app.order.052', {'num': won(o['amountKrw'] as num?)}), onPressed: () async {
            await push(context, PayScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton(tr('app.order.053'), kind: BtnKind.secondary, onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton(tr('orders.073'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('orders.073'), tr('orders.074')))),
        ],
      'pending_payment' => [
          gap(BusyButton(tr('app.order.052', {'num': won(o['amountKrw'] as num?)}), onPressed: () async {
            await push(context, PayScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton(tr('orders.073'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('orders.073'), tr('orders.074')))),
        ],
      'waiting_submission' => [
          gap(BusyButton(tr('orders.211'), onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton(tr('orders.181'), kind: BtnKind.secondary, onPressed: () => _cancel(id, tr('orders.181'), tr('app.order.054', {'num': won(o['amountKrw'] as num?)})))),
        ],
      'revision_requested' => [
          gap(BusyButton(tr('orders.215'), onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          ?viewBtn,
        ],
      'submitted' => [
          ?viewBtn,
          gap(BusyButton(tr('orders.181'), kind: BtnKind.secondary, onPressed: () => _cancel(id, tr('orders.181'), tr('app.order.055', {'num': won(o['amountKrw'] as num?)})))),
        ],
      'feedback_completed' => [
          ?viewBtn,
          gap(BusyButton(tr('chat.confirm'), onPressed: () async {
            if (!await confirmDialog(context, title: tr('chat.confirm'), body: tr('orders.088'), ok: tr('step.confirmed'))) return;
            await _do(() => Api.completeOrder(id), tr('orders.090'));
          })),
          ?askBtn,
          if (o['fixRequest'] == null) gap(BusyButton(tr('orders.103'), kind: BtnKind.secondary, onPressed: () => _fixRequest(id))),
          gap(BusyButton(tr('app.order.056'), kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: tr('orders.176'),
                body: tr('orders.177'),
                fields: [FieldSpec('reason', tr('orders.178'), type: FieldType.textarea, required: true)],
                ok: tr('orders.179'),
                danger: true);
            if (v == null) return;
            await _do(() => Api.reportIssue(id, v['reason']!), tr('orders.180'));
          })),
        ],
      'completed' => [
          ?viewBtn,
          if (o['review'] == null) gap(BusyButton(tr('orders.168'), onPressed: () => _review(id))),
          ?askBtn,
          gap(BusyButton(tr('request.repeat'), kind: BtnKind.secondary, onPressed: () => _reRequest(o))),
        ],
      _ => [?viewBtn],
    };
  }

  List<Widget> _lessonActions(Json o, String role) {
    final id = '${o['id']}';
    final st = o['status'];
    final room = lessonRoomState(o);
    final roomBtn = (room.ok || room.text != null)
        ? [
            BusyButton(room.ok ? tr('orders.308') : tr('app.order.057'), onPressed: room.ok ? () => push(context, LessonRoomScreen(orderId: id)) : null),
            if (room.text != null) Note(room.text!, top: 0),
          ]
        : <Widget>[];
    final accept = awaitingAccept(o);
    final otherId = '${role == 'expert' ? o['buyerId'] : o['expertId']}';
    if (accept && role == 'expert') {
      return [
        BusyButton(tr('chat.confirm'), onPressed: () async {
          if (!await confirmDialog(context, title: tr('orders.121'), body: tr('app.order.058'), ok: tr('step.confirmed'))) return;
          await _do(() => Api.confirmLesson(id), tr('chat.confirmed_toast'));
        }),
        BusyButton(tr('chat.change_proposed'), kind: BtnKind.secondary, onPressed: () => _propose(o)),
        BusyButton(tr('orders.319'), kind: BtnKind.secondary, onPressed: () => openChatWith(context, otherId)),
        BusyButton(tr('orders.320'), kind: BtnKind.danger, onPressed: () async {
          final v = await showFormSheet(context,
              title: tr('app.order.059'),
              body: tr('app.order.060'),
              fields: [FieldSpec('reason', tr('orders.126'), type: FieldType.textarea, required: true)],
              ok: tr('orders.127'),
              danger: true);
          if (v == null) return;
          await _do(() => Api.rejectLesson(id, v['reason']!), tr('app.order.061'));
        }),
      ];
    }
    if (accept) {
      return [
        BusyButton(tr('orders.328'), kind: BtnKind.secondary, onPressed: () => openChatWith(context, otherId)),
        BusyButton(tr('chat.cancel_bill'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('chat.cancel_bill'), tr('app.order.062'))),
      ];
    }
    if (role == 'expert') {
      return [
        ...roomBtn,
        if (st == 'awaiting_confirmation') ...[
          BusyButton(tr('orders.121'), onPressed: () async {
            if (!await confirmDialog(context, title: tr('orders.121'), body: tr('orders.122'), ok: tr('step.confirmed'))) return;
            await _do(() => Api.confirmLesson(id), tr('chat.confirmed_toast'));
          }),
          BusyButton(tr('chat.propose_other'), kind: BtnKind.secondary, onPressed: () => _propose(o)),
          BusyButton(tr('orders.152'), kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: tr('orders.124'),
                body: tr('orders.125'),
                fields: [FieldSpec('reason', tr('orders.126'), type: FieldType.textarea, required: true)],
                ok: tr('orders.127'),
                danger: true);
            if (v == null) return;
            await _do(() => Api.rejectLesson(id, v['reason']!), tr('orders.128'));
          }),
        ],
        if (st == 'pending_payment') Note(tr('orders.315'), top: 0),
        if (st == 'scheduled') ...[
          BusyButton(tr('status.lesson_done'), kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: tr('status.lesson_done'), body: tr('app.order.063'), ok: tr('orders.131'))) return;
            await _do(() => Api.completeLesson(id), tr('orders.132'));
          }),
          BusyButton(tr('chat.change_proposed'), kind: BtnKind.secondary, onPressed: () => _propose(o)),
        ],
        if (st == 'scheduled' || st == 'pending_payment')
          BusyButton(tr('orders.154'), kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: tr('app.order.064'),
                body: tr('app.order.060'),
                fields: [FieldSpec('reason', tr('orders.126'), type: FieldType.textarea, required: true, maxLength: 500)],
                ok: tr('lesson.cancel_btn'),
                danger: true);
            if (v == null) return;
            await _do(() => Api.expertCancelLesson(id, v['reason']!), tr('orders.158'));
          }),
      ];
    }
    return [
      ...roomBtn,
      if (st == 'awaiting_confirmation') BusyButton(tr('chat.cancel_bill'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('chat.cancel_bill'), tr('app.order.065'))),
      if (st == 'pending_payment') ...[
        BusyButton(tr('app.order.052', {'num': won(o['amountKrw'] as num?)}), onPressed: () async {
          final r = await startPayment(context, id);
          if (r != null && mounted) toast(context, r.message);
          _reload();
        }),
        BusyButton(tr('common.cancel'), kind: BtnKind.danger, onPressed: () => _cancel(id, tr('lesson.cancel_title'), tr('orders.074'))),
      ],
      if (st == 'scheduled') BusyButton(tr('orders.194'), kind: BtnKind.secondary, onPressed: () => _propose(o)),
      if (st == 'scheduled') BusyButton(tr('lesson.cancel_title'), kind: BtnKind.secondary, onPressed: () => _cancel(id, tr('lesson.cancel_title'), tr('app.order.066'))),
      if (st == 'completed' && o['review'] == null) BusyButton(tr('orders.168'), onPressed: () => _review(id)),
    ];
  }

  Future<void> _cancel(String id, String title, String body) async {
    final v = await showFormSheet(context,
        title: title, body: body, fields: [FieldSpec('reason', tr('orders.075'), type: FieldType.textarea)], ok: tr('lesson.cancel_btn'), danger: true);
    if (v == null) return;
    await _do(() => Api.cancelOrder(id, v['reason']), tr('orders.186'));
  }

  Future<void> _revision(String id) async {
    final v = await showFormSheet(context,
        title: tr('status.revision_requested.buyer'),
        body: tr('app.order.067'),
        fields: [
          FieldSpec('preset', tr('orders.093'), type: FieldType.select, options: [('', tr('orders.094')), for (final p in revisionPresets) (p, p)], value: ''),
          FieldSpec('reason', tr('app.order.068'), type: FieldType.textarea, maxLength: 500),
        ],
        ok: tr('app.order.038'));
    if (v == null) return;
    final reason = v['reason']!.isNotEmpty ? v['reason']! : v['preset']!;
    if (reason.isEmpty) {
      if (mounted) toast(context, tr('app.order.069'));
      return;
    }
    await _do(() => Api.requestRevision(id, reason), tr('orders.098'));
  }

  Future<void> _answer(Json o) async {
    final v = await showFormSheet(context,
        title: tr('orders.163'),
        body: '${(o['question'] as Map)['question']}',
        fields: [FieldSpec('a', tr('my.answer'), type: FieldType.textarea, required: true, maxLength: 3000)],
        ok: tr('common.next'));
    if (v == null || !mounted) return;
    String? fileId;
    if (await confirmDialog(context, title: tr('app.order.070'), body: tr('app.order.071'), ok: tr('app.order.072'), cancel: tr('app.order.073'))) {
      final f = await pickFromDevice(PickKind.image);
      if (f != null) fileId = await uploadOne(f, purpose: 'feedback_page');
    }
    await _do(() => Api.answerFollowUp('${o['id']}', v['a']!, fileId: fileId), tr('orders.167'));
  }

  Future<void> _review(String id) async {
    final r = await showReviewSheet(context);
    if (r == null) return;
    await _do(() => Api.review(id, stars: r.stars, tags: r.tags, body: r.body), tr('orders.175'));
  }

  Future<void> _fixRequest(String id) async {
    final v = await showFormSheet(context,
        title: tr('orders.103'),
        body: tr('app.order.074'),
        fields: [
          FieldSpec('code', tr('orders.126'), type: FieldType.select, options: fixReasons),
          FieldSpec('body', tr('pro.063'), type: FieldType.textarea, maxLength: 1000),
        ],
        ok: tr('orders.096'));
    if (v == null) return;
    if (v['code'] == 'other' && v['body']!.isEmpty) {
      if (mounted) toast(context, tr('app.order.075'));
      return;
    }
    await _do(() => Api.fixRequest(id, reasonCode: v['code']!, body: v['body']), tr('app.order.076'));
  }

  Future<void> _reRequest(Json o) async {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final serviceId = o['serviceId'] as String?;
    if (serviceId == null) {
      toast(context, tr('app.order.077'));
      return;
    }
    final svc = await Api.expertServices('${o['expertId']}');
    final cur = (svc['services'] as List? ?? const []).cast<Map>().where((x) => x['id'] == serviceId).firstOrNull;
    if (!mounted) return;
    if (cur == null) {
      toast(context, tr('app.order.077'));
      return;
    }
    await push(
        context,
        RequestScreen(
          expert: {'id': o['expertId'], 'displayName': s['expertDisplayName']},
          service: cur.cast<String, dynamic>(),
          repeatOfOrderId: '${o['id']}',
          pieceTitle: '${s['title'] ?? ''}',
        ));
  }

  /// 시간 변경 제안(선생님) · 부탁(수강생). 서버가 기한 · 빈 시간을 다시 확인한다
  Future<void> _propose(Json o) async {
    final l = (o['lesson'] as Map?)?.cast<String, dynamic>() ?? const {};
    final at = await _pickDateTime(parseTime(l['startsAt']));
    if (at == null || !mounted) return;
    final v = await showFormSheet(context,
        title: tr('app.order.078'),
        body: tr('app.order.079', {'withTime': dateText(at.toIso8601String(), withTime: true)}),
        fields: [FieldSpec('message', tr('lesson.message_optional'), type: FieldType.textarea, maxLength: 500)],
        ok: tr('lesson.send'));
    if (v == null) return;
    await _do(() => Api.lessonChange('${o['id']}', startsAt: at.toUtc().toIso8601String(), message: v['message']), tr('app.order.080'));
  }
}

/// 영상 길이 가격 줄(기본 · 길이 추가 · 올린 길이) — 결제 화면에서도 쓴다
List<(String, String)> lengthRows(Json o) {
  final l = ((o['service'] as Map?)?['length'] as Map?)?.cast<String, dynamic>();
  if (l == null) return const [];
  final sec = (l['durationSec'] as num?)?.toInt() ?? 0;
  return [
    if ((l['extraKrw'] as num? ?? 0) > 0) ...[
      (tr('app.order.081', {'l': l['includedMin']}), won((o['service'] as Map?)?['priceKrw'] as num?)),
      (tr('app.order.082', {'l': l['extraMin']}), '+${won(l['extraKrw'] as num?)}'),
    ],
    (tr('orders.063'), tr('app.order.083', {'sec': sec ~/ 60, 'sec2': sec % 60})),
  ];
}
