-- 정산(시안): 크리틱은 피드백을 보낸 순간 정산이 확정되고, 정책 지급일(다음 달 N일)에 지급 대상이 된다.
-- 플랫폼이 직접 지급한다고 가정하지 않는다 — 관리자가 실제 이체 후 '지급 완료'로 기록한다.
-- 수수료는 fee_policies(상품 유형별 정액 + 정률)로만 정한다. 정책이 없으면 정산을 만들지 않고, 생긴 뒤 예약 작업이 채운다.

-- 상품 유형: 크리틱 · 1:1 레슨 · 코멘트 노트. 기존 서비스는 크리틱
alter table expert_services add column kind text not null default 'crit'
  check (kind in ('crit', 'lesson', 'note'));

alter table fee_policies
  add column product_type text check (product_type in ('crit', 'lesson', 'note')), -- null이면 모든 유형
  add column fixed_krw bigint not null default 0 check (fixed_krw >= 0);

alter table settlements drop constraint settlements_status_check;
alter table settlements add constraint settlements_status_check
  check (status in ('pending', 'payable', 'paid', 'failed', 'held', 'cancelled'));
alter table settlements
  add column confirmed_at timestamptz not null default now(),
  add column paid_by      uuid references users(id),
  add column paid_note    text;
create index settlements_payable_idx on settlements(payable_at) where status = 'pending';

-- 시안 임시값(2026-12-08 사용자 승인): 크리틱 건당 10,000원 · 레슨 · 노트 15% · 다음 달 10일 지급. 관리자에서 바꾼다.
insert into fee_policies (product_type, rate_bp, fixed_krw, effective_from, note) values
  ('crit',   0,    10000, now(), '시안 임시값'),
  ('lesson', 1500, 0,     now(), '시안 임시값'),
  ('note',   1500, 0,     now(), '시안 임시값');
insert into app_settings (key, value) values ('settlement_payout_day', '10') on conflict (key) do nothing;
