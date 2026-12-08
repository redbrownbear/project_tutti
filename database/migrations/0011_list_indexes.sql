-- 목록 화면 정렬에 맞춘 인덱스. 데이터가 적은 지금은 차이가 없지만, 주문 · 정산이 쌓여도 목록이 느려지지 않게 둔다.

-- 정산: 선생님 내 정산(확정 최신 먼저) · 관리자 상태별 목록
create index settlements_expert_confirmed_idx on settlements(expert_id, confirmed_at desc, id desc);
create index settlements_status_confirmed_idx on settlements(status, confirmed_at desc, id desc);

-- 코멘트 노트: 관리자 검수 목록(상태별, 오래된 것부터) · 선생님 내 노트(최신 먼저) · 판매 목록(분야 없이)
create index comment_notes_status_updated_idx on comment_notes(status, updated_at);
drop index comment_notes_expert_idx;
create index comment_notes_expert_idx on comment_notes(expert_id, created_at desc);
create index comment_notes_on_sale_idx on comment_notes(created_at desc) where status = 'on_sale';

-- 관리자 주문 · 결제 · 회원 목록(최신 먼저, 커서)
create index orders_created_idx on orders(created_at desc, id desc);
create index orders_status_created_idx on orders(status, created_at desc, id desc);
create index payments_created_idx on payments(created_at desc, id desc);
create index users_created_idx on users(created_at desc, id desc);
