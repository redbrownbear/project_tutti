-- 오픈 알림 신청(오픈 예정 분야) · 일정(콩쿠르 · 입시 · 오디션, 관리자 등록) · 내 목표 일정

create table open_waitlist (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references categories(id),
  user_id      uuid references users(id),
  phone        text not null check (phone ~ '^01[0-9]{8,9}$'),
  notified_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (category_id, phone)
);

create table schedules (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid references categories(id),
  kind         text not null check (kind in ('competition', 'admission', 'audition', 'other')),
  title        text not null check (char_length(title) between 1 and 200),
  starts_on    date not null,
  ends_on      date check (ends_on is null or ends_on >= starts_on),
  place        text check (place is null or char_length(place) <= 200),
  url          text check (url is null or url ~ '^https?://'),
  note         text check (note is null or char_length(note) <= 1000),
  is_active    boolean not null default true,
  created_by   uuid references users(id),
  created_at   timestamptz not null default now()
);
create index schedules_date_idx on schedules (starts_on) where is_active;

create table schedule_follows (
  user_id      uuid not null references users(id) on delete cascade,
  schedule_id  uuid not null references schedules(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, schedule_id)
);

create index audit_logs_created_idx on audit_logs (created_at desc);
