-- 2026-12-10 회의 결정: 추천 보상. 선생님을 직접 추천한 사람에게 그 선생님 매출(실제 결제 금액)의 N%를
-- 플랫폼 수수료 안에서 준다(선생님 정산액은 그대로). 직접 추천만 — 추천의 추천(다단계)은 보상하지 않는다.
-- 이벤트 기간(시작 · 끝)은 아직 정하지 않았다 → 정책값을 넣지 않으면 이벤트 꺼짐. 관리자가 정책 화면에서 넣는다.

-- 내 추천 코드(처음 볼 때 만든다)
alter table users add column referral_code text unique check (referral_code ~ '^[A-Z0-9]{4,16}$');

-- 선생님을 추천한 사람: 선생님마다 한 명, 한 번 정하면 바꾸지 않는다, 자기 자신은 안 된다
alter table expert_profiles
  add column referred_by uuid references users(id),
  add column referred_at timestamptz,
  add constraint expert_profiles_no_self_referral check (referred_by is null or referred_by <> user_id);
create index expert_profiles_referred_by_idx on expert_profiles(referred_by) where referred_by is not null;

create or replace function keep_expert_referrer() returns trigger
language plpgsql as $$
begin
  if old.referred_by is not null and new.referred_by is distinct from old.referred_by then
    raise exception 'expert referrer cannot change';
  end if;
  return new;
end;
$$;
create trigger expert_profiles_keep_referrer before update of referred_by on expert_profiles
  for each row execute function keep_expert_referrer();

-- 추천 보상 한 건 = 추천받은 선생님의 주문 한 건(정산이 만들어질 때 쌓인다)
--  pending: 정산 지급일 전 · payable: 정산이 지급 대상이 됨 · paid: 관리자가 직접 보내고 기록 · cancelled: 지급 전 환불
create table referral_rewards (
  id            uuid primary key default gen_random_uuid(),
  referrer_id   uuid not null references users(id),
  expert_id     uuid not null references expert_profiles(user_id),
  order_id      uuid not null unique references orders(id),
  settlement_id uuid references settlements(id),
  gross_krw     bigint not null check (gross_krw >= 0),   -- 실제 결제 금액
  fee_krw       bigint not null check (fee_krw >= 0),     -- 그 주문의 플랫폼 수수료
  reward_pct    numeric(5, 2) not null check (reward_pct > 0),
  amount_krw    bigint not null check (amount_krw > 0 and amount_krw <= fee_krw),
  status        text not null default 'pending' check (status in ('pending', 'payable', 'paid', 'cancelled')),
  paid_at       timestamptz,
  paid_by       uuid references users(id),
  paid_note     text,
  cancelled_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (referrer_id <> expert_id)
);
create index referral_rewards_referrer_idx on referral_rewards(referrer_id, created_at);
create index referral_rewards_status_idx on referral_rewards(status, created_at);
create trigger referral_rewards_updated_at before update on referral_rewards
  for each row execute function set_updated_at();

-- 보상 비율 3%(회의 결정). 이벤트 시작 · 끝(referral_event_starts_at · referral_event_ends_at)은 넣지 않는다
insert into app_settings (key, value) values ('referral_reward_pct', '3') on conflict (key) do nothing;
