-- 12.27 시안 7: 정산 계좌는 ① 정산받을 분 본인인증(PASS) → ② 은행 · 계좌번호 순으로 등록한다.
-- 예금주는 인증한 이름으로 고정(사업자는 대표자), 계좌를 바꿀 때마다 다시 인증한다.
-- 인증 업체와 계약하기 전이라 정책은 끈 채로 둔다(켜면 인증 없이는 계좌를 등록 · 변경할 수 없다).
create table identity_verifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  purpose       text not null check (purpose in ('payout_account')),
  provider      text not null,
  verified_name text not null,
  birth_date    date,
  -- 인증 업체가 준 거래 번호(문의 · 대조용)
  provider_tx   text,
  verified_at   timestamptz not null default now(),
  -- 계좌 등록에 쓴 시각. 한 번 쓴 인증은 다시 쓰지 못한다
  used_at       timestamptz
);
create index identity_verifications_user_idx on identity_verifications (user_id, purpose, verified_at desc);

insert into app_settings (key, value) values ('payout_identity_required', 'false')
on conflict (key) do nothing;
