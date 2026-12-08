-- 크리틱 마감 · 자동 확정 기간 — 시안 기준 임시값(2026-12-08 사용자 승인). 확정되면 관리자 설정에서 바꾼다.
insert into app_settings (key, value) values
  ('order_feedback_deadline_hours', '120'),
  ('order_auto_confirm_days', '7')
on conflict (key) do nothing;
