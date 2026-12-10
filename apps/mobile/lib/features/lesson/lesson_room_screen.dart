import 'dart:async';

import 'package:livekit_client/livekit_client.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';

/// 화상 레슨 입장 가능 여부. 서버가 내려 준 입장 시간(lesson.room)으로 버튼을 켜고 끈다 — 실제 확인은 서버가 다시 한다.
({bool ok, String? text}) lessonRoomState(Json order) {
  final lesson = order['lesson'] as Json?;
  if (lesson == null) return (ok: false, text: null);
  final room = (lesson['room'] as Json?) ?? const {};
  // 테스트 모드(관리자 정책): 신청만 하면 확정 · 결제 전에도 바로 입장
  if (room['testMode'] == true && const ['awaiting_confirmation', 'pending_payment', 'scheduled'].contains(order['status'])) {
    return (ok: true, text: '테스트 모드라 결제 없이 들어갈 수 있어요.');
  }
  if (lesson['mode'] != 'online' || order['status'] != 'scheduled') return (ok: false, text: null);
  final now = DateTime.now();
  final opens = DateTime.tryParse('${room['opensAt'] ?? ''}');
  final closes = DateTime.tryParse('${room['closesAt'] ?? ''}');
  if (opens != null && now.isBefore(opens)) return (ok: false, text: '${_when(room['opensAt'] as String?)}부터 입장할 수 있어요.');
  if (closes != null && now.isAfter(closes)) return (ok: false, text: '입장 시간이 지났어요.');
  return (ok: true, text: null);
}

String _when(String? iso) {
  final d = iso == null ? null : DateTime.tryParse(iso)?.toLocal();
  if (d == null) return '';
  String p(int n) => n.toString().padLeft(2, '0');
  return '${d.month}월 ${d.day}일 ${p(d.hour)}:${p(d.minute)}';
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
  bool _warn = false;
  bool _timeUp = false;
  final _said = <String>{};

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
        ..on<ParticipantDisconnectedEvent>((_) => _refresh(notice: '${_peer(order)}이 나갔어요. 다시 들어오면 이어져요.'))
        ..on<RoomReconnectingEvent>((_) => _refresh(notice: '연결이 끊겨 다시 잇는 중이에요'))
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
      if (mounted) toast(context, '레슨 방에 들어가지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      if (mounted) setState(() => _joining = false);
    }
  }

  /// 시간제한(웹 room.js와 같음): 남은 시간을 보여 주고, 끝나기 5분 · 1분 전에 알리고, 방이 닫히는 시각에 나간다.
  void _startTimer(Room room, Json? limit) {
    final end = DateTime.tryParse('${limit?['lessonEndsAt'] ?? ''}');
    final close = DateTime.tryParse('${limit?['closesAt'] ?? ''}');
    if (close == null) return;
    void once(String key, String text) {
      if (_said.add(key) && mounted) toast(context, text);
    }

    void tick() {
      final now = DateTime.now();
      if (end != null && now.isBefore(end)) {
        final left = end.difference(now);
        _warn = left <= const Duration(minutes: 5);
        _clock = '남은 시간 ${lessonClock(left)}';
        if (left <= const Duration(minutes: 1)) {
          once('1m', '레슨이 1분 남았어요');
        } else if (_warn) {
          once('5m', '레슨이 5분 남았어요');
        }
      } else if (now.isBefore(close)) {
        _warn = true;
        _clock = '레슨 시간 끝 · ${lessonClock(close.difference(now))} 뒤 방이 닫혀요';
        once('end', '레슨 시간이 끝났어요. 마무리해 주세요');
      } else {
        _timer?.cancel();
        _timeUp = true;
        room.disconnect();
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

  String _peer(Json order) => order['myRole'] == 'expert' ? '수강생' : '선생님';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('화상 레슨')),
      body: AsyncView<Json>(
        load: () async => (await Api.order(_orderId))['order'] as Json,
        builder: (context, order, _) => _room == null ? _lobby(order) : _inRoom(order, _room!),
      ),
    );
  }

  Widget _pureSwitch({required ValueChanged<bool> onChanged}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('원음 모드', style: TextStyle(fontWeight: FontWeight.w800)),
          subtitle: const Text('잡음 제거 · 에코 제거 · 자동 음량을 끄고 악기 소리를 고음질로 그대로 보내요.', style: TextStyle(fontSize: 12)),
          value: _pure,
          onChanged: onChanged,
        ),
        if (_pure)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            color: Palette.orangeTint,
            child: const Text('원음 모드에서는 꼭 이어폰을 써 주세요. 스피커로 들으면 상대 소리가 다시 들어가 울려요.', style: TextStyle(fontSize: 13)),
          ),
      ]);

  Widget _lobby(Json order) {
    final s = (order['service'] as Json?) ?? const {};
    final lesson = (order['lesson'] as Json?) ?? const {};
    final st = lessonRoomState(order);
    return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
      Headline('${s['title'] ?? '화상 레슨'}',
          lead: '${_when(lesson['startsAt'] as String?)} · ${lesson['durationMin'] ?? ''}분 · ${_peer(order)}과 1:1'),
      const SizedBox(height: 12),
      _pureSwitch(onChanged: (v) => setState(() => _pure = v)),
      const SizedBox(height: 20),
      if (_timeUp) const SoftBox(child: Text('레슨 시간이 끝나 방이 닫혔어요. 수고하셨어요.')),
      const SizedBox(height: 12),
      FilledButton(onPressed: st.ok && !_joining && !_timeUp ? () => _join(order) : null, child: Text(_joining ? '들어가는 중…' : '레슨 입장')),
      const Note('카메라 · 마이크를 점검하고, 가능하면 이어폰을 써 주세요. 레슨 녹화는 웹에서만 할 수 있어요.'),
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
                  : Center(child: Text(_notice ?? '${_peer(order)}을 기다리고 있어요…', style: const TextStyle(color: Colors.white70))),
            ),
            if (_clock != null)
              Positioned(
                left: 12,
                top: 12,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: _warn ? Palette.orange : Colors.black54, borderRadius: BorderRadius.circular(6)),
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
                if (mounted) toast(context, v ? '원음 모드를 켰어요. 이어폰을 써 주세요' : '원음 모드를 껐어요');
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

/// 남은 시간 "4:05" · "1:02:03"
String lessonClock(Duration d) {
  final s = d.inSeconds < 0 ? 0 : d.inSeconds;
  String p(int n) => n.toString().padLeft(2, '0');
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  return h > 0 ? '$h:${p(m)}:${p(s % 60)}' : '$m:${p(s % 60)}';
}
