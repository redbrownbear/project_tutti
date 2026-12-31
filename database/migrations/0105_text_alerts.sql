-- 알림톡 · 문자 자동 발송(2026-12-29 사용자: 솔라피, "API넣으면 작동할 수 있게").
-- 알림함(notifications)에 쌓인 알림 가운데 event가 있는 것만 예약 작업(/jobs/push)이 문자로도 보낸다(푸시와 같은 아웃박스 방식).
alter table notifications
  add column event      text,
  add column text_state text check (text_state in ('sent', 'skipped', 'failed')),
  add column text_at    timestamptz;
create index notifications_text_pending_idx on notifications(created_at) where event is not null and text_state is null;

-- 알림 종류마다 카카오에 승인받은 템플릿 id와 켬 · 끔. 행이 없으면 켬 · 템플릿 없음(문자로 보냄)
create table text_alert_settings (
  event        text primary key,
  template_id  text check (char_length(template_id) between 1 and 100),
  enabled      boolean not null default true,
  updated_by   uuid references users(id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- 보낸 기록. 전화번호는 끝 4자리만, 본문은 남기지 않는다
create table text_messages (
  id               uuid primary key default gen_random_uuid(),
  notification_id  uuid references notifications(id) on delete set null,
  user_id          uuid references users(id) on delete cascade,
  event            text not null,
  channel          text not null check (channel in ('alimtalk', 'sms')),
  provider         text not null,
  phone_last4      text,
  -- sent: 업체가 접수함, failed: 업체가 거절함, unknown: 응답을 못 받음(다시 보내지 않는다), skipped: 보내지 않음
  state            text not null check (state in ('sent', 'failed', 'unknown', 'skipped')),
  provider_ref     text,
  note             text,
  created_at       timestamptz not null default now()
);
create index text_messages_created_idx on text_messages(created_at desc, id desc);

-- 전체 스위치(기본 끔). 개발 환경에서는 text_test_numbers에 적은 번호로만 나간다
insert into app_settings (key, value) values ('text_alerts_enabled', 'false') on conflict (key) do nothing;
