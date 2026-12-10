-- 레슨 미리 볼 자료(web v4 #18): 악보 · 영상 · 메모 · 유튜브 링크. 그 예약의 수강생 · 선생님이 함께 본다.
-- 파일 원본은 비공개 버킷(media_files, 용도 lesson_material), 여기는 연결만.

alter table media_files drop constraint media_files_purpose_check;
alter table media_files add constraint media_files_purpose_check
  check (purpose in ('submission', 'voice_feedback', 'verification', 'profile', 'feedback_page', 'note_page', 'lesson_material'));

create table lesson_materials (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references orders(id) on delete cascade,
  uploader_id    uuid references users(id) on delete set null,
  kind           text not null check (kind in ('score', 'video', 'memo', 'youtube')),
  title          text check (char_length(title) <= 100),
  media_file_id  uuid references media_files(id) on delete cascade,
  youtube_url    text check (char_length(youtube_url) <= 300),
  memo           text check (char_length(memo) <= 2000),
  created_at     timestamptz not null default now(),
  check (
    (kind = 'youtube' and youtube_url is not null) or
    (kind = 'memo' and (memo is not null or media_file_id is not null)) or
    (kind in ('score', 'video') and media_file_id is not null)
  )
);
create index lesson_materials_order_idx on lesson_materials(order_id, created_at);
create index lesson_materials_media_idx on lesson_materials(media_file_id) where media_file_id is not null;
