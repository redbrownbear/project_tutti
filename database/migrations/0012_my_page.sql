-- 마이 페이지(시안 web_v2): 내 정보(수강생 프로필) · 찜한 선생님 · 알림함 · 알림 설정 · 1:1 문의 · 신고(소개 영상 · 리뷰 포함).

-- 수강생 프로필: 악기(분야) · 목표 태그 · 수준. 선생님이 코멘트할 때 참고한다
create table student_profiles (
  user_id       uuid primary key references users(id) on delete cascade,
  category_ids  uuid[] not null default '{}',
  goals         text[] not null default '{}',
  level         text check (char_length(level) <= 30),
  updated_at    timestamptz not null default now()
);
create trigger student_profiles_updated_at before update on student_profiles
  for each row execute function set_updated_at();

-- 찜한 선생님
create table favorites (
  user_id     uuid not null references users(id) on delete cascade,
  expert_id   uuid not null references expert_profiles(user_id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, expert_id)
);
create index favorites_user_idx on favorites(user_id, created_at desc);

-- 알림함. kind: order(코멘트 도착 · 자료 요청 · 결제 · 레슨 · 환불) / notice(공지)
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null check (kind in ('order', 'notice')),
  title       text not null,
  body        text,
  link        text,          -- 웹 화면 주소(#/orders/...)
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on notifications(user_id, created_at desc, id desc);
create index notifications_unread_idx on notifications(user_id) where read_at is null;

-- 알림 받기 설정. 행이 없으면 기본값(브라우저 · 알림톡 켬, 마케팅 · 야간 끔). 마케팅 · 야간은 동의 시각을 남긴다
create table notification_settings (
  user_id               uuid primary key references users(id) on delete cascade,
  browser               boolean not null default true,
  alimtalk              boolean not null default true,
  marketing             boolean not null default false,
  marketing_agreed_at   timestamptz,
  night                 boolean not null default false,
  night_agreed_at       timestamptz,
  updated_at            timestamptz not null default now()
);
create trigger notification_settings_updated_at before update on notification_settings
  for each row execute function set_updated_at();

-- 1:1 문의
create table inquiries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id),
  category     text not null check (category in ('order', 'payment', 'account', 'teacher', 'etc')),
  title        text not null check (char_length(title) between 1 and 100),
  body         text not null check (char_length(body) between 1 and 3000),
  order_id     uuid references orders(id),
  status       text not null default 'open' check (status in ('open', 'answered', 'closed')),
  answer       text,
  answered_by  uuid references users(id),
  answered_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index inquiries_user_idx on inquiries(user_id, created_at desc);
create index inquiries_status_idx on inquiries(status, created_at);
create trigger inquiries_updated_at before update on inquiries
  for each row execute function set_updated_at();

-- 자주 묻는 질문(관리자가 올린다)
create table faqs (
  id          uuid primary key default gen_random_uuid(),
  category    text not null default 'etc',
  question    text not null,
  answer      text not null,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger faqs_updated_at before update on faqs
  for each row execute function set_updated_at();

-- 신고 대상에 리뷰 · 소개 영상 · 코멘트 노트를 더한다(시안: 선생님 · 리뷰 · 소개 영상 신고)
alter table reports drop constraint reports_target_type_check;
alter table reports add constraint reports_target_type_check
  check (target_type in ('user', 'expert', 'order', 'submission', 'comment', 'review', 'intro_video', 'note'));
create unique index reports_open_once_idx on reports(reporter_id, target_type, target_id) where status in ('open', 'reviewing');
