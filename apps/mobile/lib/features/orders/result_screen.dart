import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:video_player/video_player.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../../core/i18n/i18n.dart';

/// 서버가 준 보기 주소(몇 분짜리)로 파일을 연다 — 이미지는 앱 안에서, 나머지는 바깥 앱으로.
Future<void> openMedia(BuildContext context, String mediaId, {bool download = false, bool image = true}) async {
  await runAction(context, () async {
    final a = await Api.mediaAccess(mediaId, download: download);
    final url = '${a['url']}';
    if (!context.mounted) return;
    if (image && !download) {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ImageViewer(url: url)));
    } else {
      await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
    }
  });
}

/// 서버가 준 내려받기 남은 횟수(downloads.remaining). 제한이 없거나 모르면 null
int? downloadsLeft(Json access) => ((access['downloads'] as Map?)?['remaining'] as num?)?.toInt();

/// 내려받기 버튼 문구: '원본 내려받기 · 4번 남음'
String downloadLabel(int? left) => left == null ? tr('viewer.download') : left > 0 ? tr('app.result.001', {'left': left}) : tr('viewer.download_used');

class ImageViewer extends StatelessWidget {
  const ImageViewer({super.key, required this.url, this.title});
  final String url;
  final String? title;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title ?? '')),
        body: InteractiveViewer(
          maxScale: 5,
          child: Center(child: Image.network(url, errorBuilder: (_, _, _) => EmptyState(title: tr('app.result.002'), body: tr('app.result.003')))),
        ),
      );
}

/// 제출물 보기 · 코멘트 결과 — 수강생은 도착한 코멘트(시간 코멘트 · 필기 악보 · 평점)를, 선생님은 작성 중(in_review)일 때 코멘트를 남긴다.
/// 피드백은 공통 구조(target_type: time / position / general)를 그대로 쓴다.
class ResultScreen extends StatefulWidget {
  const ResultScreen({super.key, required this.submissionId});
  final String submissionId;

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  Json? _s;
  Json? _order;
  List<Json> _comments = [];
  Json? _feedback;
  Object? _error;
  VideoPlayerController? _player;
  WebViewController? _yt;
  String? _imageUrl;
  /// 원본 내려받기 남은 횟수(2026-12-10 회의: 약 5번, 정책값). null이면 모르거나 제한 없음
  int? _dlLeft;
  final _body = TextEditingController();
  final _ytTime = TextEditingController();
  int _page = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _player?.dispose();
    _body.dispose();
    _ytTime.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final s = ((await Api.submission(widget.submissionId))['submission'] as Map).cast<String, dynamic>();
      final r = await Future.wait([Api.comments('${s['id']}'), Api.order('${s['orderId']}')]);
      final order = (r[1]['order'] as Map).cast<String, dynamic>();
      setState(() {
        _s = s;
        _order = order;
        _feedback = (order['feedback'] as Map?)?.cast<String, dynamic>();
        _comments = [for (final c in (r[0]['comments'] as List? ?? const [])) (c as Map).cast<String, dynamic>()];
      });
      unawaited(_openMedia(s));
    } catch (e) {
      setState(() => _error = e);
    }
  }

  Future<void> _openMedia(Json s) async {
    final media = (s['media'] as Map?)?.cast<String, dynamic>() ?? const {};
    final yt = (s['youtube'] as Map?)?.cast<String, dynamic>();
    if (yt != null) {
      final c = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..loadRequest(Uri.parse('https://www.youtube-nocookie.com/embed/${yt['id']}?playsinline=1'));
      setState(() => _yt = c);
      return;
    }
    if (media['expired'] == true) return;
    try {
      final a = await Api.mediaAccess('${media['id']}');
      final url = '${a['url']}';
      if (mounted) setState(() => _dlLeft = downloadsLeft(a));
      if (media['fileType'] == 'video' || media['fileType'] == 'audio') {
        // 서버에서 흘려 받지 않고 가진 파일(내려받은 원본, 수강생은 올린 원본)을 열어 재생한다(볼 때마다 전송 비용, 2026-12-11 결정)
        return;
      } else if (media['fileType'] == 'image') {
        setState(() => _imageUrl = url);
      }
    } catch (_) {
      // 재생 실패는 화면에 '열 수 없어요'로 남는다
    }
  }

  /// 내려받아 둔 원본 파일을 골라 화면에서 재생한다(선생님)
  Future<void> _openLocal(bool audio) async {
    final f = await FilePicker.pickFile(type: audio ? FileType.audio : FileType.video);
    final path = f?.path;
    if (path == null) return;
    final p = VideoPlayerController.file(File(path));
    await p.initialize();
    p.addListener(() => mounted ? setState(() {}) : null);
    final old = _player;
    if (mounted) setState(() => _player = p);
    await old?.dispose();
  }

  Future<void> _download(String mediaId) async {
    await runAction(context, () async {
      final a = await Api.mediaAccess(mediaId, download: true);
      if (mounted) setState(() => _dlLeft = downloadsLeft(a));
      await launchUrl(Uri.parse('${a['url']}'), mode: LaunchMode.externalApplication);
    });
  }

  bool get _expert => _s?['order']?['myRole'] == 'expert' || _order?['myRole'] == 'expert';
  // 작성 중, 또는 보낸 뒤 학생 보완 요청에 답하는 동안 고칠 수 있다(서버 규칙과 같음)
  bool get _canWrite => _expert && (_order?['status'] == 'in_review' || (_order?['status'] == 'feedback_completed' && _order?['fixRequestOpen'] == true));
  /// 평점 범위 · 단위(정책값 feedback_rating). 없으면 10점 · 0.5 단위
  double get _ratingMax => ((_order?['ratingRule'] as Map?)?['max'] as num?)?.toDouble() ?? 10;
  double get _ratingStep => ((_order?['ratingRule'] as Map?)?['step'] as num?)?.toDouble() ?? 0.5;
  bool get _waiting => !_expert && !doneStatuses.contains(_order?['status']);

  List<Json> get _pages => _comments.where((c) => c['attachment'] != null && c['pageNo'] != null).toList()
    ..sort((a, b) => (a['pageNo'] as num).compareTo(b['pageNo'] as num));
  List<Json> get _notes => _comments.where((c) => !(c['attachment'] != null && c['pageNo'] != null)).toList()
    ..sort((a, b) => ((a['atMs'] as num?) ?? -1).compareTo((b['atMs'] as num?) ?? -1));

  int? _parseTime(String t) {
    final p = t.trim().split(':');
    if (p.length < 2) return null;
    final n = p.map(int.tryParse).toList();
    if (n.any((x) => x == null)) return null;
    final secs = n.fold<int>(0, (a, b) => a * 60 + b!);
    return secs * 1000;
  }

  Future<void> _add(String type, {double? x, double? y}) async {
    final body = _body.text.trim();
    if (body.isEmpty) {
      toast(context, tr('viewer.need_body'));
      return;
    }
    final input = <String, dynamic>{'targetType': type, 'body': body};
    if (type == 'time') {
      final ms = _yt != null ? _parseTime(_ytTime.text) : _player?.value.position.inMilliseconds;
      if (ms == null) {
        toast(context, tr('app.result.004'));
        return;
      }
      input['atMs'] = ms;
    }
    if (type == 'position') input.addAll({'positionX': x, 'positionY': y});
    await runAction(context, () async {
      final r = await Api.addComment('${_s!['id']}', input);
      setState(() {
        _comments = [..._comments, (r['comment'] as Map).cast<String, dynamic>()];
        _body.clear();
      });
    });
  }

  Future<void> _delete(String id) async {
    if (!await confirmDialog(context, title: tr('viewer.delete_title'), ok: tr('lesson.delete'), danger: true)) return;
    if (!mounted) return;
    await runAction(context, () async {
      await Api.deleteComment(id);
      setState(() => _comments = _comments.where((c) => c['id'] != id).toList());
    });
  }

  Future<void> _addPage() async {
    final f = await pickFromDevice(PickKind.image);
    if (f == null || !mounted) return;
    final next = _pages.fold<int>(0, (m, c) => (c['pageNo'] as num).toInt() > m ? (c['pageNo'] as num).toInt() : m) + 1;
    toast(context, tr('app.result.005', {'next': next}));
    await runAction(context, () async {
      final id = await uploadOne(f, purpose: 'feedback_page');
      final r = await Api.addComment('${_s!['id']}', {'targetType': 'general', 'attachmentFileId': id, 'pageNo': next});
      setState(() => _comments = [..._comments, (r['comment'] as Map).cast<String, dynamic>()]);
    });
  }

  Future<void> _editFeedback() async {
    double? rating = (_feedback?['rating'] as num?)?.toDouble();
    // 항목별 점수(앱 v14): 학생이 요청했거나 이미 매긴 점수가 있으면 함께 쓴다. 비우면 빠진다
    final showScores = _s?['wantScores'] == true || _feedback?['scores'] != null;
    final scoreCtl = {
      for (final (k, _) in scoreItems) k: TextEditingController(text: '${((_feedback?['scores'] as Map?)?[k]) ?? ''}'),
    };
    final head = TextEditingController(text: '${_feedback?['headline'] ?? ''}');
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => Padding(
          padding: EdgeInsets.fromLTRB(22, 0, 22, 22 + MediaQuery.viewInsetsOf(c).bottom),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(tr('app.result.006'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            Text(rating == null ? tr('viewer.no_rating') : '${rating!.toStringAsFixed(_ratingStep < 1 ? 1 : 0)} / ${_ratingMax.toStringAsFixed(0)}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            Slider(
              value: (rating ?? 0).clamp(0, _ratingMax),
              min: 0,
              max: _ratingMax,
              divisions: (_ratingMax / _ratingStep).round(),
              activeColor: Palette.orange,
              onChanged: (v) => set(() => rating = v),
            ),
            TextButton(onPressed: () => set(() => rating = null), child: Text(tr('app.result.007'))),
            TextField(controller: head, maxLength: 40, decoration: InputDecoration(labelText: tr('viewer.headline_ph'))),
            if (showScores) ...[
              Text(_s?['wantScores'] == true ? tr('app.result.008') : tr('viewer.scores'), style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
              for (final (k, n) in scoreItems)
                Row(children: [
                  Expanded(child: Text(n)),
                  SizedBox(width: 80, child: TextField(controller: scoreCtl[k], keyboardType: TextInputType.number, textAlign: TextAlign.end)),
                ]),
              const SizedBox(height: 8),
            ],
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(tr('common.save'))),
          ]),
        ),
      ),
    );
    if (ok != true || !mounted) return;
    await runAction(context, () async {
      final scores = <String, int>{};
      for (final e in scoreCtl.entries) {
        final t = e.value.text.trim();
        if (t.isEmpty) continue;
        final v = int.tryParse(t);
        if (v == null || v < 0 || v > 100) throw ApiException(400, 'validation', tr('viewer.score_range'));
        scores[e.key] = v;
      }
      final r = await Api.saveFeedback('${_s!['orderId']}', {
        'rating': rating,
        'headline': head.text.trim().isEmpty ? null : head.text.trim(),
        if (showScores) 'scores': scores.isEmpty ? null : scores,
      });
      setState(() => _feedback = (r['feedback'] as Map?)?.cast<String, dynamic>());
      if (mounted) toast(context, tr('app.result.009'));
    });
    head.dispose();
    for (final c in scoreCtl.values) {
      c.dispose();
    }
  }

  /// 앱 v14 신청 정보: 곡 · 목적 · 익명 · 점수 요청
  String _requestInfo(Map s) {
    final piece = (s['piece'] as Map?) ?? const {};
    return [
      [piece['composer'], piece['title'], piece['movement']].whereType<String>().join(' · '),
      if (piece['purpose'] != null) tr('app.result.010', {'piece': purposeLabel[piece['purpose']] ?? piece['purpose']}),
      if (s['anonymous'] == true) tr('viewer.anonymous'),
      if (s['wantScores'] == true) tr('viewer.want_scores'),
    ].where((x) => x.isNotEmpty).join(' · ');
  }

  @override
  Widget build(BuildContext context) {
    final s = _s;
    return Scaffold(
      appBar: AppBar(title: Text(_expert ? tr('app.result.011') : tr('app.result.012'))),
      body: s == null
          ? (_error == null ? const Center(child: CircularProgressIndicator(strokeWidth: 2)) : EmptyState(title: tr('common.load_failed'), body: errorText(_error!)))
          : _body2(s),
      bottomNavigationBar: _canWrite ? _composer() : null,
    );
  }

  Widget _body2(Json s) {
    final media = (s['media'] as Map?)?.cast<String, dynamic>() ?? const {};
    final score = (s['score'] as Map?)?.cast<String, dynamic>();
    final o = _order ?? const {};
    return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
      if (o['status'] == 'feedback_completed' && !_expert)
        SoftBox(color: Palette.orangeTint, margin: EdgeInsets.only(bottom: 12), child: Text(tr('app.result.013'))),
      Headline(tr('app.result.014', {'s': s['seq'], 'media': mediaType[media['fileType']] ?? ''}), size: 19, lead: '${(o['service'] as Map?)?['title'] ?? ''}'),
      if (_requestInfo(s).isNotEmpty) Note(_requestInfo(s), color: Palette.sub),
      if ((s['note'] as String?)?.isNotEmpty ?? false) SoftBox(child: Text(tr('app.result.015', {'s': s['note']}))),
      const SizedBox(height: 14),
      _playerView(media),
      // 원본 내려받기: 선생님 · 수강생 각자 정해진 횟수만큼(받은 파일을 열어 재생)
      if (s['youtube'] == null && media['expired'] != true && (media['fileType'] == 'video' || media['fileType'] == 'audio'))
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: _dlLeft == 0 ? null : () => _download('${media['id']}'),
            icon: const Icon(Icons.download, size: 18),
            label: Text(downloadLabel(_dlLeft)),
          ),
        ),
      if (s['youtube'] != null)
        TextButton(
          onPressed: () => launchUrl(Uri.parse('${(s['youtube'] as Map)['url']}'), mode: LaunchMode.externalApplication),
          child: Text(tr('viewer.open_youtube')),
        ),
      if (score != null) ...[
        SectionHeader(tr('viewer.uploaded_score')),
        score['expired'] == true
            ? Note(tr('app.result.016'), top: 0)
            : OutlinedButton(
                onPressed: () => openMedia(context, '${score['id']}', image: score['fileType'] == 'image'),
                child: Text(score['fileType'] == 'image' ? tr('app.result.017') : tr('viewer.open_pdf')),
              ),
      ],
      SectionHeader(tr('viewer.pages_title')),
      _feedbackView(),
      SectionHeader(tr('app.result.018', {'_notes': _notes.length})),
      if (_notes.isEmpty)
        EmptyState(compact: true, title: _canWrite ? tr('viewer.no_comments_writer') : _waiting ? tr('viewer.waiting_comments') : tr('viewer.no_comments'))
      else
        for (final c in _notes) _commentTile(c),
    ]);
  }

  Widget _playerView(Json media) {
    if (media['expired'] == true) return SoftBox(child: Text(tr('app.result.019')));
    if (_yt != null) {
      return ClipRRect(borderRadius: BorderRadius.circular(Radii.control), child: AspectRatio(aspectRatio: 16 / 9, child: WebViewWidget(controller: _yt!)));
    }
    if (_imageUrl != null) {
      return LayoutBuilder(
        builder: (context, box) => GestureDetector(
          onTapUp: !_canWrite
              ? null
              : (d) {
                  final rb = context.findRenderObject() as RenderBox?;
                  if (rb == null) return;
                  _add('position', x: double.parse((d.localPosition.dx / rb.size.width).toStringAsFixed(4)), y: double.parse((d.localPosition.dy / rb.size.height).toStringAsFixed(4)));
                },
          child: Image.network(_imageUrl!, width: box.maxWidth, fit: BoxFit.fitWidth),
        ),
      );
    }
    final p = _player;
    final av = media['fileType'] == 'video' || media['fileType'] == 'audio';
    if (p == null && av) {
      return SoftBox(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(_expert
              ? tr('app.result.020')
              : tr('app.result.021')),
          const SizedBox(height: 8),
          BusyButton(_expert ? tr('viewer.open_downloaded') : tr('viewer.open_my_video'), onPressed: () => _openLocal(media['fileType'] == 'audio')),
        ]),
      );
    }
    if (p == null) return Container(height: 200, color: Palette.soft, alignment: Alignment.center, child: Text(tr('viewer.opening'), style: TextStyle(color: Palette.mute)));
    final v = p.value;
    final isAudio = media['fileType'] == 'audio';
    final dur = v.duration.inMilliseconds.toDouble();
    return Column(children: [
      if (!isAudio) ClipRRect(borderRadius: BorderRadius.circular(Radii.control), child: AspectRatio(aspectRatio: v.aspectRatio, child: VideoPlayer(p))),
      Row(children: [
        IconButton(onPressed: () => v.isPlaying ? p.pause() : p.play(), icon: Icon(v.isPlaying ? Icons.pause : Icons.play_arrow)),
        Expanded(
          child: Stack(alignment: Alignment.center, children: [
            Slider(
              value: v.position.inMilliseconds.toDouble().clamp(0, dur <= 0 ? 1 : dur),
              max: dur <= 0 ? 1 : dur,
              activeColor: Palette.ink,
              onChanged: (x) => p.seekTo(Duration(milliseconds: x.round())),
            ),
          ]),
        ),
        Text('${msText(v.position.inMilliseconds)} / ${msText(v.duration.inMilliseconds)}', style: const TextStyle(fontSize: 11.5, color: Palette.mute)),
      ]),
      if (dur > 0)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: SizedBox(
            height: 14,
            child: LayoutBuilder(
              builder: (context, box) => Stack(children: [
                for (final (i, c) in _notes.where((c) => c['atMs'] != null).indexed)
                  Positioned(
                    left: ((c['atMs'] as num) / dur).clamp(0, 1) * (box.maxWidth - 14),
                    child: GestureDetector(
                      onTap: () => p.seekTo(Duration(milliseconds: (c['atMs'] as num).toInt())),
                      child: CircleAvatar(radius: 7, backgroundColor: Palette.orange, child: Text('${i + 1}', style: const TextStyle(fontSize: 8, color: Colors.white))),
                    ),
                  ),
              ]),
            ),
          ),
        ),
    ]);
  }

  Widget _feedbackView() {
    final f = _feedback;
    final pages = _pages;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (f?['rating'] != null || f?['headline'] != null)
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          if (f?['rating'] != null) Text('${f!['rating']}', style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w700)),
          if (f?['rating'] != null) Text(' / ${_ratingMax.toStringAsFixed(0)}   ', style: const TextStyle(color: Palette.mute)),
          if (f?['headline'] != null) Expanded(child: Text('“${f!['headline']}”', style: const TextStyle(fontSize: 14.5, height: 1.5))),
        ])
      else if (!_canWrite && !_waiting)
        Note(tr('viewer.no_feedback'), top: 0),
      if (f?['scores'] is Map && (f!['scores'] as Map).isNotEmpty)
        KeyValues([for (final (k, n) in scoreItems) if ((f['scores'] as Map)[k] != null) (n, '${(f['scores'] as Map)[k]} / 100')]),
      if (_canWrite)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Wrap(spacing: 8, runSpacing: 8, children: [
            BusyButton(tr('app.result.006'), kind: BtnKind.small, onPressed: _editFeedback),
            BusyButton(tr('viewer.upload_pages'), kind: BtnKind.small, icon: Icons.add_photo_alternate_outlined, onPressed: _addPage),
          ]),
        ),
      const SizedBox(height: 10),
      if (pages.isEmpty)
        EmptyState(compact: true, title: _canWrite ? tr('viewer.no_pages_writer') : _waiting ? tr('viewer.waiting_pages') : tr('viewer.no_pages'))
      else ...[
        SizedBox(
          height: 420,
          child: PageView.builder(
            itemCount: pages.length,
            onPageChanged: (i) => setState(() => _page = i),
            itemBuilder: (context, i) => _PageImage(comment: pages[i], onDelete: _canWrite ? () => _delete('${pages[i]['id']}') : null),
          ),
        ),
        Center(child: Note(tr('app.result.022', {'_page': _page + 1, 'pages': pages.length}))),
      ],
    ]);
  }

  Widget _commentTile(Json c) {
    final type = c['targetType'];
    final label = type == 'time' ? msText(c['atMs'] as num?) : type == 'position' ? tr('viewer.at_position') : tr('home.all');
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 11),
      decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        GestureDetector(
          onTap: type == 'time' && _player != null ? () => _player!.seekTo(Duration(milliseconds: (c['atMs'] as num).toInt())).then((_) => _player!.play()) : null,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
            decoration: BoxDecoration(color: type == 'time' ? Palette.orangeTint : Palette.soft, borderRadius: BorderRadius.circular(6)),
            child: Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: type == 'time' ? Palette.orangeDark : Palette.sub)),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${c['body'] ?? (c['voice'] != null ? tr('viewer.voice') : '')}', style: const TextStyle(fontSize: 14, height: 1.55)),
            Note(dateText(c['createdAt'], withTime: true), top: 2),
          ]),
        ),
        if (_canWrite) IconButton(onPressed: () => _delete('${c['id']}'), icon: const Icon(Icons.close, size: 18, color: Palette.mute)),
      ]),
    );
  }

  Widget _composer() {
    final timed = _player != null || _yt != null;
    return BottomCta(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(
          controller: _body,
          minLines: 1,
          maxLines: 4,
          maxLength: 5000,
          decoration: InputDecoration(
            hintText: _imageUrl != null ? tr('app.result.023') : tr('viewer.ph_time'),
            counterText: '',
          ),
        ),
        const SizedBox(height: 8),
        Row(children: [
          if (_yt != null) ...[
            SizedBox(width: 74, child: TextField(controller: _ytTime, decoration: const InputDecoration(hintText: '1:05'))),
            const SizedBox(width: 8),
          ],
          if (timed) Expanded(child: BusyButton(_yt != null ? tr('app.result.024') : tr('app.result.025'), onPressed: () => _add('time'))),
          if (timed) const SizedBox(width: 8),
          Expanded(child: BusyButton(tr('app.result.026'), kind: BtnKind.secondary, onPressed: () => _add('general'))),
        ]),
      ]),
    );
  }
}

class _PageImage extends StatelessWidget {
  const _PageImage({required this.comment, this.onDelete});
  final Json comment;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final mediaId = '${(comment['attachment'] as Map)['mediaId']}';
    return Column(children: [
      Row(children: [
        Text(tr('app.result.027', {'comment': comment['pageNo']}), style: const TextStyle(fontSize: 12, color: Palette.mute)),
        const Spacer(),
        if (onDelete != null) TextButton(onPressed: onDelete, child: Text(tr('lesson.delete'))),
      ]),
      Expanded(
        child: FutureBuilder<Json>(
          future: Api.mediaAccess(mediaId),
          builder: (context, snap) {
            if (snap.hasError) return EmptyState(title: tr('app.result.002'), body: tr('app.result.003'), compact: true);
            if (!snap.hasData) return const Center(child: CircularProgressIndicator(strokeWidth: 2));
            final url = '${snap.data!['url']}';
            return GestureDetector(
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ImageViewer(url: url, title: tr('app.result.027', {'comment': comment['pageNo']})))),
              child: Container(
                decoration: BoxDecoration(border: Border.all(color: Palette.line2)),
                child: Image.network(url, fit: BoxFit.contain),
              ),
            );
          },
        ),
      ),
    ]);
  }
}
