-- 2026-12-11 사용자 결정: 테스트 결제(payment_test_mode)로 진행한 주문도 정산 내역에 '테스트'로 잡는다.
-- 테스트 정산은 토스 지급대행 요청에서 빠진다(실제 돈은 나가지 않는다). 추천 보상도 쌓지 않는다.
alter table settlements add column is_test boolean not null default false;
