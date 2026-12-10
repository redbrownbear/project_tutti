-- 2026-12-10 사용자 결정(웹 v4 #4 #7): 홈 큐레이션 줄 기준값 — 시안(앱 v12 · admin v6) 값으로 시드, 관리자 정책 화면에서 바꾼다.
--   curation_loved_min_reviews : '후기가 많은 선생님' 줄 최소 후기 수
--   curation_new_expert        : '새로 합류한 선생님' = 승인 후 maxDays일 안 또는 누적 코멘트 maxComments건 미만(순서는 매일 섞음)
insert into app_settings (key, value) values
  ('curation_loved_min_reviews', '100'),
  ('curation_new_expert', '{"maxDays": 90, "maxComments": 40}')
on conflict (key) do nothing;
