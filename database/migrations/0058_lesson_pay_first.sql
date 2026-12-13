-- 2026-12-12 회의 · 앱 v14: 레슨은 먼저 결제 → 선생님 수락(확정하기). 수락 기한 안에 답이 없으면 전액 자동 환불.
-- lesson_pay_first=false면 예전 흐름(선생님 확정 → 결제). 수락 기한은 회의 결정(3일), 시안 카드 문구는 24시간이라 확인 필요.
insert into app_settings (key, value) values
  ('lesson_pay_first', 'true'),
  ('lesson_accept_hours', '72')
on conflict (key) do nothing;
