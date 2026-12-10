-- 2026-12-10 사용자 결정: 코멘트 신청 영상은 90분 · 3GB 안쪽. 업로드 때 '얼굴 모자이크'를 고르면 서버가 처리한다.

-- 영상 상한 3GB. 설정이 이미 있으면 영상 칸만 바꾸고, 없으면 영상 설정만 넣는다(다른 유형은 정책이 정해지면 관리자가 넣는다)
update app_settings
   set value = jsonb_set(value, '{video,maxBytes}', '3221225472'::jsonb, true), updated_at = now()
 where key = 'upload_limits' and value ? 'video';
update app_settings
   set value = value || jsonb_build_object('video', jsonb_build_object(
         'maxBytes', 3221225472,
         'mimeTypes', jsonb_build_array('video/mp4', 'video/quicktime', 'video/webm'),
         'extensions', jsonb_build_array('mp4', 'mov', 'webm'))), updated_at = now()
 where key = 'upload_limits' and not (value ? 'video');
insert into app_settings (key, value)
select 'upload_limits', jsonb_build_object('video', jsonb_build_object(
         'maxBytes', 3221225472,
         'mimeTypes', jsonb_build_array('video/mp4', 'video/quicktime', 'video/webm'),
         'extensions', jsonb_build_array('mp4', 'mov', 'webm')))
 where not exists (select 1 from app_settings where key = 'upload_limits');

-- 영상 · 녹음 길이 상한(초). 90분
insert into app_settings (key, value) values ('media_max_duration_sec', '5400') on conflict (key) do nothing;

-- 얼굴 모자이크 처리 중(processing) · 처리 실패(process_failed)
alter table media_files drop constraint media_files_status_check;
alter table media_files add constraint media_files_status_check
  check (status in ('pending_upload', 'processing', 'process_failed', 'uploaded', 'expired', 'deleted', 'delete_failed'));
alter table media_files add column face_blur boolean not null default false;

-- 영상 처리 작업(지금은 얼굴 모자이크 하나). 작업기(Cloud Run Job)가 하나씩 가져가 처리한다
create table media_jobs (
  id           uuid primary key default gen_random_uuid(),
  media_id     uuid not null references media_files(id) on delete cascade,
  kind         text not null check (kind in ('face_blur')),
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts     integer not null default 0,
  last_error   text,
  progress     real,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index media_jobs_queue_idx on media_jobs (created_at) where status in ('queued', 'running');
create unique index media_jobs_media_kind_idx on media_jobs (media_id, kind);
