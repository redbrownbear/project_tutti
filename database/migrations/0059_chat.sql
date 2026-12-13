-- 앱 v14 채팅 탭: 수강생 ↔ 선생님 1:1 대화. 결제한 주문이 생기면 열린다(주문 카드가 첫 메시지).
-- 선생님은 채팅에서 결제 요청(다음 레슨 · 코멘트)을 보내고, 수강생이 그 요청으로 결제한다.
create table chat_threads (
  id              uuid primary key default gen_random_uuid(),
  buyer_id        uuid not null references users(id),
  expert_id       uuid not null references users(id),
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  buyer_read_at   timestamptz,
  expert_read_at  timestamptz,
  unique (buyer_id, expert_id),
  check (buyer_id <> expert_id)
);
create index chat_threads_buyer_idx on chat_threads(buyer_id, last_message_at desc);
create index chat_threads_expert_idx on chat_threads(expert_id, last_message_at desc);

create table chat_bills (
  id           uuid primary key default gen_random_uuid(),
  thread_id    uuid not null references chat_threads(id) on delete cascade,
  service_id   uuid not null references expert_services(id),
  kind         text not null check (kind in ('lesson', 'crit')),
  mode         text check (mode in ('online', 'offline')),
  starts_at    timestamptz,
  minutes      integer check (minutes between 1 and 60),
  piece        text check (char_length(piece) <= 100),
  amount_krw   bigint not null check (amount_krw > 0),
  status       text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  order_id     uuid references orders(id),
  created_at   timestamptz not null default now(),
  check ((kind = 'lesson' and mode is not null and starts_at is not null) or (kind = 'crit' and minutes is not null))
);

create table chat_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references chat_threads(id) on delete cascade,
  sender_id   uuid references users(id),            -- null = 시스템 안내
  kind        text not null check (kind in ('text', 'order', 'bill', 'system')),
  body        text check (char_length(body) <= 2000),
  order_id    uuid references orders(id),
  bill_id     uuid references chat_bills(id),
  created_at  timestamptz not null default now(),
  check (kind <> 'text' or (sender_id is not null and nullif(btrim(body), '') is not null)),
  check (kind <> 'order' or order_id is not null),
  check (kind <> 'bill' or bill_id is not null)
);
create index chat_messages_thread_idx on chat_messages(thread_id, created_at);

-- 결제 요청으로 만든 주문(코멘트 길이 · 레슨 확정이 요청에서 정해진다)
alter table orders add column chat_bill_id uuid references chat_bills(id);
