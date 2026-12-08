-- 필기 피드백(시안, 2026-12-08 사용자 승인): 선생님이 악보에 펜으로 쓴 쪽별 이미지 + 평점 · 한줄평.
-- 별도 피드백 시스템을 만들지 않고 공통 코멘트 구조 안에 둔다:
--   쪽 이미지 = target_type 'general' 코멘트 + 첨부 이미지(attachment_file_id) + 쪽 번호(page_no)
--   평점 · 한줄평 = 주문당 한 줄(order_feedbacks)
-- 평점 범위 · 단위 · 한줄평 길이는 정책값(app_settings)으로 둔다.

alter table media_files drop constraint media_files_purpose_check;
alter table media_files add constraint media_files_purpose_check
  check (purpose in ('submission', 'voice_feedback', 'verification', 'profile', 'feedback_page'));

alter table comments
  add column attachment_file_id uuid references media_files(id),
  add column page_no integer check (page_no >= 1);

-- 내용: 글 · 음성 · 첨부 중 하나는 있어야 한다
alter table comments drop constraint comments_check1;
alter table comments add constraint comments_content_check
  check (nullif(btrim(body), '') is not null or voice_file_id is not null or attachment_file_id is not null);
-- 쪽 번호는 첨부 이미지가 있는 일반 코멘트에만
alter table comments add constraint comments_page_check
  check (page_no is null or (attachment_file_id is not null and target_type = 'general'));
create unique index comments_page_uq on comments(submission_id, page_no)
  where page_no is not null and deleted_at is null;

create table order_feedbacks (
  order_id    uuid primary key references orders(id) on delete cascade,
  author_id   uuid not null references users(id),
  rating      numeric(4, 1) check (rating >= 0),
  headline    text check (char_length(headline) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger order_feedbacks_updated_at before update on order_feedbacks
  for each row execute function set_updated_at();

-- 시안 기준값(사용자 승인): 평점 0~10, 0.5 단위 · 한줄평 40자
insert into app_settings (key, value) values
  ('feedback_rating', '{"max": 10, "step": 0.5}'),
  ('feedback_headline_max_chars', '40')
on conflict (key) do nothing;
