import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:image_picker/image_picker.dart' show ImagePicker, ImageSource, XFile;
import 'package:video_player/video_player.dart';

import '../api/api.dart';
import '../i18n/i18n.dart';

/// 고른 파일 하나(기기 · 앱 녹화).
class PickedFile {
  PickedFile(this.file, this.name, this.size, this.mimeType);

  final XFile file;
  final String name;
  final int size;
  final String mimeType;

  bool get isVideo => mimeType.startsWith('video/');
  bool get isAudio => mimeType.startsWith('audio/');
}

const _mimeByExt = {
  'mp4': 'video/mp4', 'mov': 'video/quicktime', 'm4v': 'video/x-m4v', 'webm': 'video/webm', '3gp': 'video/3gpp',
  'mp3': 'audio/mpeg', 'm4a': 'audio/mp4', 'aac': 'audio/aac', 'wav': 'audio/wav', 'ogg': 'audio/ogg',
  'pdf': 'application/pdf', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'heic': 'image/heic', 'webp': 'image/webp',
};

String mimeOf(String name, [String? given]) {
  if (given != null && given.isNotEmpty && given != 'application/octet-stream') return given;
  final dot = name.lastIndexOf('.');
  final ext = dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
  return _mimeByExt[ext] ?? 'application/octet-stream';
}

enum PickKind { video, audioOrVideo, score, image, any }

/// 기기에서 파일 하나 고르기. 취소하면 null.
Future<PickedFile?> pickFromDevice(PickKind kind) async {
  final PlatformFile? f = switch (kind) {
    PickKind.video => await FilePicker.pickFile(type: FileType.video),
    PickKind.image => await FilePicker.pickFile(type: FileType.image),
    PickKind.score => await FilePicker.pickFile(type: FileType.custom, allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png']),
    PickKind.audioOrVideo => await FilePicker.pickFile(
        type: FileType.custom, allowedExtensions: const ['mp4', 'mov', 'm4v', 'webm', 'mp3', 'm4a', 'aac', 'wav']),
    PickKind.any => await FilePicker.pickFile(),
  };
  if (f == null) return null;
  final x = f.xFile;
  final size = f.lengthSync() ?? await f.length() ?? await x.length();
  return PickedFile(x, f.name, size, mimeOf(f.name, x.mimeType));
}

/// 앱에서 바로 녹화(기본 카메라 앱). 권한이 없으면 오류.
Future<PickedFile?> recordVideo({Duration? maxDuration}) async {
  final x = await ImagePicker().pickVideo(source: ImageSource.camera, maxDuration: maxDuration);
  if (x == null) return null;
  return PickedFile(x, x.name, await x.length(), mimeOf(x.name, x.mimeType));
}

/// 영상 · 녹음 길이(ms). 못 읽으면 null — 서버 상한(90분) 확인에 쓴다.
Future<int?> mediaDurationMs(PickedFile f) async {
  if (!(f.isVideo || f.isAudio) || f.file.path.isEmpty) return null;
  final c = VideoPlayerController.file(File(f.file.path));
  try {
    await c.initialize().timeout(const Duration(seconds: 6));
    final ms = c.value.duration.inMilliseconds;
    return ms > 0 ? ms : null;
  } catch (_) {
    return null;
  } finally {
    unawaited(c.dispose());
  }
}

/// presign → 저장소에 직접 PUT → complete. 원본은 서버를 거치지 않는다(웹 upload.js와 같은 순서).
/// faceBlur면 서버가 얼굴을 가린 뒤에 쓸 수 있다(media.status = processing).
Future<Json> uploadMedia(PickedFile f,
    {String purpose = 'submission', bool faceBlur = false, void Function(double ratio)? onProgress, HttpClient? http}) async {
  final durationMs = await mediaDurationMs(f);
  final pre = await Api.presignUpload({
    'purpose': purpose,
    'fileName': f.name,
    'mimeType': f.mimeType,
    'sizeBytes': f.size,
    'durationMs': ?durationMs,
    if (faceBlur) 'faceBlur': true,
  });
  final upload = (pre['upload'] as Map?)?.cast<String, dynamic>() ?? const {};
  await putFile(upload, f, onProgress: onProgress, http: http);
  final done = await Api.completeUpload({'mediaId': pre['mediaId'], 'durationMs': ?durationMs});
  return (done['media'] as Map?)?.cast<String, dynamic>() ?? {'id': pre['mediaId']};
}

Future<String> uploadOne(PickedFile f, {String purpose = 'submission'}) async => '${(await uploadMedia(f, purpose: purpose))['id']}';

Future<void> putFile(Json upload, PickedFile f, {void Function(double)? onProgress, HttpClient? http}) async {
  final client = http ?? HttpClient();
  try {
    final req = await client.openUrl('${upload['method'] ?? 'PUT'}', Uri.parse('${upload['url']}'));
    for (final e in ((upload['headers'] as Map?) ?? const {}).entries) {
      req.headers.set('${e.key}', '${e.value}');
    }
    req.contentLength = f.size;
    var sent = 0;
    await req.addStream(f.file.openRead().map((chunk) {
      sent += chunk.length;
      onProgress?.call(f.size == 0 ? 1 : sent / f.size);
      return chunk;
    }));
    final res = await req.close();
    await res.drain<void>();
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw ApiException(res.statusCode, 'upload', tr('app.uploader.001', {'statusCode': res.statusCode}));
    }
  } on SocketException {
    throw ApiException(0, 'network', tr('common.network'));
  } finally {
    if (http == null) client.close();
  }
}
