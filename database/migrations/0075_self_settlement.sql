-- 자체 정산(2026-12-21 기획서 v1.0): PG 정산금은 회사 계좌로 받고, 레슨링크가 선생님별 정산(수수료 · 원천징수)을 계산해
-- 관리자 검토 · 승인 뒤 회사 계좌에서 직접 이체한다(1단계: 기업뱅킹 대량이체 파일 + 결과 입력).
-- 정책 self_settlement_enabled가 꺼져 있으면 지금 동작(토스 · 페이플 지급대행) 그대로. 법률 · 세무 확인 전에는 LIVE에서 켜지 않는다.
-- 원칙: 정산 · 지급 금액은 고치지 않고 조정 항목을 더한다. 상태 변화는 settlement_events에 쌓기만 한다(수정 · 삭제 불가).

-- 원천징수 세율표(소득 구분별, 기간별). 코드에 세율을 두지 않는다
create table tax_rules (
  id              uuid primary key default gen_random_uuid(),
  income_type     text not null check (income_type in ('business', 'other')),  -- 사업소득 · 기타소득
  income_rate_bp  integer not null check (income_rate_bp between 0 and 10000),  -- 소득세(1bp = 0.01%)
  local_rate_bp   integer not null check (local_rate_bp between 0 and 10000),   -- 지방소득세(금액 대비)
  effective_from  timestamptz not null default now(),
  effective_to    timestamptz,
  note            text,
  created_by      uuid references users(id),
  created_at      timestamptz not null default now(),
  check (effective_to is null or effective_to > effective_from)
);
create index tax_rules_type_idx on tax_rules(income_type, effective_from desc);
-- 기획서 기본값(세무사 확인 전 임시): 사업소득 3% + 0.3%, 기타소득 8% + 0.8%. 관리자에서 바꾼다
insert into tax_rules (income_type, income_rate_bp, local_rate_bp, note) values
  ('business', 300, 30, '기획서 임시값 · 세무사 확인 전'),
  ('other',    800, 80, '기획서 임시값 · 세무사 확인 전');

-- 선생님 세무 정보(소득 구분 · 원천징수 동의). 주민등록번호 수집은 세무사 · 보안 검토 후 추가한다
create table expert_tax_profiles (
  user_id      uuid primary key references expert_profiles(user_id) on delete cascade,
  income_type  text not null check (income_type in ('business', 'other')),
  legal_name   text not null,
  consent_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger expert_tax_profiles_updated_at before update on expert_tax_profiles
  for each row execute function set_updated_at();

-- 정산: 지급 뒤 환불로 조정된 상태
alter table settlements drop constraint settlements_status_check;
alter table settlements add constraint settlements_status_check
  check (status in ('pending', 'payable', 'processing', 'paid', 'adjusted', 'failed', 'held', 'cancelled'));

-- 정산 계좌: 회사가 직접 이체하는 계좌(provider 'bank'). 계좌번호 원문은 서버 키로 암호화해 둔다(대량이체 파일용)
alter table payout_accounts drop constraint payout_accounts_provider_check;
alter table payout_accounts add constraint payout_accounts_provider_check check (provider in ('toss', 'payple', 'bank'));
alter table payout_accounts add column account_number_enc text;

-- 지급: 관리자 검토 · 승인 단계와 결과를 모를 때(unknown). unknown인 동안에는 같은 정산을 다시 보내지 않는다
alter table payouts drop constraint payouts_provider_check;
alter table payouts add constraint payouts_provider_check check (provider in ('toss', 'payple', 'bank'));
alter table payouts drop constraint payouts_status_check;
alter table payouts add constraint payouts_status_check
  check (status in ('creating', 'approval_pending', 'requested', 'in_progress', 'completed', 'failed', 'canceled',
                    'pending', 'reviewing', 'approved', 'processing', 'unknown'));
alter table payouts
  add column gross_krw              bigint,          -- 묶인 정산 실수령액 합
  add column adjustment_krw         bigint not null default 0,  -- 차감(음수) · 가산
  add column withholding_income_krw bigint not null default 0,
  add column withholding_local_krw  bigint not null default 0,
  add column income_type            text,
  add column tax_rule_id            uuid references tax_rules(id),
  add column reviewed_by            uuid references users(id),
  add column reviewed_at            timestamptz,
  add column approved_by            uuid references users(id),
  add column approved_at            timestamptz,
  add column completed_at           timestamptz;

-- 조정 원장: 지급 뒤 환불 차감 등. 다음 지급에서 반영(open → in_payout → applied), 금액은 고치지 않는다
create table settlement_adjustments (
  id                uuid primary key default gen_random_uuid(),
  expert_id         uuid not null references expert_profiles(user_id),
  settlement_id     uuid references settlements(id),
  order_id          uuid references orders(id),
  amount_krw        bigint not null check (amount_krw <> 0),
  reason            text not null check (reason in ('refund_after_payout', 'manual')),
  status            text not null default 'open' check (status in ('open', 'in_payout', 'applied', 'waived')),
  payout_id         uuid references payouts(id),
  note              text,
  created_by        uuid references users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index settlement_adjustments_open_idx on settlement_adjustments(expert_id) where status = 'open';
create unique index settlement_adjustments_refund_once on settlement_adjustments(settlement_id) where reason = 'refund_after_payout';
create trigger settlement_adjustments_updated_at before update on settlement_adjustments
  for each row execute function set_updated_at();
alter table payouts add column adjustment_ids uuid[] not null default '{}';

-- 이체 시도 · 결과 기록. 대량이체 파일을 내보낼 때(sent)와 결과를 입력할 때(success · failed · unknown) 한 줄씩 쌓는다
create table payout_transactions (
  id               uuid primary key default gen_random_uuid(),
  payout_id        uuid not null references payouts(id),
  attempt          integer not null,
  kind             text not null check (kind in ('export', 'result')),
  idempotency_key  text not null,
  result           text check (result in ('sent', 'success', 'failed', 'unknown')),
  amount_krw       bigint not null,
  bank_ref         text,
  note             text,
  recorded_by      uuid references users(id),
  created_at       timestamptz not null default now(),
  unique (idempotency_key, kind)
);
create index payout_transactions_payout_idx on payout_transactions(payout_id, created_at);

-- 정산 · 지급 · 조정 상태 이력. 쌓기만 한다
create table settlement_events (
  id          bigint generated always as identity primary key,
  entity      text not null check (entity in ('settlement', 'payout', 'adjustment')),
  entity_id   uuid not null,
  from_status text,
  to_status   text not null,
  actor_id    uuid references users(id),
  reason      text,
  created_at  timestamptz not null default now()
);
create index settlement_events_entity_idx on settlement_events(entity, entity_id, id);
create function settlement_events_readonly() returns trigger language plpgsql as $$
begin
  raise exception 'settlement_events is append-only';
end $$;
create trigger settlement_events_no_change before update or delete on settlement_events
  for each row execute function settlement_events_readonly();
create trigger payout_transactions_no_change before update or delete on payout_transactions
  for each row execute function settlement_events_readonly();

insert into app_settings (key, value) values ('self_settlement_enabled', 'false') on conflict (key) do nothing;
