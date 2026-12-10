-- 웹 v4 #20 #26: 학생 → 선생님 코멘트 보완 요청.
-- 학생은 코멘트가 도착한 뒤 정책 기간(일) 안에 사유를 골라 보완을 요청한다. 요청이 열려 있는 동안 자동 확정이 멈춘다.
-- 선생님은 답 기한 안에 코멘트를 고쳐 다시 보내거나(resent) 답장한다(replied). 기한이 지나거나 학생이 이견을 내면
-- 운영팀으로 넘어간다(escalated, reports에 한 줄). 운영팀이 처리를 마치면 closed.
-- 기존 선생님 → 학생 자료 보완(revision_requested)과는 다른 흐름이다.
create table comment_fix_requests (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references orders(id),
  buyer_id           uuid not null references users(id),
  expert_id          uuid not null references users(id),
  reason_code        text not null check (reason_code in ('position', 'answer', 'marking', 'other')),
  body               text,
  status             text not null default 'waiting'
                     check (status in ('waiting', 'resent', 'replied', 'escalated', 'closed')),
  respond_by         timestamptz,
  reply_body         text,
  resolved_at        timestamptz,
  escalated_at       timestamptz,
  escalated_by       text check (escalated_by in ('buyer', 'system')),
  escalation_note    text,
  report_id          uuid references reports(id),
  closed_by          uuid references users(id),
  closed_note        text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (reason_code <> 'other' or body is not null)
);
create index comment_fix_requests_order_idx on comment_fix_requests(order_id, created_at);
-- 답 기한 지남 · 운영팀 목록이 훑는 대상
create index comment_fix_requests_open_idx on comment_fix_requests(status, respond_by)
  where status in ('waiting', 'escalated');
-- 한 주문에 기다리는 요청은 하나만
create unique index comment_fix_requests_one_waiting on comment_fix_requests(order_id) where status = 'waiting';
create trigger comment_fix_requests_updated_at before update on comment_fix_requests
  for each row execute function set_updated_at();

-- 시안 값(2026-12-10 작업 지시): 도착 후 7일 안 요청, 선생님 3일 안 답, 주문당 1번. 관리자 정책 화면에서 바꾼다.
insert into app_settings (key, value) values
  ('comment_fix_request_days', '7'),
  ('comment_fix_reply_days', '3'),
  ('comment_fix_request_max', '1')
on conflict (key) do nothing;
