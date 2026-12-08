-- 1:1 레슨(시안): 예약 요청 → 선생님 확정/거절(답변 기한) → 확정 시 결제 → 레슨 → 선생님 완료 처리 → 정산 확정.
-- 답변 기한 · 무료 취소 기한은 정책값(app_settings)으로만: lesson_response_hours, lesson_free_cancel_hours.

alter table orders drop constraint orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('awaiting_confirmation', 'pending_payment', 'paid', 'waiting_submission', 'submitted',
                    'in_review', 'revision_requested', 'feedback_completed', 'scheduled', 'completed',
                    'cancelled', 'refund_requested', 'refunded'));

-- 레슨 상품 설정: {"offline": {"priceKrw", "location"}, "online": {"priceKrw"}, "durationMin", "weekdays": [0..6], "timeNote"}
alter table expert_services add column lesson_options jsonb;
alter table expert_services add constraint expert_services_lesson_check
  check ((kind = 'lesson') = (lesson_options is not null));

create table lesson_bookings (
  order_id       uuid primary key references orders(id) on delete cascade,
  mode           text not null check (mode in ('offline', 'online')),
  starts_at      timestamptz not null,
  duration_min   integer not null check (duration_min between 10 and 600),
  location       text,
  buyer_note     text,
  respond_by     timestamptz,
  confirmed_at   timestamptz,
  reject_reason  text,
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index lesson_bookings_respond_idx on lesson_bookings(respond_by) where confirmed_at is null;
create trigger lesson_bookings_updated_at before update on lesson_bookings
  for each row execute function set_updated_at();
