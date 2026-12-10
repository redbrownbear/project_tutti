import 'package:flutter_test/flutter_test.dart';
import 'package:lessonnote/core/ui/youtube.dart';

void main() {
  test('youtubeIdOf reads common YouTube links', () {
    for (final url in [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s',
      'https://youtu.be/dQw4w9WgXcQ?si=x',
      'https://youtube.com/shorts/dQw4w9WgXcQ',
      'https://m.youtube.com/live/dQw4w9WgXcQ',
    ]) {
      expect(youtubeIdOf(url), 'dQw4w9WgXcQ', reason: url);
    }
  });

  test('youtubeIdOf rejects other links', () {
    for (final url in ['https://vimeo.com/1', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'nope', 'https://youtu.be/short']) {
      expect(youtubeIdOf(url), isNull, reason: url);
    }
  });
}
