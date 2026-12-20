-- 페이플 정산지급대행(2026-12-19 토스 대신). 정산 계좌 = 페이플 계좌 실명조회로 받은 빌링키(billing_tran_id),
-- 지급 = 이체 대기(distinct_key = 지급 id) → 실행 → 결과 웹훅. 예전 토스 기록은 provider 'toss'로 그대로 둔다.
alter table payout_accounts
  add column provider               text not null default 'toss' check (provider in ('toss', 'payple')),
  add column payple_billing_tran_id text;

alter table payouts
  add column provider            text not null default 'toss' check (provider in ('toss', 'payple')),
  add column payple_distinct_key text unique,
  add column payple_group_key    text,
  add column payple_api_tran_id  text,
  add column payple_result       text;
