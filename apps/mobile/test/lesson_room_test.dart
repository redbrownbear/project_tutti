import 'package:flutter_test/flutter_test.dart';

import 'package:lessonnote/features/lesson/lesson_room_screen.dart';

void main() {
  Map<String, dynamic> order({String status = 'scheduled', String mode = 'online', DateTime? opens, DateTime? closes, bool confirmed = true}) => {
        'status': status,
        'lesson': {
          'mode': mode,
          'confirmedAt': confirmed ? '2026-12-01T00:00:00Z' : null,
          'room': {'opensAt': opens?.toUtc().toIso8601String(), 'closesAt': closes?.toUtc().toIso8601String()},
        },
      };
  final now = DateTime.now();

  test('화상 레슨 입장: 온라인 · 결제 완료 · 입장 시간 안에서만 켜진다', () {
    expect(lessonRoomState(order(opens: now.subtract(const Duration(minutes: 1)), closes: now.add(const Duration(hours: 1)))).ok, isTrue);
    final early = lessonRoomState(order(opens: now.add(const Duration(hours: 2))));
    expect(early.ok, isFalse);
    expect(early.text, contains('부터 입장할 수 있어요'));
    expect(lessonRoomState(order(closes: now.subtract(const Duration(minutes: 1)))).text, '입장 시간이 지났어요.');
    // 대면 레슨 · 결제 전은 버튼 자체가 없다
    expect(lessonRoomState(order(mode: 'offline')), (ok: false, text: null));
    expect(lessonRoomState(order(status: 'pending_payment')), (ok: false, text: null));
    // 정책값이 없으면 결제 완료 동안 언제든
    expect(lessonRoomState(order()).ok, isTrue);
    // 먼저 결제했지만 선생님이 아직 확정하지 않았으면 닫혀 있다
    expect(lessonRoomState(order(confirmed: false)), (ok: false, text: '선생님이 확정하면 입장할 수 있어요.'));
  });

  test('테스트 모드: 확정 · 결제 전에도 입장, 취소는 막는다', () {
    Map<String, dynamic> t(String status) => {
          'status': status,
          'lesson': {'mode': 'online', 'room': {'testMode': true, 'opensAt': now.add(const Duration(days: 3)).toUtc().toIso8601String()}},
        };
    expect(lessonRoomState(t('awaiting_confirmation')).ok, isTrue);
    expect(lessonRoomState(t('pending_payment')).ok, isTrue);
    expect(lessonRoomState(t('cancelled')).ok, isFalse);
  });

  test('방 안 시간 안내: 경과 시간만, 예정 시간이 지나도 안내만 한다', () {
    final start = DateTime.utc(2026, 12, 11, 10);
    final limit = {'lessonStartsAt': start.toIso8601String(), 'lessonEndsAt': start.add(const Duration(minutes: 60)).toIso8601String()};
    expect(lessonElapsed(limit, start.subtract(const Duration(minutes: 4, seconds: 30)))?.text, '5분 뒤 시작');
    expect(lessonElapsed(limit, start.add(const Duration(minutes: 12, seconds: 40))), (text: '시작 후 12분 지났어요', over: false));
    final late = lessonElapsed(limit, start.add(const Duration(minutes: 65)))!;
    expect(late.over, isTrue);
    expect(late.text, '시작 후 65분 지났어요 · 예정 시간이 지났어요 · 마무리는 선생님이 정해요');
    expect(lessonElapsed(null, start), isNull);
  });
}
