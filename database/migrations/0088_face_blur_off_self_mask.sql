-- 2026-12-22 사용자 결정(웹 v16 시안): 얼굴은 학생이 직접 가린 영상을 올린다 — 서버 자동 모자이크는 끈다.
-- 처리기 코드와 관리자 정책 스위치(얼굴 모자이크 버튼)는 그대로 두어, 필요하면 관리자가 다시 켤 수 있다.
update app_settings set value = 'false', updated_at = now() where key = 'face_blur_auto_enabled';
insert into app_settings (key, value) values ('face_blur_auto_enabled', 'false') on conflict (key) do nothing;
