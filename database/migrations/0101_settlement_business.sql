-- 정산 계좌의 개인 · 사업자 구분과 정산 서류(2026-12-27 사용자 요청).
-- 계좌를 등록할 때 개인 / 사업자(개인사업자 · 법인)를 고르고, 사업자는 사업자등록번호 · 상호 · 대표자를 함께 받는다.
-- 구분은 세무 정보(expert_tax_profiles.taxpayer_kind)와 계좌(payout_accounts.business_type) 양쪽에 같은 값으로 둔다(저장할 때 서로 맞춘다).

alter table payout_accounts add column representative_name text;   -- company_name · business_number는 0020에 있다

alter table expert_tax_profiles
  add column biz_type  text check (biz_type in ('INDIVIDUAL_BUSINESS', 'CORPORATE')),
  add column biz_owner text check (char_length(biz_owner) between 1 and 50);

-- 정산 서류: 경력 서류(expert_documents, 확인되면 프로필에 공개 표시)와 달리 운영팀만 본다.
-- doc_type: business_registration(사업자등록증 — 사업자만) · bankbook(통장 사본 — 개인 · 사업자 모두)
-- 다시 올리면 예전 것은 is_current를 끄고 기록으로 남긴다.
create table settlement_documents (
  id           uuid primary key default gen_random_uuid(),
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  doc_type     text not null check (doc_type in ('business_registration', 'bankbook')),
  file_id      uuid not null references media_files(id),
  status       text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  review_note  text,
  reviewed_by  uuid references users(id),
  reviewed_at  timestamptz,
  is_current   boolean not null default true,
  created_at   timestamptz not null default now()
);
create unique index settlement_documents_current_idx on settlement_documents (expert_id, doc_type) where is_current;
create index settlement_documents_status_idx on settlement_documents (status, created_at) where is_current;

-- 서류를 꼭 받아야 지급할지는 아직 정하지 않았다 → 기본은 끔(올릴 수는 있고, 없어도 지급은 만들어진다)
insert into app_settings (key, value) values
  ('settlement_biz_doc_required', 'false'),
  ('settlement_bankbook_doc_required', 'false')
on conflict (key) do nothing;
