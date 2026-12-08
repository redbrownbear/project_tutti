-- 푸시 알림(FCM). 앱 · 웹이 로그인 뒤 기기 토큰을 등록하고, 예약 작업(/jobs/push)이 알림함에 쌓인 알림을 보낸다.

-- 기기 토큰. 한 토큰은 한 사람 것 — 다른 계정으로 다시 로그인하면 그 사람에게 옮겨 간다
create table push_tokens (
  token         text primary key check (char_length(token) between 10 and 4096),
  user_id       uuid not null references users(id) on delete cascade,
  platform      text not null check (platform in ('web', 'android', 'ios')),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index push_tokens_user_idx on push_tokens(user_id);

-- 알림 발송 상태. 비어 있으면 아직 안 보냄. 이 마이그레이션 전에 쌓인 알림은 보내지 않는다
alter table notifications
  add column push_state text check (push_state in ('sent', 'skipped', 'failed')),
  add column pushed_at  timestamptz;
update notifications set push_state = 'skipped', pushed_at = now();
create index notifications_push_pending_idx on notifications(created_at) where push_state is null;
