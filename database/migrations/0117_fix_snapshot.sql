-- 학생이 코멘트 보완을 요청하면 그때까지 보낸 코멘트 · 평점을 그대로 담아 둔다(QA-011).
-- 선생님이 고치는 동안 학생은 이 내용을 보고, '다시 보내기'를 하면 지워져 고친 내용이 한꺼번에 보인다.
-- 다시 보내지 않고 끝나면(답장만 · 운영팀으로 넘어감 · 운영팀이 닫음 · 환불) 이 내용으로 되돌린다.
create table comment_fix_snapshots (
  fix_id      uuid primary key references comment_fix_requests(id) on delete cascade,
  order_id    uuid not null references orders(id) on delete cascade,
  -- comments 행 그대로의 목록
  comments    jsonb not null check (jsonb_typeof(comments) = 'array'),
  -- order_feedbacks의 rating · headline · scores. 쓰지 않았으면 null
  feedback    jsonb,
  created_at  timestamptz not null default now()
);
create unique index comment_fix_snapshots_order_uniq on comment_fix_snapshots(order_id);
