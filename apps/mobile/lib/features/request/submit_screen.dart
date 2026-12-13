import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../../core/util/youtube.dart';

/// 자료 올리기 — 서버가 내준 업로드 주소로 바로 올리고, 끝나면 제출물로 등록한다(웹 submit.js와 같은 흐름).
/// 영상은 파일 대신 유튜브 링크로 낼 수 있고, 파일은 얼굴 모자이크를 고를 수 있다(서버 처리 뒤 미리보기 확인 → 제출).
/// 2026-12-11 사용자 결정으로 모자이크 버튼을 다시 켰다(관리자 정책 face_blur_auto_enabled로 끌 수 있다).
// 앱 v14 코멘트 신청 5단계: 업로드(익명 기본 켬 · 얼굴 가려짐 확인) / 곡 정보 · 목적 / 질문 / 점수 받기 / 확인. 앱 안 녹화는 없다.
const _purposes = [('univ_exam', '음대 입시'), ('arts_school_exam', '예중 · 예고 입시'), ('competition', '콩쿠르'), ('recital', '연주회 · 오디션'), ('hobby', '취미'), ('other', '기타')];
const _quick = ['전체적으로 어떤지 궁금해요', '테크닉이 부족한 부분을 알려 주세요', '해석 · 표현을 봐 주세요', '템포가 맞는지 봐 주세요', '입시 · 대회에서 통할지 알고 싶어요'];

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
    if (!ok && record && mounted) toast(context, '카메라 · 마이크 권한을 허용했는지 확인해 주세요.');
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
          _msg = '얼굴을 가리는 중이에요(${(p * 100).round()}%). 이 화면을 닫아도 계속되고, 끝나면 알림을 드려요.';
        });
        return;
      }
      _poll?.cancel();
      setState(() {
        _busy = false;
        if (m['status'] == 'uploaded') {
          _readyMediaId = mediaId;
          _progress = 1;
          _msg = '얼굴을 가렸어요. 미리보기로 확인하고 제출해 주세요.';
        } else {
          _progress = null;
          _msg = '얼굴 가리기를 하지 못했어요. 다시 올리거나 얼굴 모자이크 없이 올려 주세요.';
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
        setState(() => _msg = '올리는 중이에요…');
        final media = await uploadMedia(_file!, faceBlur: _blur || (_video && _anon), onProgress: (r) => mounted ? setState(() => _progress = r) : null);
        if (media['status'] == 'processing') {
          _waitBlur('${media['id']}');
          return;
        }
        body = {'mediaId': media['id']};
      }
      String? scoreId;
      if (_score != null) {
        setState(() => _msg = '악보를 올리는 중이에요…');
        scoreId = await uploadOne(_score!);
      }
      final note = _note;
      await Api.submit(widget.orderId, {...body, ..._extra, 'scoreMediaId': ?scoreId, if (note.isNotEmpty) 'note': note});
      if (!mounted) return;
      toast(context, _beforePay ? '올렸어요. 금액을 확인하고 결제해 주세요.' : '제출했어요. 선생님이 확인하면 알림이 가요.');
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
      appBar: AppBar(title: const Text('자료 올리기')),
      body: o == null
          ? (_error == null ? const Center(child: CircularProgressIndicator(strokeWidth: 2)) : EmptyState(title: '불러오지 못했어요', body: errorText(_error!)))
          : o['myRole'] != 'buyer' || !canUpload(o)
              ? const EmptyState(title: '지금은 자료를 올릴 수 없어요', body: '결제 뒤 아직 올리지 않았거나, 선생님이 보완을 요청한 주문에서만 올릴 수 있어요.')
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
                      ? '이대로 제출하기'
                      : _beforePay
                          ? (_youtube ? '링크 내고 금액 확인하기' : '올리고 금액 확인하기')
                          : _youtube ? '링크로 제출하기' : (_blur || (_video && _anon)) ? '올리고 얼굴 가리기' : '올리고 제출하기'),
                ),
              ]),
            ),
    );
  }

  Widget _form(Json o) {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final fix = [...(o['history'] as List? ?? const [])].reversed.cast<Map>().where((h) => h['to'] == 'revision_requested').firstOrNull;
    return ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 30), children: [
      Headline('${mediaType[s['mediaType']] ?? '자료'}을(를) 올려 주세요', lead: '${s['title'] ?? ''} · ${s['expertDisplayName'] ?? ''} 선생님. 올린 파일은 신청한 선생님만 볼 수 있어요.'),
      if (o['status'] == 'revision_requested')
        LineCard(highlight: true, child: Text('선생님 보완 요청: ${fix?['reason'] ?? ''}\n다시 올리면 마감 기한이 이어져요.', style: const TextStyle(fontSize: 13.5, height: 1.5))),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _anon,
        onChanged: _busy || _readyMediaId != null ? null : (v) => setState(() => _anon = v ?? false),
        title: const Text('익명으로 보내기', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        subtitle: Text('선생님께 이름과 사진이 보이지 않아요.${_video ? ' 영상 속 얼굴은 자동으로 가리고, 올린 뒤 직접 확인해요.' : ''}', style: const TextStyle(fontSize: 12)),
      ),
      SoftBox(
        child: Text([
          '소리가 잘 들리게 찍어 주세요.',
          if (_video) '팔 · 어깨 · 다리가 함께 보이면 자세까지 봐 드릴 수 있어요.' else '녹음만 보내면 자세 · 손 모양 코멘트는 어려워요.',
          '한 ${_video ? '영상' : '녹음'}에는 한 곡만 담아 주세요.',
        ].map((t) => '· $t').join('\n'), style: const TextStyle(fontSize: 13, height: 1.6)),
      ),
      SectionHeader(_video ? '1. 연주 영상' : '1. 연주 파일'),
      if (_readyMediaId != null) ...[
        const SoftBox(color: Palette.okSoft, child: Text('얼굴을 가린 영상이 준비됐어요. 가려지지 않은 얼굴이 있으면 제출하지 말고 다시 올려 주세요.')),
        if (_anon)
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _faceOk,
            onChanged: (v) => setState(() => _faceOk = v ?? false),
            title: const Text('얼굴이 모두 가려진 것을 확인했어요', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          ),
      ] else ...[
        if (_video) Segmented(labels: const ['파일 올리기', '유튜브 링크'], index: _youtube ? 1 : 0, onChanged: _busy ? (_) {} : (i) => setState(() => _youtube = i == 1)),
        const SizedBox(height: 12),
        if (_youtube) ...[
          TextField(
            controller: _yt,
            enabled: !_busy,
            keyboardType: TextInputType.url,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'https://youtu.be/...',
              errorText: _yt.text.trim().isNotEmpty && _ytId == null ? '유튜브 영상 주소를 확인해 주세요. 재생 목록 · 채널 주소는 넣을 수 없어요.' : null,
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
                hintText: '영상 길이 (예: 4:30)',
                errorText: _ytLen.text.trim().isNotEmpty && parseLength(_ytLen.text) == null ? '4:30처럼 분:초로 적어 주세요.' : null,
              ),
            ),
            const Note('금액을 정하려고 영상 길이를 받아요. 유튜브에 보이는 길이를 그대로 적어 주세요.'),
          ],
          const Note('‘비공개’ 영상은 재생되지 않으니 ‘일부 공개’로 올려 주세요. 선생님이 앱 안에서 재생하며 코멘트해요.'),
          if (_anon)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _faceOk,
              onChanged: _busy ? null : (v) => setState(() => _faceOk = v ?? false),
              title: const Text('얼굴이 나오지 않는 영상이에요', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              subtitle: const Text('유튜브 영상은 자동으로 가릴 수 없어서 익명으로 보낼 때 확인을 받아요.', style: TextStyle(fontSize: 12)),
            ),
        ] else ...[
          Row(children: [
            Expanded(child: OutlinedButton.icon(onPressed: _busy ? null : _pick, icon: const Icon(Icons.folder_open, size: 18), label: const Text('기기에서 고르기'))),
          ]),
          if (_file != null) Note('${_file!.name} · ${bytesText(_file!.size)}', color: Palette.ink),
          if (_video) const Note('영상 길이 · 용량 상한은 서버 설정을 따르고, 넘으면 바로 알려 드려요.'),
          if (_video)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _blur || _anon,
              onChanged: _busy || _anon ? null : (v) => setState(() => _blur = v ?? false),
              title: const Text('얼굴 모자이크', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              subtitle: const Text('영상 속 얼굴을 자동으로 가려요. 처리에 시간이 걸릴 수 있고, 끝나면 확인하고 제출해요. 성악 · 관악처럼 입 모양을 봐야 하면 끄는 것을 권해요.',
                  style: TextStyle(fontSize: 12)),
            ),
        ],
      ],
      SectionHeader(_needPiece ? '2. 곡 정보' : '2. 곡 정보 (선택)'),
      TextField(controller: _composer, maxLength: 60, decoration: const InputDecoration(labelText: '작곡가', hintText: '예) 쇼팽')),
      const SizedBox(height: 8),
      TextField(controller: _piece, maxLength: 100, onChanged: (_) => setState(() {}), decoration: InputDecoration(labelText: _needPiece ? '곡명 *' : '곡명', hintText: '예) 발라드 1번')),
      const SizedBox(height: 8),
      TextField(controller: _movement, maxLength: 60, decoration: const InputDecoration(labelText: '악장 · 부분 (선택)', hintText: '예) 1악장 처음~32마디')),
      if (s['perMinuteKrw'] != null) Note('기본 ${(s['length'] as Map?)?['includedMin'] ?? 4}분까지이고, 넘으면 1분당 ${won(s['perMinuteKrw'] as num?)}이 더해져요. 길이는 올리면 자동으로 재요.'),
      const SizedBox(height: 10),
      const Text('목적', style: TextStyle(fontWeight: FontWeight.w700)),
      const SizedBox(height: 6),
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final (k, n) in _purposes) PickChip(n, selected: _purpose == k, onTap: () => setState(() => _purpose = _purpose == k ? null : k)),
      ]),
      const SectionHeader('3. 선생님께 질문 (선택 · 500자)'),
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
        decoration: const InputDecoration(hintText: '좋은 예) 2페이지 왼손 아르페지오가 뭉개져요. 손 모양을 봐 주세요.'),
      ),
      const SectionHeader('4. 항목별 점수'),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        value: _wantScores,
        onChanged: (v) => setState(() => _wantScores = v),
        title: const Text('점수도 받기 (추가 비용 없음)', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        subtitle: const Text('정확성 · 리듬 · 음색 · 페달 · 해석을 100점 만점으로 받아요.', style: TextStyle(fontSize: 12)),
      ),
      const SectionHeader('5. 악보 (선택 · PDF나 사진)'),
      OutlinedButton.icon(
        onPressed: _busy && _readyMediaId == null
            ? null
            : () => runAction(context, () async {
                  final f = await pickFromDevice(PickKind.score);
                  if (f != null) setState(() => _score = f);
                }),
        icon: const Icon(Icons.description_outlined, size: 18),
        label: Text(_score == null ? '악보 고르기' : _score!.name, overflow: TextOverflow.ellipsis),
      ),
      const Note('선생님이 이 악보 위에 직접 필기해 드려요.'),
      const SectionHeader('확인'),
      KeyValues([
        ('보내는 이름', _anon ? '익명' : '내 이름'),
        ('곡', [_composer.text.trim(), _piece.text.trim(), _movement.text.trim()].where((x) => x.isNotEmpty).join(' · ')),
        ('목적', _purposes.where((x) => x.$1 == _purpose).map((x) => x.$2).firstOrNull ?? '-'),
        ('점수', _wantScores ? '받기' : '안 받기'),
        (_beforePay ? '기본 금액' : '결제 금액', won((_beforePay ? s['priceKrw'] : o['amountKrw']) as num?)),
      ]),
    ]);
  }
}
