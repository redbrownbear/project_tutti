-- 2026-12-10 사용자 결정: 화상 레슨 녹화 · 녹음(브라우저에서 내 기기에 저장)은 유지하고, 관리자 정책으로 끌 수 있게 한다. 기본 켬.
insert into app_settings (key, value) values ('lesson_recording_enabled', 'true') on conflict (key) do nothing;
