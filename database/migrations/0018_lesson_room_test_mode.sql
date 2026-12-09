-- 화상 레슨 테스트 모드(사용자 요청 2026-12-09): 켜져 있으면 온라인 레슨을 신청하자마자(확정 · 결제 전에도)
-- 수강생 · 선생님이 입장 시간과 상관없이 화상 레슨 방에 들어갈 수 있다. 주문 · 결제 흐름은 그대로다.
-- 정식 운영 전에 관리자 정책에서 끈다(값을 지우거나 false).
insert into app_settings (key, value) values ('lesson_room_test_mode', 'true')
on conflict (key) do nothing;
