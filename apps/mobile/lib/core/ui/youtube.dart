import 'package:material_ui/material_ui.dart';
import 'package:youtube_player_iframe/youtube_player_iframe.dart';

/// 유튜브 주소 → 영상 id(11자). watch?v= · youtu.be/ · shorts/ · embed/ · live/ 를 받는다. 서버 lib/youtube.ts와 같은 규칙.
String? youtubeIdOf(String raw) {
  final u = Uri.tryParse(raw.trim());
  if (u == null || (u.scheme != 'https' && u.scheme != 'http')) return null;
  final host = u.host.toLowerCase().replaceFirst(RegExp(r'^(www|m|music)\.'), '');
  String? id;
  if (host == 'youtu.be') {
    id = u.pathSegments.isNotEmpty ? u.pathSegments.first : null;
  } else if (host == 'youtube.com' || host == 'youtube-nocookie.com') {
    if (u.path == '/watch') {
      id = u.queryParameters['v'];
    } else if (u.pathSegments.length >= 2 && const ['shorts', 'embed', 'live', 'v'].contains(u.pathSegments.first)) {
      id = u.pathSegments[1];
    }
  }
  return id != null && RegExp(r'^[A-Za-z0-9_-]{11}$').hasMatch(id) ? id : null;
}

/// 앱 안에서 유튜브 영상을 재생한다(바깥 유튜브 앱으로 넘어가지 않음).
class YoutubeView extends StatefulWidget {
  const YoutubeView(this.videoId, {super.key});
  final String videoId;

  @override
  State<YoutubeView> createState() => _YoutubeViewState();
}

class _YoutubeViewState extends State<YoutubeView> {
  late final YoutubePlayerController _c = YoutubePlayerController.fromVideoId(
    videoId: widget.videoId,
    params: const YoutubePlayerParams(showFullscreenButton: true, strictRelatedVideos: true, playsInline: true),
  );

  @override
  void didUpdateWidget(YoutubeView old) {
    super.didUpdateWidget(old);
    if (old.videoId != widget.videoId) _c.cueVideoById(videoId: widget.videoId);
  }

  @override
  void dispose() {
    _c.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: YoutubePlayer(controller: _c, aspectRatio: 16 / 9),
      );
}
