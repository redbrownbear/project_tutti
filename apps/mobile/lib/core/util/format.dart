/// 화면 글자 만들기(금액 · 날짜 · 시간). 웹 shared/ui.js의 won · dateText · msText와 같은 규칙.
library;

import '../i18n/i18n.dart';

String won(num? n) {
  if (n == null) return '-';
  final neg = n < 0;
  final s = n.abs().round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return tr('common.won', {'n': '${neg ? '-' : ''}$b'});
}

/// 1만 원 단위면 "5만 원", 아니면 "52,000원"
String wonShort(num? n) {
  if (n == null) return '-';
  if (n >= 10000 && n % 10000 == 0) return tr('common.won_10k', {'n': n ~/ 10000, 'full': won(n).replaceAll(RegExp(r'[^\d,]'), '')});
  return won(n);
}

DateTime? parseTime(Object? iso) => iso is String ? DateTime.tryParse(iso)?.toLocal() : null;

String _p(int n) => n.toString().padLeft(2, '0');
/// "12월 10일" / withTime: "12월 10일 (수) 14:30" — 모양은 문구 테이블(date.*)이 언어마다 정한다
String dateText(Object? iso, {bool withTime = false}) {
  final d = parseTime(iso);
  if (d == null) return '';
  final day = tr('date.month_day', {'m': d.month, 'd': d.day, 'mon': tr('date.months').split(',')[d.month - 1]});
  return withTime ? '$day (${tr('date.weekdays').split(',')[d.weekday - 1]}) ${_p(d.hour)}:${_p(d.minute)}' : day;
}

String hm(DateTime d) => '${_p(d.hour)}:${_p(d.minute)}';

/// 2026-12-10 (KST 날짜 문자열, 레슨 시간 조회용)
String ymd(DateTime d) => '${d.year}-${_p(d.month)}-${_p(d.day)}';

/// 영상 시간 표시 "1:05"
String msText(num? ms) {
  if (ms == null) return '';
  final s = (ms / 1000).floor();
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  return h > 0 ? '$h:${_p(m)}:${_p(s % 60)}' : '$m:${_p(s % 60)}';
}

String bytesText(num? n) {
  if (n == null) return '';
  if (n < 1024) return '${n}B';
  if (n < 1024 * 1024) return '${(n / 1024).toStringAsFixed(0)}KB';
  if (n < 1024 * 1024 * 1024) return '${(n / 1024 / 1024).toStringAsFixed(1)}MB';
  return '${(n / 1024 / 1024 / 1024).toStringAsFixed(2)}GB';
}

/// 마감까지 남은 날 "D-3" · 지났으면 "마감 지남"
String? dDay(Object? iso, {DateTime? now}) {
  final d = parseTime(iso);
  if (d == null) return null;
  final n = now ?? DateTime.now();
  final days = DateTime(d.year, d.month, d.day).difference(DateTime(n.year, n.month, n.day)).inDays;
  if (d.isBefore(n)) return tr('date.closed');
  return days == 0 ? 'D-day' : 'D-$days';
}
