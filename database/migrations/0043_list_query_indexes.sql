-- 2026-12-10 조회 속도: 주문 목록 커서(created_at, id) · 선생님 카드 집계 · 레슨 시간 변경 기록
create index if not exists orders_buyer_page_idx on orders(buyer_id, created_at desc, id desc);
create index if not exists orders_expert_page_idx on orders(expert_id, created_at desc, id desc);
create index if not exists orders_expert_status_idx on orders(expert_id, status);
create index if not exists order_status_history_submitted_idx on order_status_history(order_id, created_at) where to_status = 'submitted';
create index if not exists lesson_change_requests_order_idx on lesson_change_requests(order_id, created_at);
create index if not exists expert_services_active_kind_idx on expert_services(expert_id, kind) where status = 'active';
-- 새 커서 인덱스가 앞 칸을 모두 포함하므로 예전 것은 지운다
drop index if exists orders_buyer_idx;
drop index if exists orders_expert_idx;
