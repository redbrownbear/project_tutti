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
      appBar: AppBar(title: const Text('신청 상세')),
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
            Text('${o['status'] == 'submitted' ? '수락 기한' : '완료 마감'} ${dDay(o['dueAt'])} · ${dateText(o['dueAt'], withTime: true)}', style: const TextStyle(fontSize: 12, color: Palette.danger)),
        ]),
        const SizedBox(height: 10),
        Headline('${s['title'] ?? '코멘트'}',
            lead: '${role == 'expert' ? '수강생 요청' : '${s['expertDisplayName'] ?? ''} 선생님'} · ${(s['category'] as Map?)?['name'] ?? ''} · ${dateText(o['createdAt'])} 신청'),
        if (o['status'] == 'cancelled') const SoftBox(child: Text('취소된 신청이에요')),
        const SectionHeader('진행 상태'),
        StepsBar(labels: [for (final x in steps) x.$1], current: idx),
        ..._statusGuide(o, role),
        if (lesson != null) ..._lessonInfo(lesson, o),
        if (kind == 'note') ...[
          const SectionHeader('코멘트 노트'),
          ['paid', 'completed'].contains(o['status'])
              ? OutlinedButton(onPressed: () => push(context, NoteScreen(noteId: '${o['noteId']}')), child: const Text('노트 보기'))
              : const Note('결제하면 바로 모든 쪽이 열려요.', top: 0),
        ],
        if (kind != 'lesson' && kind != 'note') ...[
          SectionHeader('올린 자료 · ${mediaType[s['mediaType']] ?? ''}'),
          if (subs.isEmpty)
            Note(o['status'] == 'waiting_submission' ? '아직 올린 자료가 없어요.' : o['status'] == 'pending_payment' ? '자료를 먼저 올리면 금액이 정해지고 결제할 수 있어요.' : '올린 자료가 없어요.', top: 0)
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
                      Text('${x['seq']}번째 제출 · ${mediaType[(x['media'] as Map?)?['fileType']] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text('${x['youtube'] != null ? '유튜브 링크' : bytesText((x['media'] as Map?)?['fileSize'] as num?)} · ${dateText(x['createdAt'], withTime: true)}'
                          '${(x['media'] as Map?)?['expired'] == true ? ' · 보관 기간이 지나 원본은 볼 수 없어요' : ''}',
                          style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    ]),
                  ),
                  const Icon(Icons.chevron_right, color: Palette.mute),
                ]),
              ),
        ],
        ..._fixCard(o, role),
        ..._followUp(o, role),
        const SectionHeader('결제 정보'),
        KeyValues([
          ('주문번호', '${o['id']}'.substring(0, 8)),
          ...lengthRows(o),
          ('결제 금액', won(o['amountKrw'] as num?)),
          if (o['paidAt'] != null) ('결제', dateText(o['paidAt'], withTime: true)),
        ]),
        const SizedBox(height: 18),
        ..._actions(o, subs, role),
        if ((o['history'] as List?)?.isNotEmpty ?? false) ...[
          const SectionHeader('상태 기록'),
          for (final h in [...(o['history'] as List)].reversed.cast<Map>())
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Padding(padding: EdgeInsets.only(top: 6, right: 10), child: CircleAvatar(radius: 3, backgroundColor: Palette.line)),
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: statusOf(h['to'] as String?).of(role), style: const TextStyle(fontWeight: FontWeight.w600)),
                    TextSpan(
                        text: '  ${dateText(h['at'], withTime: true)}${h['byMe'] == true ? ' · 내가 함' : ''}${h['reason'] != null ? ' · ${h['reason']}' : ''}',
                        style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ])),
                ),
              ]),
            ),
        ],
        const SizedBox(height: 10),
        if (role == 'buyer')
          TextButton(
            onPressed: () => askInquiry(context, orderId: '${o['id']}', title: '${s['title'] ?? ''} 문의'),
            style: TextButton.styleFrom(foregroundColor: Palette.sub),
            child: const Text('이 신청 문의하기'),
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
          ? '결제가 끝났어요. 선생님 확정을 기다리고 있어요. $by까지 확정하지 않으면 자동으로 전액 환불돼요. 확정 전에는 언제든 무료로 취소할 수 있어요.'
          : '결제가 끝난 레슨 요청이에요. $by까지 확정하거나, 채팅으로 시간을 맞추거나, 거절(전액 환불)해 주세요.';
      return [LineCard(highlight: role == 'expert', child: Text(text, style: const TextStyle(fontSize: 13.5, height: 1.55)))];
    }
    if (role == 'buyer') {
      text = switch (st) {
        'pending_payment' => '결제하면 신청이 접수돼요.',
        'waiting_submission' => '연주 영상과 악보를 올려 주세요. 올리기 전에는 전액 환불로 취소할 수 있어요.',
        'submitted' => '선생님 수락을 기다리고 있어요. 수락 전에는 전액 환불로 취소할 수 있고, 수락 기한이 지나면 자동으로 전액 환불돼요.',
        'in_review' => '선생님이 작성하고 있어요. 도착하면 알림으로 알려 드려요.',
        'revision_requested' => '선생님이 자료 보완을 요청했어요: “${_fixReason(o)}” 다시 올리면 이어서 봐 드려요.',
        'feedback_completed' => '코멘트가 도착했어요. 확인하고 확정해 주세요.',
        'awaiting_confirmation' => '선생님 확정을 기다리고 있어요. 확정되면 결제할 수 있어요.',
        'refunded' when o['noResponse'] == 'accept' => '선생님이 기한 안에 수락하지 않아 전액 환불했어요. 홈에서 같은 분야의 다른 선생님을 찾아보세요.',
        'refunded' when o['noResponse'] == 'deliver' => '선생님이 마감 안에 코멘트를 보내지 못해 전액 환불했어요. 홈에서 같은 분야의 다른 선생님을 찾아보세요.',
        _ => null,
      };
      hl = st == 'revision_requested' || st == 'feedback_completed';
    } else {
      text = switch (st) {
        'submitted' => '새 요청이에요. 수락하면 자료를 볼 수 있어요. 수락 기한이 지나면 자동으로 취소 · 환불돼요.',
        'in_review' => '작성 중이에요. 코멘트를 하나 이상 남겨야 보낼 수 있어요.',
        'revision_requested' => '수강생이 자료를 다시 올리기를 기다리고 있어요(그동안 마감이 멈춰요).',
        'awaiting_confirmation' => '예약 요청이에요. 확정하거나 거절해 주세요.',
        _ => null,
      };
    }
    if (text == null) return const [];
    return [LineCard(highlight: hl, child: Text(text, style: const TextStyle(fontSize: 13.5, height: 1.55)))];
  }

  String _fixReason(Json o) =>
      '${[...(o['history'] as List? ?? const [])].reversed.cast<Map>().where((h) => h['to'] == 'revision_requested').firstOrNull?['reason'] ?? ''}';

  List<Widget> _lessonInfo(Json l, Json o) => [
        const SectionHeader('레슨 예약'),
        KeyValues([
          ('방식', l['mode'] == 'offline' ? '대면' : '온라인(앱 안 화상)'),
          ('시간', '${dateText(l['startsAt'], withTime: true)} · ${l['durationMin'] ?? ''}분'),
          if (l['location'] != null) ('장소', '${l['location']}'),
          if (l['respondBy'] != null && (o['status'] == 'awaiting_confirmation' || awaitingAccept(o))) (awaitingAccept(o) ? '수락 기한' : '답변 기한', dateText(l['respondBy'], withTime: true)),
          if (l['rejectReason'] != null) ('거절 사유', '${l['rejectReason']}'),
        ]),
        if (l['buyerNote'] != null) SoftBox(child: Text('${l['buyerNote']}')),
        if (l['freeCancelUntil'] != null && o['status'] != 'cancelled') Note('무료 취소: ${dateText(l['freeCancelUntil'], withTime: true)}까지'),
        if (l['cancelReasonText'] != null) Note('취소 사유: ${l['cancelReasonText']}'),
        ..._openChange(l, o),
        const Note('모든 시간은 한국 시간(KST) 기준이에요.'),
      ];

  /// 코멘트 보완 요청(수강생 → 선생님) 진행 — 기한 · 횟수는 서버 정책값
  List<Widget> _fixCard(Json o, String role) {
    final f = (o['fixRequest'] as Map?)?.cast<String, dynamic>();
    if (f == null) return const [];
    final id = '${o['id']}';
    final reason = fixReasons.where((r) => r.$1 == f['reasonCode']).firstOrNull?.$2 ?? '${f['reasonCode']}';
    const statusText = {
      'waiting': '선생님 답을 기다려요',
      'resent': '다시 보냈어요 · 선생님 답을 기다려요',
      'replied': '선생님이 답했어요',
      'escalated': '운영팀이 확인하고 있어요',
      'closed': '마무리됐어요',
    };
    final open = f['status'] == 'waiting' || f['status'] == 'resent';
    return [
      const SectionHeader('코멘트 보완 요청'),
      LineCard(
        highlight: role == 'expert' && open,
        margin: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(reason, style: const TextStyle(fontWeight: FontWeight.w700))),
            Badge2(statusText[f['status']] ?? '${f['status']}', tone: open ? Tone.orange : Tone.mute),
          ]),
          if (f['body'] != null) Note('${f['body']}', top: 6),
          if (open && f['respondBy'] != null) Note('답 기한: ${dateText(f['respondBy'], withTime: true)}', top: 4),
          if (f['replyBody'] != null) SoftBox(child: Text('선생님 답: ${f['replyBody']}', style: const TextStyle(height: 1.55))),
          if (f['closedNote'] != null) Note('${f['closedNote']}'),
          if (role == 'expert' && open) ...[
            const SizedBox(height: 10),
            BusyButton('보완하고 답하기', onPressed: () async {
              final v = await showFormSheet(context,
                  title: '보완 요청에 답하기',
                  body: '코멘트를 고쳤다면 무엇을 고쳤는지, 아니라면 이유를 적어 주세요.',
                  fields: const [FieldSpec('body', '답', type: FieldType.textarea, required: true, maxLength: 2000)],
                  ok: '보내기');
              if (v == null) return;
              await _do(() => Api.fixRequestReply(id, v['body']!), '답을 보냈어요');
            }),
          ],
          if (role == 'buyer' && f['status'] == 'replied') ...[
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: BusyButton('다시 보내기', kind: BtnKind.secondary, onPressed: () => _do(() => Api.fixRequestResend(id), '선생님께 다시 보냈어요'))),
              const SizedBox(width: 8),
              Expanded(
                child: BusyButton('운영팀에 확인 요청', kind: BtnKind.secondary, onPressed: () async {
                  final v = await showFormSheet(context,
                      title: '운영팀에 확인 요청', fields: const [FieldSpec('note', '남길 말(선택)', type: FieldType.textarea, maxLength: 1000)], ok: '요청하기');
                  if (v == null) return;
                  await _do(() => Api.fixRequestEscalate(id, v['note']), '운영팀에 넘겼어요');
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
    final who = req['requestedBy'] == 'expert' ? '선생님' : '수강생';
    final id = '${o['id']}';
    return [
      LineCard(
        highlight: !mine,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('$who의 시간 변경 ${req['requestedBy'] == 'expert' ? '제안' : '부탁'}', style: const TextStyle(fontWeight: FontWeight.w700)),
          if (req['proposedStartsAt'] != null) Note('바꿀 시간: ${dateText(req['proposedStartsAt'], withTime: true)}', top: 4),
          if (req['message'] != null) Note('${req['message']}', top: 4),
          if (req['respondBy'] != null) Note('답변 기한: ${dateText(req['respondBy'], withTime: true)}', top: 4),
          if (mine)
            const Note('상대의 답을 기다리고 있어요.')
          else ...[
            const SizedBox(height: 10),
            Row(children: [
              Expanded(
                child: BusyButton('거절', kind: BtnKind.secondary, onPressed: () => _do(() => Api.respondLessonChange(id, accept: false), '변경 요청을 거절했어요')),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: BusyButton('받아들이기', onPressed: () async {
                  String? at;
                  if (req['proposedStartsAt'] == null) {
                    // 시간 없이 온 부탁이면 내가 새 시간을 고른다
                    final picked = await _pickDateTime(parseTime(l['startsAt']));
                    if (picked == null) return;
                    at = picked.toUtc().toIso8601String();
                  }
                  await _do(() => Api.respondLessonChange(id, accept: true, startsAt: at), '레슨 시간을 바꿨어요');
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
        const SectionHeader('추가 질문'),
        Text('Q. ${q['question']}', style: const TextStyle(fontWeight: FontWeight.w600)),
        Note(dateText(q['askedAt'], withTime: true), top: 2),
        if (q['answer'] != null) ...[
          const SizedBox(height: 10),
          Text('A. ${q['answer']}', style: const TextStyle(height: 1.6)),
          if (q['answerFileId'] != null)
            TextButton(onPressed: () => openMedia(context, '${q['answerFileId']}'), child: const Text('필기 이미지 보기')),
        ] else
          Note(role == 'expert' ? '답을 기다리고 있어요.' : '선생님 답을 기다리고 있어요.'),
      ],
      if (r != null) ...[
        SectionHeader(role == 'expert' ? '받은 리뷰' : '내 리뷰'),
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
    final latest = subs.isEmpty ? null : subs.last;
    Widget gap(Widget w) => Padding(padding: const EdgeInsets.only(bottom: 8), child: w);
    final viewBtn = latest == null
        ? null
        : gap(BusyButton(role == 'expert' ? '자료 보고 코멘트 쓰기' : '코멘트 보기', kind: role == 'expert' && st == 'in_review' ? BtnKind.primary : BtnKind.secondary, onPressed: () async {
            await push(context, ResultScreen(submissionId: '${latest['id']}'));
            _reload();
          }));

    if (kind == 'lesson') return _lessonActions(o, role).map(gap).toList();

    if (role == 'expert') {
      return [
        if (st == 'submitted') ...[
          gap(BusyButton('수락하기', onPressed: () => _do(() => Api.startReview(id), '수락했어요. 완료 마감 안에 코멘트를 보내 주세요.'))),
          const Padding(padding: EdgeInsets.only(bottom: 8), child: Note('수락하면 수강생이 올린 영상 · 악보가 열려요.')),
        ],
        if (st == 'in_review') ...[
          ?viewBtn,
          gap(BusyButton('작성 완료하고 보내기', kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: '작성 완료하고 보내기', body: '수강생에게 코멘트가 도착했다고 알려요. 보낸 뒤에는 고칠 수 없어요.', ok: '보내기')) return;
            await _do(() => Api.finishReview(id), '코멘트를 보냈어요');
          })),
          gap(BusyButton('자료 보완 요청', kind: BtnKind.secondary, onPressed: () => _revision(id))),
        ],
        if (st == 'submitted' || st == 'in_review')
          gap(BusyButton('마감 하루 미루기', kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: '마감 미루기', body: '한 번만 미룰 수 있고, 수강생에게 알림이 가요.', ok: '미루기')) return;
            await _do(() => Api.extendDeadline(id), '마감을 미뤘어요');
          })),
        if (o['question'] != null && (o['question'] as Map)['answer'] == null) ...[
          ?viewBtn,
          gap(BusyButton('추가 질문에 답하기', onPressed: () => _answer(o))),
        ],
        if (!['submitted', 'in_review'].contains(st) && !(o['question'] != null && (o['question'] as Map)['answer'] == null)) ?viewBtn,
      ];
    }

    final askBtn = o['question'] == null
        ? gap(BusyButton('추가 질문하기', kind: BtnKind.secondary, onPressed: () async {
            final v = await showFormSheet(context,
                title: '추가 질문하기',
                body: '코멘트에 대해 한 번 더 물어볼 수 있어요. 질문은 한 번만 할 수 있어요.',
                fields: const [FieldSpec('q', '질문', type: FieldType.textarea, required: true, maxLength: 1000)],
                ok: '보내기');
            if (v == null) return;
            await _do(() => Api.askFollowUp(id, v['q']!), '질문을 보냈어요. 답이 오면 알려 드려요');
          }))
        : null;
    return switch (st) {
      // 코멘트는 영상을 먼저 올려야 금액이 정해진다
      'pending_payment' when kind != 'lesson' && kind != 'note' && subs.isEmpty => [
          gap(BusyButton('${mediaType[(o['service'] as Map?)?['mediaType']] ?? '자료'} 올리기', onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          const Note('올린 뒤 금액을 확인하고 결제해요. 선생님에게는 결제한 뒤에 전달돼요.'),
          gap(BusyButton('신청 취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '신청 취소', '결제 전이라 바로 취소돼요.'))),
        ],
      'pending_payment' when kind != 'lesson' && kind != 'note' => [
          gap(BusyButton('${won(o['amountKrw'] as num?)} 결제하기', onPressed: () async {
            await push(context, PayScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton('다른 자료로 바꾸기', kind: BtnKind.secondary, onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton('신청 취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '신청 취소', '결제 전이라 바로 취소돼요.'))),
        ],
      'pending_payment' => [
          gap(BusyButton('${won(o['amountKrw'] as num?)} 결제하기', onPressed: () async {
            await push(context, PayScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton('신청 취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '신청 취소', '결제 전이라 바로 취소돼요.'))),
        ],
      'waiting_submission' => [
          gap(BusyButton('자료 올리기', onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          gap(BusyButton('취소하고 환불받기', kind: BtnKind.secondary, onPressed: () => _cancel(id, '취소하고 환불받기', '자료를 올리기 전이라 ${won(o['amountKrw'] as num?)} 전액 환불돼요.'))),
        ],
      'revision_requested' => [
          gap(BusyButton('자료 다시 올리기', onPressed: () async {
            await push(context, SubmitScreen(orderId: id));
            _reload();
          })),
          ?viewBtn,
        ],
      'submitted' => [
          ?viewBtn,
          gap(BusyButton('취소하고 환불받기', kind: BtnKind.secondary, onPressed: () => _cancel(id, '취소하고 환불받기', '선생님이 수락하기 전이라 ${won(o['amountKrw'] as num?)} 전액 환불돼요.'))),
        ],
      'feedback_completed' => [
          ?viewBtn,
          gap(BusyButton('확정하기', onPressed: () async {
            if (!await confirmDialog(context, title: '확정하기', body: '확정하면 선생님에게 정산돼요.', ok: '확정')) return;
            await _do(() => Api.completeOrder(id), '확정했어요');
          })),
          ?askBtn,
          if (o['fixRequest'] == null) gap(BusyButton('코멘트 보완 요청', kind: BtnKind.secondary, onPressed: () => _fixRequest(id))),
          gap(BusyButton('코멘트에 문제가 있어요(운영팀)', kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: '코멘트에 문제가 있어요',
                body: '운영팀이 확인하는 동안 자동 확정이 멈춰요.',
                fields: const [FieldSpec('reason', '어떤 문제인가요?', type: FieldType.textarea, required: true)],
                ok: '알리기',
                danger: true);
            if (v == null) return;
            await _do(() => Api.reportIssue(id, v['reason']!), '운영팀에 알렸어요');
          })),
        ],
      'completed' => [
          ?viewBtn,
          if (o['review'] == null) gap(BusyButton('리뷰 쓰기', onPressed: () => _review(id))),
          ?askBtn,
          gap(BusyButton('같은 곡 다시 신청', kind: BtnKind.secondary, onPressed: () => _reRequest(o))),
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
            BusyButton(room.ok ? '레슨 입장' : '레슨 입장(대기)', onPressed: room.ok ? () => push(context, LessonRoomScreen(orderId: id)) : null),
            if (room.text != null) Note(room.text!, top: 0),
          ]
        : <Widget>[];
    final accept = awaitingAccept(o);
    final otherId = '${role == 'expert' ? o['buyerId'] : o['expertId']}';
    if (accept && role == 'expert') {
      return [
        BusyButton('확정하기', onPressed: () async {
          if (!await confirmDialog(context, title: '레슨 확정', body: '확정하면 수강생에게 알림이 가요.', ok: '확정')) return;
          await _do(() => Api.confirmLesson(id), '레슨을 확정했어요');
        }),
        BusyButton('시간 변경 제안', kind: BtnKind.secondary, onPressed: () => _propose(o)),
        BusyButton('채팅으로 시간 맞추기', kind: BtnKind.secondary, onPressed: () => openChatWith(context, otherId)),
        BusyButton('거절(전액 환불)', kind: BtnKind.danger, onPressed: () async {
          final v = await showFormSheet(context,
              title: '레슨 거절',
              body: '수강생에게 전액 환불돼요.',
              fields: const [FieldSpec('reason', '사유', type: FieldType.textarea, required: true)],
              ok: '거절하기',
              danger: true);
          if (v == null) return;
          await _do(() => Api.rejectLesson(id, v['reason']!), '거절하고 환불했어요');
        }),
      ];
    }
    if (accept) {
      return [
        BusyButton('채팅 열기', kind: BtnKind.secondary, onPressed: () => openChatWith(context, otherId)),
        BusyButton('요청 취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '요청 취소', '선생님 확정 전이라 전액 환불돼요.')),
      ];
    }
    if (role == 'expert') {
      return [
        ...roomBtn,
        if (st == 'awaiting_confirmation') ...[
          BusyButton('레슨 확정', onPressed: () async {
            if (!await confirmDialog(context, title: '레슨 확정', body: '확정하면 수강생에게 결제 안내가 가요.', ok: '확정')) return;
            await _do(() => Api.confirmLesson(id), '레슨을 확정했어요');
          }),
          BusyButton('다른 시간 제안', kind: BtnKind.secondary, onPressed: () => _propose(o)),
          BusyButton('거절', kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: '예약 거절',
                body: '다른 시간이 괜찮다면 사유에 적어 주세요.',
                fields: const [FieldSpec('reason', '사유', type: FieldType.textarea, required: true)],
                ok: '거절하기',
                danger: true);
            if (v == null) return;
            await _do(() => Api.rejectLesson(id, v['reason']!), '예약을 거절했어요');
          }),
        ],
        if (st == 'pending_payment') const Note('수강생 결제를 기다리고 있어요.', top: 0),
        if (st == 'scheduled') ...[
          BusyButton('레슨 완료', kind: BtnKind.secondary, onPressed: () async {
            if (!await confirmDialog(context, title: '레슨 완료', body: '완료하면 정산이 확정돼요. 레슨 시작 시각이 지난 뒤에 완료할 수 있어요.', ok: '완료')) return;
            await _do(() => Api.completeLesson(id), '레슨을 완료했어요');
          }),
          BusyButton('시간 변경 제안', kind: BtnKind.secondary, onPressed: () => _propose(o)),
        ],
        if (st == 'scheduled' || st == 'pending_payment')
          BusyButton('선생님 사정으로 취소', kind: BtnKind.danger, onPressed: () async {
            final v = await showFormSheet(context,
                title: '레슨 취소(선생님 사정)',
                body: '수강생에게 전액 환불돼요.',
                fields: const [FieldSpec('reason', '사유', type: FieldType.textarea, required: true, maxLength: 500)],
                ok: '취소하기',
                danger: true);
            if (v == null) return;
            await _do(() => Api.expertCancelLesson(id, v['reason']!), '레슨을 취소했어요');
          }),
      ];
    }
    return [
      ...roomBtn,
      if (st == 'awaiting_confirmation') BusyButton('요청 취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '요청 취소', '확정 전이라 바로 취소돼요.')),
      if (st == 'pending_payment') ...[
        BusyButton('${won(o['amountKrw'] as num?)} 결제하기', onPressed: () async {
          final r = await startPayment(context, id);
          if (r != null && mounted) toast(context, r.message);
          _reload();
        }),
        BusyButton('취소', kind: BtnKind.danger, onPressed: () => _cancel(id, '레슨 취소', '결제 전이라 바로 취소돼요.')),
      ],
      if (st == 'scheduled') BusyButton('시간 변경 부탁', kind: BtnKind.secondary, onPressed: () => _propose(o)),
      if (st == 'scheduled') BusyButton('레슨 취소', kind: BtnKind.secondary, onPressed: () => _cancel(id, '레슨 취소', '무료 취소 기한 안이면 전액 환불돼요. 기한이 지났으면 취소할 수 없어요 — 선생님께 시간 변경을 부탁하거나 고객센터로 문의해 주세요.')),
      if (st == 'completed' && o['review'] == null) BusyButton('리뷰 쓰기', onPressed: () => _review(id)),
    ];
  }

  Future<void> _cancel(String id, String title, String body) async {
    final v = await showFormSheet(context,
        title: title, body: body, fields: const [FieldSpec('reason', '취소 사유(선택)', type: FieldType.textarea)], ok: '취소하기', danger: true);
    if (v == null) return;
    await _do(() => Api.cancelOrder(id, v['reason']), '취소했어요. 환불은 카드사에 따라 며칠 걸릴 수 있어요');
  }

  Future<void> _revision(String id) async {
    final v = await showFormSheet(context,
        title: '자료 보완 요청',
        body: '수강생이 다시 올릴 때까지 마감이 멈춰요.',
        fields: [
          FieldSpec('preset', '자주 쓰는 사유', type: FieldType.select, options: [('', '직접 쓰기'), for (final p in revisionPresets) (p, p)], value: ''),
          const FieldSpec('reason', '무엇을 보완하면 될까요?', type: FieldType.textarea, maxLength: 500),
        ],
        ok: '요청하기');
    if (v == null) return;
    final reason = v['reason']!.isNotEmpty ? v['reason']! : v['preset']!;
    if (reason.isEmpty) {
      if (mounted) toast(context, '보완할 내용을 적어 주세요.');
      return;
    }
    await _do(() => Api.requestRevision(id, reason), '보완을 요청했어요');
  }

  Future<void> _answer(Json o) async {
    final v = await showFormSheet(context,
        title: '추가 질문에 답하기',
        body: '${(o['question'] as Map)['question']}',
        fields: const [FieldSpec('a', '답변', type: FieldType.textarea, required: true, maxLength: 3000)],
        ok: '다음');
    if (v == null || !mounted) return;
    String? fileId;
    if (await confirmDialog(context, title: '필기 이미지도 보낼까요?', body: '악보에 써서 찍은 사진을 함께 보낼 수 있어요.', ok: '사진 고르기', cancel: '글만 보내기')) {
      final f = await pickFromDevice(PickKind.image);
      if (f != null) fileId = await uploadOne(f, purpose: 'feedback_page');
    }
    await _do(() => Api.answerFollowUp('${o['id']}', v['a']!, fileId: fileId), '답변을 보냈어요');
  }

  Future<void> _review(String id) async {
    final r = await showReviewSheet(context);
    if (r == null) return;
    await _do(() => Api.review(id, stars: r.stars, tags: r.tags, body: r.body), '리뷰를 올렸어요. 고마워요!');
  }

  Future<void> _fixRequest(String id) async {
    final v = await showFormSheet(context,
        title: '코멘트 보완 요청',
        body: '선생님이 보완하거나 답해요. 답이 없거나 의견이 다르면 운영팀이 확인해요.',
        fields: [
          FieldSpec('code', '사유', type: FieldType.select, options: fixReasons),
          const FieldSpec('body', '설명', type: FieldType.textarea, maxLength: 1000),
        ],
        ok: '보완 요청 보내기');
    if (v == null) return;
    if (v['code'] == 'other' && v['body']!.isEmpty) {
      if (mounted) toast(context, '기타를 고르면 설명을 적어 주세요.');
      return;
    }
    await _do(() => Api.fixRequest(id, reasonCode: v['code']!, body: v['body']), '보완을 요청했어요. 선생님 답을 기다려요');
  }

  Future<void> _reRequest(Json o) async {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final serviceId = o['serviceId'] as String?;
    if (serviceId == null) {
      toast(context, '지금은 판매하지 않는 상품이에요.');
      return;
    }
    final svc = await Api.expertServices('${o['expertId']}');
    final cur = (svc['services'] as List? ?? const []).cast<Map>().where((x) => x['id'] == serviceId).firstOrNull;
    if (!mounted) return;
    if (cur == null) {
      toast(context, '지금은 판매하지 않는 상품이에요.');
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
        title: '시간 변경',
        body: '${dateText(at.toIso8601String(), withTime: true)}(한국 시간)로 바꾸자고 보내요.',
        fields: const [FieldSpec('message', '남길 말(선택)', type: FieldType.textarea, maxLength: 500)],
        ok: '보내기');
    if (v == null) return;
    await _do(() => Api.lessonChange('${o['id']}', startsAt: at.toUtc().toIso8601String(), message: v['message']), '시간 변경을 보냈어요. 상대의 답을 기다려요');
  }
}

/// 영상 길이 가격 줄(기본 · 길이 추가 · 올린 길이) — 결제 화면에서도 쓴다
List<(String, String)> lengthRows(Json o) {
  final l = ((o['service'] as Map?)?['length'] as Map?)?.cast<String, dynamic>();
  if (l == null) return const [];
  final sec = (l['durationSec'] as num?)?.toInt() ?? 0;
  return [
    if ((l['extraKrw'] as num? ?? 0) > 0) ...[
      ('기본 (${l['includedMin']}분까지)', won((o['service'] as Map?)?['priceKrw'] as num?)),
      ('길이 추가 ${l['extraMin']}분', '+${won(l['extraKrw'] as num?)}'),
    ],
    ('올린 길이', '${sec ~/ 60}분 ${sec % 60}초'),
  ];
}
