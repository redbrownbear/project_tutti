-- 선생님 기본 순서(웹 v17 · 어드민 v8 「선생님 찾기 · 큐레이션」): 찾기에서 정렬을 고르지 않았을 때 보이는 순서를 악기(분야)마다 정한다.
-- 줄이 없는 선생님은 정한 선생님들 뒤에 최신 등록 순으로 온다. 바꾼 기록은 audit_logs(expert_order.update)에 남는다.
create table expert_orders (
  category_id uuid not null references categories(id) on delete cascade,
  expert_id   uuid not null references expert_profiles(user_id) on delete cascade,
  position    integer not null check (position >= 1),
  updated_at  timestamptz not null default now(),
  primary key (category_id, expert_id)
);
create index expert_orders_expert_idx on expert_orders(expert_id);
