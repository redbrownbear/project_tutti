-- 2026-12-10 회의: 얼굴 모자이크는 자동으로 하지 않는다. 학생이 올리기 전에 편집 앱(예: 캡컷)에서 직접 가린다.
-- 처리기(infra/media-worker) 코드는 남겨 두고, 관리자 정책으로만 다시 켤 수 있게 한다. 기본 끔.
insert into app_settings (key, value) values ('face_blur_auto_enabled', 'false') on conflict (key) do nothing;

-- 2026-12-10 회의: 코멘트 받은 원본 영상 내려받기는 사람마다 약 5번까지(정책값 media_download_limit, 값이 없으면 제한 없음).
-- 화면 안 재생(내려받기가 아닌 보기 주소)은 세지 않는다. 파일 · 사람마다 몇 번 받았는지만 센다.
create table media_downloads (
  media_id    uuid not null references media_files(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  count       integer not null default 0 check (count >= 0),
  last_at     timestamptz not null default now(),
  primary key (media_id, user_id)
);

insert into app_settings (key, value) values ('media_download_limit', '5') on conflict (key) do nothing;
