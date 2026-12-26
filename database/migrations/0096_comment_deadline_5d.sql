-- 웹 v17(2026-12-26) 확정 정책: 코멘트는 선생님이 수락한 날부터 5일 안에 도착한다(예전 7일).
-- 7일(168시간)을 그대로 쓰던 경우만 5일(120시간)로 바꾼다. 관리자가 다른 값으로 정해 뒀으면 그대로 둔다.
-- 이미 수락한 주문의 마감은 orders.due_at · deadline_remaining_s에 적혀 있어 줄어들지 않는다.
update app_settings set value = '120', updated_at = now() where key = 'order_feedback_deadline_hours' and value = '168'::jsonb;
