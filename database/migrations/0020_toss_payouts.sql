-- 토스페이먼츠 지급대행(2026-12-10 사용자 결정). 선생님 정산 계좌 = 토스 셀러, 지급은 토스 정산 계좌에서 바로 나간다.
-- 계좌번호 원문은 토스에만 보내고 여기에는 가린 값만 둔다.

alter table payout_accounts
  add column business_type   text not null default 'INDIVIDUAL'
                             check (business_type in ('INDIVIDUAL', 'INDIVIDUAL_BUSINESS', 'CORPORATE')),
  add column company_name    text,
  add column business_number text,
  add column ref_seller_id   text unique,   -- 우리가 정한 셀러 번호(7~20자)
  add column toss_seller_id  text,          -- 토스가 준 셀러 id(계좌를 바꿔도 같은 셀러를 고친다)
  add column toss_status     text;          -- APPROVAL_REQUIRED · PARTIALLY_APPROVED · KYC_REQUIRED · APPROVED
create index payout_accounts_toss_seller_idx on payout_accounts(toss_seller_id);

-- 지급 한 건 = 선생님 한 명에게 한 번 보내는 돈(그 선생님의 지급 대상 정산을 모아서)
create table payouts (
  id                uuid primary key default gen_random_uuid(),
  expert_id         uuid not null references expert_profiles(user_id),
  payout_account_id uuid not null references payout_accounts(id),
  amount_krw        bigint not null check (amount_krw > 0),
  schedule_type     text not null check (schedule_type in ('EXPRESS', 'SCHEDULED')),
  payout_date       date,
  -- creating: 토스 요청 전 · 응답을 못 받음(같은 멱등키로 다시 보낸다)
  status            text not null default 'creating'
                    check (status in ('creating', 'approval_pending', 'requested', 'in_progress', 'completed', 'failed', 'canceled')),
  toss_payout_id    text unique,
  toss_status       text,
  failure_reason    text,
  settlement_ids    uuid[] not null,
  requested_by      uuid references users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (schedule_type = 'EXPRESS' or payout_date is not null)
);
create index payouts_status_idx on payouts(status, created_at);
create index payouts_expert_idx on payouts(expert_id, created_at);
create trigger payouts_updated_at before update on payouts
  for each row execute function set_updated_at();

-- 정산: 지급 요청 중(processing) 상태와 지금 묶인 지급
alter table settlements drop constraint settlements_status_check;
alter table settlements add constraint settlements_status_check
  check (status in ('pending', 'payable', 'processing', 'paid', 'failed', 'held', 'cancelled'));
alter table settlements add column payout_id uuid references payouts(id);
