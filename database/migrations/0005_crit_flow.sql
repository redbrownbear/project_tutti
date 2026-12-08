-- 크리틱 주문 흐름(시안 web_v2): 접수 → 작성 중 → (보완 요청) → 도착 → 확정 / 취소 · 환불.
-- 마감 · 자동 확정 기간은 정책값(app_settings)으로만 정한다 — 값이 없으면 마감 · 자동 확정을 하지 않는다.
--   order_feedback_deadline_hours: 접수(제출)부터 피드백 도착까지 시간. 넘기면 자동 전액 환불
--   order_auto_confirm_days: 도착 후 이 기간이 지나면 자동 확정(문제 신고가 있으면 멈춤)

alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('pending_payment', 'paid', 'waiting_submission', 'submitted', 'in_review',
                    'revision_requested', 'feedback_completed', 'completed', 'cancelled',
                    'refund_requested', 'refunded'));

alter table orders
  add column due_at               timestamptz,   -- 피드백 마감. 보완 요청 중에는 null
  add column deadline_remaining_s bigint check (deadline_remaining_s >= 0), -- 보완 요청으로 멈춘 남은 시간(초)
  add column review_started_at    timestamptz,   -- 선생님이 작성을 시작한 때. 이후 수강생 취소 불가
  add column delivered_at         timestamptz,   -- 피드백 도착
  add column issue_reported_at    timestamptz,   -- "코멘트에 문제가 있어요" — 자동 확정 멈춤
  add column refunded_at          timestamptz;

create index orders_due_idx on orders(due_at) where status in ('submitted', 'in_review');
create index orders_delivered_idx on orders(delivered_at) where status = 'feedback_completed';
create index orders_refund_requested_idx on orders(updated_at) where status = 'refund_requested';

