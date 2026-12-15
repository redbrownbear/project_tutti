import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../../core/util/youtube.dart';
import '../../core/i18n/i18n.dart';
import '../pay/pay_screens.dart';

/// 자료 올리기 — 서버가 내준 업로드 주소로 바로 올리고, 끝나면 제출물로 등록한다(웹 submit.js와 같은 흐름).
/// 영상은 파일 대신 유튜브 링크로 낼 수 있고, 파일은 얼굴 모자이크를 고를 수 있다(서버 처리 뒤 미리보기 확인 → 제출).
/// 2026-12-11 사용자 결정으로 모자이크 버튼을 다시 켰다(관리자 정책 face_blur_auto_enabled로 끌 수 있다).
// 앱 v14 코멘트 신청 5단계: 업로드(익명 기본 켬 · 얼굴 가려짐 확인) / 곡 정보 · 목적 / 질문 / 점수 받기 / 확인. 앱 안 녹화는 없다.
List<(String, String)> get _purposes => [('univ_exam', tr('level.major_3')), ('arts_school_exam', tr('purpose.arts_school_exam')), ('competition', tr('schedule.competition')), ('recital', tr('purpose.recital')), ('hobby', tr('purpose.hobby')), ('other', tr('media.other'))];
List<String> get _quick => [tr('submit.q1'), tr('submit.q2'), tr('submit.q3'), tr('submit.q4'), tr('submit.q5')];

class SubmitScreen extends StatefulWidget {
  const SubmitScreen({super.key, required this.orderId});
  final String orderId;

  @override
  State<SubmitScreen> createState() => _SubmitScreenState();
}

const _open = ['waiting_submission', 'revision_requested'];

/// 코멘트는 결제 전에 먼저 올린다(영상 길이로 금액이 정해짐, 2026-12-10 회의)
bool canUpload(Json o) {
  final kind = (o['service'] as Map?)?['kind'] ?? 'crit';
  return _open.contains(o['status']) || (o['status'] == 'pending_payment' && kind == 'crit');
}

/// "4:30" · "4분 30초" → 초(모르면 null)
int? parseLength(String v) {
  final t = v.trim();
  var m = RegExp(r'^(\d{1,3}):([0-5]?\d)$').firstMatch(t);
  if (m != null) return int.parse(m[1]!) * 60 + int.parse(m[2]!);
  m = RegExp(r'^(?:(\d{1,3})\s*분)?\s*(?:(\d{1,2})\s*초)?$').firstMatch(t);
  if (m != null && (m[1] != null || m[2] != null)) return int.parse(m[1] ?? '0') * 60 + int.parse(m[2] ?? '0');
  return null;
}

class _SubmitScreenState extends State<SubmitScreen> {
  Json? _order;
  Object? _error;
  bool _youtube = false;
  PickedFile? _file;
  PickedFile? _score;
  bool _blur = false;
  final _yt = TextEditingController();
  final _ytLen = TextEditingController();
  final _piece = TextEditingController();
  final _composer = TextEditingController();
  final _movement = TextEditingController();
  bool _anon = true;
  bool _faceOk = false;
  bool _wantScores = true;
  String? _purpose;
  final _question = TextEditingController();
  double? _progress;
  String _msg = '';
  bool _busy = false;
  String? _readyMediaId;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final o = (await Api.order(widget.orderId))['order'] as Json;
      setState(() => _order = o);
      if ((o['service'] as Map?)?['mediaType'] == 'video') {
        final p = await Api.pendingUploads().catchError((_) => <String, dynamic>{});
        final items = (p['items'] as List? ?? const []).cast<Map>();
        final resume = items.where((x) => ['processing', 'uploaded'].contains((x['media'] as Map?)?['status'])).firstOrNull;
        if (resume != null) _waitBlur('${(resume['media'] as Map)['id']}');
      }
    } catch (e) {
      setState(() => _error = e);
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    for (final c in [_yt, _ytLen, _piece, _composer, _movement, _question]) {
      c.dispose();
    }
    super.dispose();
  }

  bool get _video => (_order?['service'] as Map?)?['mediaType'] == 'video';
  String? get _ytId => youtubeIdOf(_yt.text);
  bool get _beforePay => _order?['status'] == 'pending_payment';
  bool get _needPiece => _order?['status'] != 'revision_requested';
  /// 익명이면 얼굴 확인: 유튜브는 '얼굴이 나오지 않음', 파일은 가린 영상을 본 뒤 확인. 녹음은 얼굴이 없다
  bool get _faceReady => !_anon || !_video || (_youtube ? _faceOk : _readyMediaId == null || _faceOk);
  bool get _canSend =>
      !_busy &&
      (!_needPiece || _piece.text.trim().isNotEmpty) &&
      _faceReady &&
      (_readyMediaId != null || (_youtube ? _ytId != null && (!_beforePay || parseLength(_ytLen.text) != null) : _file != null));

  Future<void> _pick({bool record = false}) async {
    final ok = await runAction(context, () async {
      final f = record
          ? await recordVideo()
          : await pickFromDevice(_video ? PickKind.video : PickKind.audioOrVideo);
      if (f != null) setState(() => _file = f);
    });
    if (!ok && record && mounted) toast(context, tr('app.submit.001'));
  }

  void _waitBlur(String mediaId) {
    setState(() {
      _busy = true;
      _progress = 0;
    });
    _poll?.cancel();
    Future<void> tick() async {
      Json st;
      try {
        st = await Api.uploadStatus(mediaId);
      } catch (_) {
        return;
      }
      if (!mounted) return;
      final m = (st['media'] as Map?) ?? const {};
      final p = (st['progress'] as num?)?.toDouble() ?? 0;
      if (m['status'] == 'processing') {
        setState(() {
          _progress = p;
          _msg = tr('app.submit.002', {'p': (p * 100).round()});
        });
        return;
      }
      _poll?.cancel();
      setState(() {
        _busy = false;
        if (m['status'] == 'uploaded') {
          _readyMediaId = mediaId;
          _progress = 1;
          _msg = tr('submit.blurred');
        } else {
          _progress = null;
          _msg = tr('submit.blur_failed');
        }
      });
    }

    tick();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => tick());
  }

  String get _note => _question.text.trim();
  Json get _extra => {
        'anonymous': _anon,
        if (_anon) 'faceConfirmed': _faceReady,
        'wantScores': _wantScores,
        if (_composer.text.trim().isNotEmpty) 'composer': _composer.text.trim(),
        if (_piece.text.trim().isNotEmpty) 'pieceTitle': _piece.text.trim(),
        if (_movement.text.trim().isNotEmpty) 'movement': _movement.text.trim(),
        'purpose': ?_purpose,
      };

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      Json body;
      if (_readyMediaId != null) {
        body = {'mediaId': _readyMediaId};
      } else if (_youtube) {
        body = {'youtubeUrl': _yt.text.trim(), if (_beforePay) 'youtubeDurationSec': parseLength(_ytLen.text)};
      } else {
        setState(() => _msg = tr('app.submit.003'));
        final media = await uploadMedia(_file!, faceBlur: _blur || (_video && _anon), onProgress: (r) => mounted ? setState(() => _progress = r) : null);
        if (media['status'] == 'processing') {
          _waitBlur('${media['id']}');
          return;
        }
        body = {'mediaId': media['id']};
      }
      String? scoreId;
      if (_score != null) {
        setState(() => _msg = tr('app.submit.004'));
        scoreId = await uploadOne(_score!);
      }
      final note = _note;
      await Api.submit(widget.orderId, {...body, ..._extra, 'scoreMediaId': ?scoreId, if (note.isNotEmpty) 'note': note});
      if (!mounted) return;
      toast(context, _beforePay ? tr('submit.uploaded_pay') : tr('submit.submitted'));
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _msg = errorText(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = _order;
    return Scaffold(
      appBar: AppBar(title: Text(tr('orders.211'))),
      body: o == null
          ? (_error == null ? const Center(child: CircularProgressIndicator(strokeWidth: 2)) : EmptyState(title: tr('common.load_failed'), body: errorText(_error!)))
          : o['myRole'] != 'buyer' || !canUpload(o)
              ? EmptyState(title: tr('submit.cannot_upload'), body: tr('app.submit.005'))
              : _form(o),
      bottomNavigationBar: o == null || !canUpload(o)
          ? null
          : BottomCta(
              note: _msg.isEmpty ? null : _msg,
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                if (_progress != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: LinearProgressIndicator(value: _progress)),
                FilledButton(
                  onPressed: _canSend ? _send : null,
                  child: Text(_readyMediaId != null
                      ? tr('submit.submit_as_is')
                      : _beforePay
                          ? (_youtube ? tr('submit.link_check_price') : tr('submit.upload_check_price'))
                          : _youtube ? tr('submit.link_submit') : (_blur || (_video && _anon)) ? tr('submit.upload_blur') : tr('submit.upload_submit')),
                ),
                // 영상 없이 기본 금액으로 결제(2026-12-15 사용자) — 영상은 결제 뒤에 내고 길이 추가는 없다
                if (_beforePay && _readyMediaId == null) ...[
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => PayScreen(orderId: widget.orderId))),
                    child: Text(tr('submit.pay_no_video', {'amount': won(((_order?['service'] as Map?)?['priceKrw'] ?? _order?['amountKrw']) as num?)})),
                  ),
                ],
              ]),
            ),
    );
  }

  Widget _form(Json o) {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final fix = [...(o['history'] as List? ?? const [])].reversed.cast<Map>().where((h) => h['to'] == 'revision_requested').firstOrNull;
    return ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 30), children: [
      Headline(tr('app.submit.006', {'s': mediaType[s['mediaType']] ?? tr('request.material')}), lead: tr('app.submit.007', {'s': s['title'] ?? '', 's2': s['expertDisplayName'] ?? ''})),
      if (o['status'] == 'revision_requested')
        LineCard(highlight: true, child: Text(tr('app.submit.008', {'fix': fix?['reason'] ?? ''}), style: const TextStyle(fontSize: 13.5, height: 1.5))),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _anon,
        onChanged: _busy || _readyMediaId != null ? null : (v) => setState(() => _anon = v ?? false),
        title: Text(tr('submit.send_anon'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        subtitle: Text(tr('app.submit.010', {'_video': _video ? tr('app.submit.009') : ''}), style: const TextStyle(fontSize: 12)),
      ),
      SoftBox(
        child: Text([
          tr('submit.tip_sound'),
          if (_video) tr('submit.tip_posture') else tr('submit.tip_audio'),
          tr('app.submit.011', {'_video': _video ? tr('media.video') : tr('media.audio')}),
        ].map((t) => '· $t').join('\n'), style: const TextStyle(fontSize: 13, height: 1.6)),
      ),
      SectionHeader(_video ? tr('app.submit.012') : tr('app.submit.013')),
      if (_readyMediaId != null) ...[
        SoftBox(color: Palette.okSoft, child: Text(tr('app.submit.014'))),
        if (_anon)
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _faceOk,
            onChanged: (v) => setState(() => _faceOk = v ?? false),
            title: Text(tr('submit.blur_ok'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          ),
      ] else ...[
        if (_video) Segmented(labels: [tr('submit.upload_file'), tr('submit.youtube_link')], index: _youtube ? 1 : 0, onChanged: _busy ? (_) {} : (i) => setState(() => _youtube = i == 1)),
        const SizedBox(height: 12),
        if (_youtube) ...[
          TextField(
            controller: _yt,
            enabled: !_busy,
            keyboardType: TextInputType.url,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'https://youtu.be/...',
              errorText: _yt.text.trim().isNotEmpty && _ytId == null ? tr('app.submit.015') : null,
              errorMaxLines: 2,
            ),
          ),
          if (_beforePay) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _ytLen,
              enabled: !_busy,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                hintText: tr('submit.yt_len'),
                errorText: _ytLen.text.trim().isNotEmpty && parseLength(_ytLen.text) == null ? tr('app.submit.016') : null,
              ),
            ),
            Note(tr('submit.yt_len_note')),
          ],
          Note(tr('app.submit.017')),
          if (_anon)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _faceOk,
              onChanged: _busy ? null : (v) => setState(() => _faceOk = v ?? false),
              title: Text(tr('submit.no_face'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              subtitle: Text(tr('app.submit.018'), style: TextStyle(fontSize: 12)),
            ),
        ] else ...[
          Row(children: [
            Expanded(child: OutlinedButton.icon(onPressed: _busy ? null : _pick, icon: const Icon(Icons.folder_open, size: 18), label: Text(tr('app.submit.019')))),
          ]),
          if (_file != null) Note('${_file!.name} · ${bytesText(_file!.size)}', color: Palette.ink),
          if (_video) Note(tr('app.submit.020')),
          if (_video)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _blur || _anon,
              onChanged: _busy || _anon ? null : (v) => setState(() => _blur = v ?? false),
              title: Text(tr('submit.blur'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              subtitle: Text(tr('app.submit.021'),
                  style: TextStyle(fontSize: 12)),
            ),
        ],
      ],
      SectionHeader(_needPiece ? tr('app.submit.022') : tr('app.submit.023')),
      TextField(controller: _composer, maxLength: 60, decoration: InputDecoration(labelText: tr('notes.composer'), hintText: tr('app.submit.024'))),
      const SizedBox(height: 8),
      TextField(controller: _piece, maxLength: 100, onChanged: (_) => setState(() {}), decoration: InputDecoration(labelText: _needPiece ? tr('app.submit.025') : tr('submit.piece'), hintText: tr('app.submit.026'))),
      const SizedBox(height: 8),
      TextField(controller: _movement, maxLength: 60, decoration: InputDecoration(labelText: tr('app.submit.027'), hintText: tr('app.submit.028'))),
      if (s['perMinuteKrw'] != null) Note(tr('app.submit.029', {'Map': (s['length'] as Map?)?['includedMin'] ?? 4, 'num': won(s['perMinuteKrw'] as num?)})),
      const SizedBox(height: 10),
      Text(tr('submit.purpose'), style: TextStyle(fontWeight: FontWeight.w700)),
      const SizedBox(height: 6),
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final (k, n) in _purposes) PickChip(n, selected: _purpose == k, onTap: () => setState(() => _purpose = _purpose == k ? null : k)),
      ]),
      SectionHeader(tr('app.submit.030')),
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final q in _quick)
          PickChip(q, selected: _question.text.contains(q), onTap: () {
            if (_question.text.contains(q)) return;
            final t = _question.text.trim();
            final v = (t.isEmpty ? q : '$t\n$q');
            setState(() => _question.text = v.length > 500 ? v.substring(0, 500) : v);
          }),
      ]),
      const SizedBox(height: 8),
      TextField(
        controller: _question,
        maxLength: 500,
        minLines: 3,
        maxLines: 6,
        decoration: InputDecoration(hintText: tr('app.submit.031')),
      ),
      SectionHeader(tr('app.submit.032')),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        value: _wantScores,
        onChanged: (v) => setState(() => _wantScores = v),
        title: Text(tr('app.submit.033'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        subtitle: Text(tr('app.submit.034'), style: TextStyle(fontSize: 12)),
      ),
      SectionHeader(tr('app.submit.035')),
      OutlinedButton.icon(
        onPressed: _busy && _readyMediaId == null
            ? null
            : () => runAction(context, () async {
                  final f = await pickFromDevice(PickKind.score);
                  if (f != null) setState(() => _score = f);
                }),
        icon: const Icon(Icons.description_outlined, size: 18),
        label: Text(_score == null ? tr('submit.pick_score') : _score!.name, overflow: TextOverflow.ellipsis),
      ),
      Note(tr('submit.score_note')),
      SectionHeader(tr('common.ok')),
      KeyValues([
        (tr('submit.sender'), _anon ? tr('submit.anonymous') : tr('submit.my_name')),
        (tr('submit.piece_k'), [_composer.text.trim(), _piece.text.trim(), _movement.text.trim()].where((x) => x.isNotEmpty).join(' · ')),
        (tr('submit.purpose'), _purposes.where((x) => x.$1 == _purpose).map((x) => x.$2).firstOrNull ?? '-'),
        (tr('submit.scores_k'), _wantScores ? tr('submit.yes_scores') : tr('submit.no_scores')),
        (_beforePay ? tr('request.base_amount') : tr('request.pay_amount'), won((_beforePay ? s['priceKrw'] : o['amountKrw']) as num?)),
      ]),
    ]);
  }
}
