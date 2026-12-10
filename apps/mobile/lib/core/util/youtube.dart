/// 유튜브 링크 → 11자 영상 id. watch?v= · youtu.be/ · shorts/ · embed/ · live/만, 재생 목록 · 채널은 null.
/// 서버 lib/youtube.ts · 웹 youtube.js와 같은 규칙.
String? youtubeIdOf(String? raw) {
  final u = Uri.tryParse((raw ?? '').trim());
  if (u == null || (u.scheme != 'https' && u.scheme != 'http')) return null;
  final host = u.host.toLowerCase().replaceFirst(RegExp(r'^(www|m|music)\.'), '');
  String? id;
  if (host == 'youtu.be') {
    id = u.pathSegments.isNotEmpty ? u.pathSegments.first : null;
  } else if (host == 'youtube.com' || host == 'youtube-nocookie.com') {
    if (u.path == '/watch') {
      id = u.queryParameters['v'];
    } else {
      id = RegExp(r'^/(shorts|embed|live|v)/([^/?#]+)').firstMatch(u.path)?.group(2);
    }
  }
  return id != null && RegExp(r'^[A-Za-z0-9_-]{11}$').hasMatch(id) ? id : null;
}
