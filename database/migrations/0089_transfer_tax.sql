-- 선생님 지급 · 세금(2026-12-22 사용자 요청): 승인하면 송금 업체 API로 이체, 예금주 확인, 주민등록번호, 매달 세금 신고 자료.
-- 송금 업체 · 세무사 확인 전이라 스위치는 모두 꺼 둔다. 켜는 순서는 docs/architecture/self-settlement.md

-- 자동 송금. transfer_provider: API로 보낸 지급의 송금 업체 이름. 비어 있으면 대량이체 파일로 보낸 것
alter table payouts add column transfer_provider text;
create index payouts_auto_transfer_open_idx on payouts(updated_at) where transfer_provider is not null and status in ('processing', 'unknown');

-- 예금주 확인(은행에 등록된 이름과 비교). verified_at이 비어 있으면 아직 확인 전. 은행이 알려 준 이름은 저장하지 않는다
alter table payout_accounts
  add column holder_verified_at timestamptz,
  add column holder_verified_by text,          -- 조회 업체 이름
  add column consent_at         timestamptz;   -- 계좌 수집 안내에 동의한 때

-- 예금주 조회 기록(하루 횟수 제한 · 비용 확인용). 계좌번호는 남기지 않는다
create table account_holder_checks (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id) on delete cascade,
  provider    text not null,
  result      text not null check (result in ('match', 'mismatch', 'not_found', 'unavailable')),
  created_at  timestamptz not null default now()
);
create index account_holder_checks_user_idx on account_holder_checks(user_id, created_at desc);

-- 세무 정보: 사업자 없는 선생님은 주민등록번호(암호화), 사업자 선생님은 사업자등록번호
alter table expert_tax_profiles
  add column taxpayer_kind    text not null default 'individual' check (taxpayer_kind in ('individual', 'business')),
  add column rrn_enc          text,
  add column rrn_masked       text,            -- 900101-*******
  add column is_foreigner     boolean,
  add column rrn_collected_at timestamptz,
  add column biz_number       text check (biz_number ~ '^[0-9]{10}$'),
  add column biz_name         text;

-- 지급할 때의 세금 처리 방식을 고정한다(나중에 정책 · 세무 정보가 바뀌어도 신고 자료는 그대로)
alter table payouts
  add column taxpayer_kind text,
  add column withheld      boolean not null default true;
create index payouts_bank_completed_idx on payouts(completed_at) where provider = 'bank' and status = 'completed';

-- 달마다 신고를 마쳤는지. kind: 원천세 신고 · 간이지급명세서
create table tax_filings (
  month      text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),   -- 지급한 달
  kind       text not null check (kind in ('withholding', 'statement')),
  note       text,
  filed_by   uuid references users(id),
  filed_at   timestamptz not null default now(),
  primary key (month, kind)
);

insert into app_settings (key, value) values
  ('bank_auto_transfer_enabled', 'false'),   -- 송금 업체 연결을 확인한 뒤 켠다. 끄면 새 송금이 바로 멈춘다
  ('tax_rrn_open', 'false'),                 -- 세무사 확인 · 처리방침 시행 뒤 켠다
  ('rrn_retention_years', '5')               -- 마지막 지급분 신고 뒤 보관(국세기본법 장부 보관 5년, 세무사 확인 전)
on conflict (key) do nothing;
-- business_teacher_withholding(사업자 선생님도 원천징수할지) · tax_business_code(업종코드)는 세무사 답을 받을 때까지 비워 둔다
