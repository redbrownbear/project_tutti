import 'dart:async';

import 'package:livekit_client/livekit_client.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/i18n/i18n.dart';

/// 화상 레슨 입장 가능 여부. 서버가 내려 준 입장 시간(lesson.room)으로 버튼을 켜고 끈다 — 실제 확인은 서버가 다시 한다.
({bool ok, String? text}) lessonRoomState(Json order) {
  final lesson = order['lesson'] as Json?;
  if (lesson == null) return (ok: false, text: null);
  final room = (lesson['room'] as Json?) ?? const {};
  // 테스트 모드(관리자 정책): 신청만 하면 확정 · 결제 전에도 바로 입장
  if (room['testMode'] == true && const ['awaiting_confirmation', 'pending_payment', 'scheduled'].contains(order['status'])) {
    return (ok: true, text: tr('room.008'));
  }
  if (lesson['mode'] != 'online' || order['status'] != 'scheduled') return (ok: false, text: null);
  // 먼저 결제한 레슨은 선생님이 확정해야 방이 열린다(서버도 막는다)
  if (lesson['confirmedAt'] == null) return (ok: false, text: tr('app.lesson_room.001'));
  final now = DateTime.now();
  final opens = DateTime.tryParse('${room['opensAt'] ?? ''}');
  final closes = DateTime.tryParse('${room['closesAt'] ?? ''}');
  if (opens != null && now.isBefore(opens)) return (ok: false, text: tr('app.lesson_room.002', {'String': _when(room['opensAt'] as String?)}));
  if (closes != null && now.isAfter(closes)) return (ok: false, text: tr('room.012'));
  return (ok: true, text: null);
}

String _when(String? iso) {
  final d = iso == null ? null : DateTime.tryParse(iso)?.toLocal();
  if (d == null) return '';
  String p(int n) => n.toString().padLeft(2, '0');
  return tr('app.lesson_room.003', {'month': d.month, 'day': d.day, 'hour': p(d.hour), 'minute': p(d.minute)});
}

/// 원음 모드: 잡음 제거 · 에코 제거 · 자동 음량 · 음성 분리를 끄고 고음질 모노로 보낸다.
/// 스테레오로 보내면 마이크가 한쪽 채널에만 소리를 담는 기기에서 상대가 한쪽 귀로만 듣는다(웹과 같게 모노).
AudioCaptureOptions _capture(bool pure) => pure
    ? const AudioCaptureOptions(
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        highPassFilter: false,
        voiceIsolation: false,
        typingNoiseDetection: false,
      )
    : const AudioCaptureOptions();

AudioPublishOptions _publish(bool pure) => pure
    ? const AudioPublishOptions(encoding: AudioEncoding.presetMusicHighQuality, dtx: false, red: false)
    : const AudioPublishOptions(encoding: AudioEncoding.presetSpeech);

/// 1:1 화상 레슨 방(LiveKit). arguments: 주문 id.
class LessonRoomScreen extends StatefulWidget {
  const LessonRoomScreen({super.key, required this.orderId});
  final String orderId;

  @override
  State<LessonRoomScreen> createState() => _LessonRoomScreenState();
}

class _LessonRoomScreenState extends State<LessonRoomScreen> {
  Room? _room;
  EventsListener<RoomEvent>? _events;
  bool _pure = false;
  bool _joining = false;
  bool _micOn = true;
  bool _camOn = true;
  String? _notice;

  String get _orderId => widget.orderId;
  Timer? _timer;
  String? _clock;
  bool _over = false;
  bool _toldOver = false;

  @override
  void dispose() {
    _timer?.cancel();
    _events?.dispose();
    _room?.disconnect();
    _room?.dispose();
    super.dispose();
  }

  Future<void> _join(Json order) async {
    setState(() => _joining = true);
    try {
      final join = await Api.lessonRoom(_orderId);
      final room = Room(roomOptions: const RoomOptions(adaptiveStream: true, dynacast: true));
      final events = room.createListener();
      events
        ..on<TrackSubscribedEvent>((_) => _refresh())
        ..on<TrackUnsubscribedEvent>((_) => _refresh())
        ..on<ParticipantConnectedEvent>((_) => _refresh(notice: null))
        ..on<ParticipantDisconnectedEvent>((_) => _refresh(notice: tr('app.lesson_room.004', {'order': _peer(order)})))
        ..on<RoomReconnectingEvent>((_) => _refresh(notice: tr('room.096')))
        ..on<RoomReconnectedEvent>((_) => _refresh(notice: null))
        ..on<RoomDisconnectedEvent>((_) {
          _timer?.cancel();
          if (mounted) setState(() => _room = null);
        });
      await room.connect('${join['url']}', '${join['token']}');
      _room = room;
      _events = events;
      await room.localParticipant?.setCameraEnabled(true);
      await _publishMic();
      _startTimer(room, (join['limit'] as Map?)?.cast<String, dynamic>());
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message);
    } catch (_) {
      if (mounted) toast(context, tr('app.lesson_room.005'));
    } finally {
      if (mounted) setState(() => _joining = false);
    }
  }

  /// 시간 안내(웹 room.js와 같음): 경과 시간만 보여 주고, 예정 시간이 지나면 한 번 부드럽게 알린다. 방에서 내보내지 않는다.
  void _startTimer(Room room, Json? limit) {
    if (DateTime.tryParse('${limit?['lessonStartsAt'] ?? ''}') == null) return;
    void tick() {
      final t = lessonElapsed(limit, DateTime.now());
      _clock = t?.text;
      _over = t?.over ?? false;
      if (_over && !_toldOver && mounted) {
        _toldOver = true;
        toast(context, tr('room.109'));
      }
      if (mounted) setState(() {});
    }

    _timer = Timer.periodic(const Duration(seconds: 1), (_) => tick());
    tick();
  }

  /// 마이크를 (다시) 내보낸다 — 원음 모드는 마이크 설정 자체가 달라서 트랙을 새로 만든다.
  Future<void> _publishMic() async {
    final lp = _room?.localParticipant;
    if (lp == null) return;
    for (final pub in [...lp.audioTrackPublications]) {
      await lp.removePublishedTrack(pub.sid);
    }
    final track = await LocalAudioTrack.create(_capture(_pure));
    await lp.publishAudioTrack(track, publishOptions: _publish(_pure));
    _micOn = true;
  }

  void _refresh({String? notice}) {
    if (!mounted) return;
    setState(() => _notice = notice);
  }

  String _peer(Json order) => order['myRole'] == 'expert' ? tr('common.student') : tr('common.teacher');

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('room.002'))),
      body: AsyncView<Json>(
        load: () async => (await Api.order(_orderId))['order'] as Json,
        builder: (context, order, _) => _room == null ? _lobby(order) : _inRoom(order, _room!),
      ),
    );
  }

  Widget _pureSwitch({required ValueChanged<bool> onChanged}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(tr('room.016'), style: TextStyle(fontWeight: FontWeight.w800)),
          subtitle: Text(tr('room.017'), style: TextStyle(fontSize: 12)),
          value: _pure,
          onChanged: onChanged,
        ),
        if (_pure)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            color: Palette.orangeTint,
            child: Text(tr('app.lesson_room.006'), style: TextStyle(fontSize: 13)),
          ),
      ]);

  Widget _lobby(Json order) {
    final s = (order['service'] as Json?) ?? const {};
    final lesson = (order['lesson'] as Json?) ?? const {};
    final st = lessonRoomState(order);
    return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
      Headline('${s['title'] ?? tr('room.002')}',
          lead: tr('app.lesson_room.007', {'String': _when(lesson['startsAt'] as String?), 'lesson': lesson['durationMin'] ?? '', 'order': _peer(order)})),
      const SizedBox(height: 12),
      _pureSwitch(onChanged: (v) => setState(() => _pure = v)),
      const SizedBox(height: 20),
      FilledButton(onPressed: st.ok && !_joining ? () => _join(order) : null, child: Text(_joining ? tr('app.lesson_room.008') : tr('orders.308'))),
      Note(tr('app.lesson_room.009')),
      // 2026-12-10 회의: 녹화는 서버에 저장하지 않는다 — 입장 전에 안내만
      Note(tr('app.lesson_room.010')),
      if (st.text != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(st.text!, style: const TextStyle(fontSize: 12, color: Palette.mute))),
    ]);
  }

  Widget _inRoom(Json order, Room room) {
    final remote = room.remoteParticipants.values.firstOrNull;
    final remoteVideo = remote?.videoTrackPublications.where((p) => p.subscribed).map((p) => p.track).whereType<VideoTrack>().firstOrNull;
    final localVideo = room.localParticipant?.videoTrackPublications.map((p) => p.track).whereType<VideoTrack>().firstOrNull;
    return Column(children: [
      Expanded(
        child: Container(
          color: Palette.ink,
          child: Stack(children: [
            Positioned.fill(
              child: remoteVideo != null
                  ? VideoTrackRenderer(remoteVideo)
                  : Center(child: Text(_notice ?? tr('app.lesson_room.011', {'order': _peer(order)}), style: const TextStyle(color: Colors.white70))),
            ),
            if (_clock != null)
              Positioned(
                left: 12,
                top: 12,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: _over ? Palette.orange : Colors.black54, borderRadius: BorderRadius.circular(6)),
                  child: Text(_clock!, style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600)),
                ),
              ),
            if (localVideo != null && _camOn)
              Positioned(
                right: 12,
                bottom: 12,
                width: 110,
                height: 150,
                child: ClipRRect(borderRadius: BorderRadius.circular(6), child: VideoTrackRenderer(localVideo, mirrorMode: VideoViewMirrorMode.mirror)),
              ),
          ]),
        ),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            _pureSwitch(onChanged: (v) async {
              setState(() => _pure = v);
              await runAction(context, () async {
                await _publishMic();
                if (mounted) toast(context, v ? tr('room.101') : tr('room.102'));
              });
            }),
            Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
              IconButton.filledTonal(
                icon: Icon(_micOn ? Icons.mic : Icons.mic_off),
                onPressed: () async {
                  _micOn = !_micOn;
                  await room.localParticipant?.setMicrophoneEnabled(_micOn, audioCaptureOptions: _capture(_pure));
                  setState(() {});
                },
              ),
              IconButton.filledTonal(
                icon: Icon(_camOn ? Icons.videocam : Icons.videocam_off),
                onPressed: () async {
                  _camOn = !_camOn;
                  await room.localParticipant?.setCameraEnabled(_camOn);
                  setState(() {});
                },
              ),
              IconButton.filled(
                style: IconButton.styleFrom(backgroundColor: Palette.danger),
                icon: const Icon(Icons.call_end),
                onPressed: () => room.disconnect(),
              ),
            ]),
          ]),
        ),
      ),
    ]);
  }
}

/// 방 안 시간 안내 문구(2026-12-10 회의: 칼같이 끊지 않는다). limit = 서버가 준 { lessonStartsAt, lessonEndsAt }.
/// 시작 전 'N분 뒤 시작', 시작 뒤 '시작 후 N분 지났어요', 예정 시간이 지나면 부드러운 안내를 덧붙인다.
({String text, bool over})? lessonElapsed(Json? limit, DateTime now) {
  final start = DateTime.tryParse('${limit?['lessonStartsAt'] ?? ''}');
  if (start == null) return null;
  final end = DateTime.tryParse('${limit?['lessonEndsAt'] ?? ''}');
  if (now.isBefore(start)) {
    final left = start.difference(now).inSeconds;
    return (text: tr('app.lesson_room.012', {'left': (left + 59) ~/ 60}), over: false);
  }
  final over = end != null && !now.isBefore(end);
  final min = now.difference(start).inMinutes;
  return (text: tr('app.lesson_room.013', {'min': min, 'over': over ? tr('room.107') : ''}), over: over);
}
