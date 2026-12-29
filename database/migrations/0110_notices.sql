-- 관리자 「문의 · 공지」의 공지: 써 두고(sent_at 없음) 발송하면 받는 사람의 알림함(notifications)에 들어간다.
create table notices (
  id          uuid primary key default gen_random_uuid(),
  target      text not null check (target in ('all', 'students', 'teachers')),
  title       text not null check (char_length(title) between 1 and 100),
  body        text not null check (char_length(body) between 1 and 2000),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_by     uuid references users(id) on delete set null,
  sent_at     timestamptz,
  sent_count  integer not null default 0 check (sent_count >= 0)
);
create trigger notices_updated_at before update on notices for each row execute function set_updated_at();
