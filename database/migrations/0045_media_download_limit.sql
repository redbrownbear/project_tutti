-- 2026-12-10 회의: 얼굴 모자이크는 자동으로 하지 않는다. 학생이 올리기 전에 편집 앱(예: 캡컷)에서 직접 가린다.
-- 처리기(infra/media-worker) 코드는 남겨 두고, 관리자 정책으로만 다시 켤 수 있게 한다. 기본 끔.
insert into app_settings (key, value) values ('face_blur_auto_enabled', 'false') on conflict (key) do nothing;
