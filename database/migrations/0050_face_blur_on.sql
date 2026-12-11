-- 2026-12-11 사용자 결정: 얼굴 모자이크는 올리기 화면의 버튼으로 다시 고를 수 있게 한다(자동 처리기 사용, 관리자가 끌 수 있음)
update app_settings set value = 'true', updated_at = now() where key = 'face_blur_auto_enabled';
insert into app_settings (key, value) values ('face_blur_auto_enabled', 'true') on conflict (key) do nothing;
