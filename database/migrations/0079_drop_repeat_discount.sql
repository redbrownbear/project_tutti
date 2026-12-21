-- 같은 곡 다시 신청 할인 없앰(어드민 v8, 2026-12-21 사용자 결정).
-- 정책값만 지운다. orders.discount_krw · repeat_of_order_id · expert_profiles.repeat_discount_enabled는
-- 이미 할인받은 예전 주문의 금액 · 기록이 남아 있어 그대로 둔다(새 주문은 쓰지 않음).
delete from app_settings where key in ('repeat_request_discount_pct', 'repeat_discount_default_on');
