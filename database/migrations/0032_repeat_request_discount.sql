-- 웹 v4 #21: 같은 곡 다시 신청 할인. 같은 학생이 같은 선생님에게, 코멘트가 도착한 예전 신청(같은 곡)을 이어 다시 신청하면
-- 정책 비율만큼 깎는다. 선생님이 켜고 끈다(null이면 정책 기본값을 따른다). 할인분은 선생님 몫에서 빠진다 —
-- 주문 금액(amount_krw)이 실제 결제 금액이고 정산 · 수수료는 그 금액으로 계산한다.
alter table expert_profiles add column if not exists repeat_discount_enabled boolean;

alter table orders add column repeat_of_order_id uuid references orders(id);
alter table orders add column discount_krw bigint not null default 0 check (discount_krw >= 0);
create index orders_repeat_of_idx on orders(repeat_of_order_id) where repeat_of_order_id is not null;

-- 시안 값(2026-12-10 작업 지시): 10%, 선생님 기본은 꺼짐
insert into app_settings (key, value) values
  ('repeat_request_discount_pct', '10'),
  ('repeat_discount_default_on', 'false')
on conflict (key) do nothing;
