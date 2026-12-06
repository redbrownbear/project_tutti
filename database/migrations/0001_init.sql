-- 첫 스키마. 테이블 설명은 docs/architecture/data-model.md

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 사용자 · 역할 ---------------------------------------------------------

create table users (
  id            uuid primary key default gen_random_uuid(),
  firebase_uid  text not null unique,
  email         text,
  display_name  text,
  status        text not null default 'active'
                check (status in ('active', 'suspended', 'deleted')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create trigger users_updated_at before update on users
  for each row execute function set_updated_at();

create table user_roles (
  user_id     uuid not null references users(id) on delete cascade,
  role        text not null check (role in ('user', 'expert', 'admin')),
  granted_by  uuid references users(id),
  granted_at  timestamptz not null default now(),
  primary key (user_id, role)
);

create table devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  fcm_token     text not null unique,
  platform      text not null check (platform in ('android', 'ios', 'web')),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index devices_user_idx on devices(user_id);

-- 카테고리 · 전문가 -----------------------------------------------------

create table categories (
  id           uuid primary key default gen_random_uuid(),
  parent_id    uuid references categories(id),
  slug         text not null unique,
  name         text not null,
  media_types  text[] not null default '{}'
               check (media_types <@ array['audio', 'video', 'image', 'document', 'other']),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index categories_parent_idx on categories(parent_id);
create trigger categories_updated_at before update on categories
  for each row execute function set_updated_at();

create table expert_profiles (
  user_id      uuid primary key references users(id) on delete cascade,
  headline     text,
  bio          text,
  status       text not null default 'draft'
               check (status in ('draft', 'pending', 'approved', 'rejected', 'suspended')),
  reviewed_by  uuid references users(id),
  reviewed_at  timestamptz,
  review_note  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger expert_profiles_updated_at before update on expert_profiles
  for each row execute function set_updated_at();

create table expert_categories (
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  category_id  uuid not null references categories(id),
  primary key (expert_id, category_id)
);

-- 파일 메타데이터 (원본은 GCS 비공개 버킷) ------------------------------

create table media_files (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references users(id),
  purpose            text not null
                     check (purpose in ('submission', 'voice_feedback', 'verification', 'profile')),
  storage_path       text not null unique,
  file_type          text not null
                     check (file_type in ('audio', 'video', 'image', 'document', 'other')),
  mime_type          text not null,
  file_size          bigint not null check (file_size >= 0),
  duration_ms        integer check (duration_ms >= 0),
  width              integer check (width > 0),
  height             integer check (height > 0),
  status             text not null default 'pending_upload'
                     check (status in ('pending_upload', 'uploaded', 'expired', 'deleted', 'delete_failed')),
  uploaded_at        timestamptz,
  expires_at         timestamptz,
  deleted_at         timestamptz,
  delete_attempts    integer not null default 0 check (delete_attempts >= 0),
  last_delete_error  text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status <> 'deleted' or deleted_at is not null)
);
create index media_files_owner_idx on media_files(owner_id);
-- 만료 · 삭제 작업이 훑는 대상
create index media_files_expiry_idx on media_files(expires_at)
  where status in ('uploaded', 'expired', 'delete_failed');
create trigger media_files_updated_at before update on media_files
  for each row execute function set_updated_at();

create table expert_verifications (
  id                uuid primary key default gen_random_uuid(),
  expert_id         uuid not null references expert_profiles(user_id) on delete cascade,
  kind              text not null,
  title             text not null,
  description       text,
  evidence_file_id  uuid references media_files(id),
  status            text not null default 'pending'
                    check (status in ('pending', 'verified', 'rejected')),
  reviewed_by       uuid references users(id),
  reviewed_at       timestamptz,
  review_note       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (status = 'pending' or (reviewed_by is not null and reviewed_at is not null))
);
create index expert_verifications_expert_idx on expert_verifications(expert_id);
create trigger expert_verifications_updated_at before update on expert_verifications
  for each row execute function set_updated_at();

create table expert_services (
  id           uuid primary key default gen_random_uuid(),
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  category_id  uuid not null references categories(id),
  title        text not null,
  description  text,
  media_type   text not null
               check (media_type in ('audio', 'video', 'image', 'document', 'other')),
  price_krw    bigint not null check (price_krw >= 0),
  status       text not null default 'active'
               check (status in ('active', 'paused', 'deleted')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index expert_services_expert_idx on expert_services(expert_id);
create index expert_services_category_idx on expert_services(category_id) where status = 'active';
create trigger expert_services_updated_at before update on expert_services
  for each row execute function set_updated_at();

create table user_expert_links (
  user_id         uuid not null references users(id) on delete cascade,
  expert_id       uuid not null references expert_profiles(user_id) on delete cascade,
  first_order_at  timestamptz not null default now(),
  last_order_at   timestamptz not null default now(),
  order_count     integer not null default 0 check (order_count >= 0),
  primary key (user_id, expert_id),
  check (user_id <> expert_id)
);
create index user_expert_links_expert_idx on user_expert_links(expert_id);

-- 주문 · 제출물 · 피드백 ------------------------------------------------

create table orders (
  id                uuid primary key default gen_random_uuid(),
  buyer_id          uuid not null references users(id),
  expert_id         uuid not null references expert_profiles(user_id),
  service_id        uuid not null references expert_services(id),
  -- 주문 당시 서비스 제목 · 가격 등. 서비스를 나중에 고쳐도 주문 내용은 그대로
  service_snapshot  jsonb not null,
  amount_krw        bigint not null check (amount_krw >= 0),
  status            text not null default 'pending_payment'
                    check (status in ('pending_payment', 'paid', 'waiting_submission', 'submitted',
                                      'in_review', 'feedback_completed', 'completed', 'cancelled',
                                      'refund_requested', 'refunded')),
  paid_at           timestamptz,
  completed_at      timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (buyer_id <> expert_id)
);
create index orders_buyer_idx on orders(buyer_id, created_at desc);
create index orders_expert_idx on orders(expert_id, created_at desc);
create trigger orders_updated_at before update on orders
  for each row execute function set_updated_at();

create table order_status_history (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references orders(id) on delete cascade,
  from_status  text,
  to_status    text not null,
  actor_id     uuid references users(id),
  reason       text,
  created_at   timestamptz not null default now()
);
create index order_status_history_order_idx on order_status_history(order_id, id);

create table submissions (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references orders(id) on delete cascade,
  submitter_id   uuid not null references users(id),
  media_file_id  uuid not null references media_files(id),
  seq            integer not null check (seq >= 1),
  note           text,
  created_at     timestamptz not null default now(),
  unique (order_id, seq)
);

create table comments (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references submissions(id) on delete cascade,
  author_id      uuid not null references users(id),
  target_type    text not null check (target_type in ('time', 'position', 'general')),
  at_ms          integer check (at_ms >= 0),
  end_ms         integer,
  position_x     double precision check (position_x between 0 and 1),
  position_y     double precision check (position_y between 0 and 1),
  body           text,
  voice_file_id  uuid references media_files(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  check (
    (target_type = 'time'
      and at_ms is not null and position_x is null and position_y is null
      and (end_ms is null or end_ms > at_ms))
    or (target_type = 'position'
      and position_x is not null and position_y is not null and at_ms is null and end_ms is null)
    or (target_type = 'general'
      and at_ms is null and end_ms is null and position_x is null and position_y is null)
  ),
  check (nullif(btrim(body), '') is not null or voice_file_id is not null)
);
create index comments_submission_idx on comments(submission_id, at_ms);
create trigger comments_updated_at before update on comments
  for each row execute function set_updated_at();

-- 결제 · 정산 ---------------------------------------------------------

create table payments (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references orders(id),
  provider           text not null check (provider in ('toss')),
  provider_order_id  text not null unique,
  payment_key        text,
  amount_krw         bigint not null check (amount_krw >= 0),
  canceled_krw       bigint not null default 0 check (canceled_krw >= 0),
  status             text not null default 'ready'
                     check (status in ('ready', 'done', 'canceled', 'partial_canceled', 'failed')),
  approved_at        timestamptz,
  raw                jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (provider, payment_key),
  check (canceled_krw <= amount_krw)
);
create index payments_order_idx on payments(order_id);
create trigger payments_updated_at before update on payments
  for each row execute function set_updated_at();

create table payment_events (
  id             bigint generated always as identity primary key,
  provider       text not null,
  event_id       text not null,
  event_type     text not null,
  payload        jsonb not null,
  received_at    timestamptz not null default now(),
  processed_at   timestamptz,
  process_error  text,
  unique (provider, event_id)
);

create table fee_policies (
  id              uuid primary key default gen_random_uuid(),
  rate_bp         integer not null check (rate_bp between 0 and 10000),
  effective_from  timestamptz not null,
  effective_to    timestamptz,
  note            text,
  created_by      uuid references users(id),
  created_at      timestamptz not null default now(),
  check (effective_to is null or effective_to > effective_from)
);

create table settlements (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null unique references orders(id),
  expert_id       uuid not null references expert_profiles(user_id),
  fee_policy_id   uuid references fee_policies(id),
  gross_krw       bigint not null check (gross_krw >= 0),
  fee_krw         bigint not null check (fee_krw >= 0),
  net_krw         bigint not null check (net_krw >= 0),
  status          text not null default 'pending'
                  check (status in ('pending', 'payable', 'paid', 'failed', 'held')),
  payable_at      timestamptz,
  paid_at         timestamptz,
  failure_reason  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (net_krw = gross_krw - fee_krw)
);
create index settlements_expert_idx on settlements(expert_id, status);
create trigger settlements_updated_at before update on settlements
  for each row execute function set_updated_at();

create table payout_accounts (
  id              uuid primary key default gen_random_uuid(),
  expert_id       uuid not null references expert_profiles(user_id) on delete cascade,
  bank_code       text not null,
  account_masked  text not null,
  holder_name     text not null,
  verified_at     timestamptz,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index payout_accounts_one_active on payout_accounts(expert_id) where is_active;
create trigger payout_accounts_updated_at before update on payout_accounts
  for each row execute function set_updated_at();

-- 운영 ----------------------------------------------------------------

create table reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null references users(id),
  target_type      text not null
                   check (target_type in ('user', 'expert', 'order', 'submission', 'comment')),
  target_id        uuid not null,
  reason           text not null,
  detail           text,
  status           text not null default 'open'
                   check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolved_by      uuid references users(id),
  resolved_at      timestamptz,
  resolution_note  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index reports_status_idx on reports(status, created_at);
create trigger reports_updated_at before update on reports
  for each row execute function set_updated_at();

create table audit_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid references users(id),
  action       text not null,
  target_type  text,
  target_id    text,
  detail       jsonb,
  created_at   timestamptz not null default now()
);
create index audit_logs_target_idx on audit_logs(target_type, target_id);

create or replace function audit_logs_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end;
$$;
create trigger audit_logs_no_update before update or delete on audit_logs
  for each row execute function audit_logs_append_only();

create table app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references users(id),
  updated_at  timestamptz not null default now()
);

-- 정해진 값만 넣는다. 미정 정책(기획서 19장)은 정해지면 행을 더한다.
insert into app_settings (key, value) values ('file_retention_days', '7');
