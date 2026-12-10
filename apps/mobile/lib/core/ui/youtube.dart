import 'package:material_ui/material_ui.dart';
import 'package:youtube_player_iframe/youtube_player_iframe.dart';

export '../util/youtube.dart' show youtubeIdOf;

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
