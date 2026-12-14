import 'package:flutter_test/flutter_test.dart';
import 'package:lessonnote/core/i18n/i18n.dart';
import 'package:lessonnote/core/i18n/strings.g.dart';
import 'package:lessonnote/core/util/format.dart';
import 'package:lessonnote/core/util/labels.dart';

void main() {
  tearDown(() => i18n.lang = 'ko');

  test('문구 테이블: 모든 언어가 같은 키를 가진다', () {
    final ko = kStrings['ko']!.keys.toSet();
    for (final l in kLangs) {
      expect(kStrings[l]!.keys.toSet(), ko, reason: l);
    }
  });

  test('tr: 자리표시 채우기 · 없는 키는 키 그대로', () {
    expect(tr('common.won', {'n': '5,000'}), '5,000원');
    expect(tr('no.such_key'), 'no.such_key');
  });

  test('영어로 바꾸면 금액 · 날짜 · 상태 이름도 영어', () {
    i18n.lang = 'en';
    expect(won(50000), '₩50,000');
    expect(wonShort(50000), '₩50,000');
    expect(dateText('2026-12-10T05:30:00Z'), startsWith('Dec '));
    expect(statusOf('paid').buyer, 'Paid');
    expect(tr('home.teacher_count', {'n': 1}), '1 teacher');
    expect(tr('home.teacher_count', {'n': 2}), '2 teachers');
    i18n.lang = 'ko';
    expect(wonShort(50000), '5만 원');
    expect(statusOf('paid').buyer, '결제 완료');
  });
}
