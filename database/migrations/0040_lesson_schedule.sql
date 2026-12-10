-- 레슨 일정(web v4 #16 #17 #28): 선생님 가능 시간 · 빼는 날 · 레슨 기간, 선생님 "내 레슨"(외부 일정),
-- 예약 겹침 검사 근거, 3일 안 예약 확인 시각, 취소 사유, 시간 변경 요청. 시간은 모두 한국 시간(KST) 기준으로 계산한다.

-- 레슨 기간(언제부터 · 언제까지)과 격주 기준 주. 격주 시간은 biweekly_anchor가 있는 주부터 2주마다 열린다.
create table expert_lesson_settings (
  expert_id        uuid primary key references users(id) on delete cascade,
  lesson_from      date,
  lesson_until     date,
  biweekly_anchor  date not null default ((now() at time zone 'Asia/Seoul')::date),
  updated_at       timestamptz not null default now(),
  check (lesson_until is null or lesson_from is null or lesson_from <= lesson_until)
);
create trigger expert_lesson_settings_updated_at before update on expert_lesson_settings
  for each row execute function set_updated_at();

-- 주간 가능 시간: 요일(0=일 ~ 6=토) × 시작 시각(0~23시, 60분 칸) · 매주 / 격주
create table expert_availability (
  expert_id  uuid not null references users(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),
  hour       smallint not null check (hour between 0 and 23),
  cycle      text not null default 'weekly' check (cycle in ('weekly', 'biweekly')),
  primary key (expert_id, weekday, hour)
);

-- 쉬는 날(그날은 가능 시간이 있어도 예약을 받지 않는다)
create table expert_availability_off (
  expert_id  uuid not null references users(id) on delete cascade,
  day        date not null,
  primary key (expert_id, day)
);

-- 선생님 "내 레슨"(밖에서 하는 레슨 등). 선생님만 본다. 이 시간은 예약 가능 시간에서 빠진다.
create table expert_busy_blocks (
  id          uuid primary key default gen_random_uuid(),
  expert_id   uuid not null references users(id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  label       text check (char_length(label) <= 50),
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index expert_busy_blocks_expert_idx on expert_busy_blocks(expert_id, starts_at);

create index lesson_bookings_starts_idx on lesson_bookings(starts_at);

-- 3일(정책값) 안 예약: "취소 · 환불이 안 되는 것을 확인했어요" 동의 시각(분쟁 대비)
alter table lesson_bookings add column late_ack_at timestamptz;
-- 취소 사유: 수강생(일정이 바뀌었어요 · 다른 선생님 · 기타 글), 선생님 사정(expert)
alter table lesson_bookings add column cancel_reason_code text
  check (cancel_reason_code in ('schedule_changed', 'other_teacher', 'other', 'expert'));
alter table lesson_bookings add column cancel_reason_text text check (char_length(cancel_reason_text) <= 500);
alter table lesson_bookings add column cancelled_by text check (cancelled_by in ('buyer', 'expert', 'admin', 'system'));

-- 시간 변경 요청: 수강생 → 선생님 "시간 변경 부탁" 또는 선생님 → 수강생 "새 시간 제안".
-- 한 예약에 열린 요청은 하나. 선생님 하루 통째 옮기기는 refund_on_expire = true(답 기한이 지나면 취소 · 전액 환불).
create table lesson_change_requests (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references orders(id) on delete cascade,
  requested_by        text not null check (requested_by in ('buyer', 'expert')),
  requester_id        uuid references users(id) on delete set null,
  proposed_starts_at  timestamptz,
  previous_starts_at  timestamptz not null,
  message             text check (char_length(message) <= 500),
  status              text not null default 'open'
                      check (status in ('open', 'accepted', 'declined', 'replaced', 'expired', 'cancelled')),
  respond_by          timestamptz,
  refund_on_expire    boolean not null default false,
  responded_at        timestamptz,
  created_at          timestamptz not null default now(),
  check (requested_by = 'buyer' or proposed_starts_at is not null)
);
create unique index lesson_change_requests_open_idx on lesson_change_requests(order_id) where status = 'open';
create index lesson_change_requests_due_idx on lesson_change_requests(respond_by) where status = 'open';

-- 정책값 시드(web v4 · 앱 v12): 수강생 무료 취소 3일(72시간) 전까지, 화상 레슨 방 5분 전 열림, 레슨 가격 1천 원 단위.
-- 이미 값이 있으면(운영에서 바꾼 값) 그대로 둔다.
insert into app_settings (key, value) values
  ('lesson_free_cancel_hours', '72'),
  ('lesson_room_open_before_min', '5'),
  ('lesson_price_unit_krw', '1000')
on conflict (key) do nothing;
