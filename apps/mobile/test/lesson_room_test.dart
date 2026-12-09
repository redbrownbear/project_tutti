import 'package:flutter_test/flutter_test.dart';

import 'package:lessonnote/features/lesson/lesson_room_screen.dart';

void main() {
  Map<String, dynamic> order({String status = 'scheduled', String mode = 'online', DateTime? opens, DateTime? closes}) => {
        'status': status,
        'lesson': {
          'mode': mode,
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
}
