-- 웹 시안 v17 대조(2026-12-30)에서 빠져 있던 것: 일정의 작년 기준 · 영상 심사 표시와 마감 알림, 보완 요청에서 학생이 가리킨 쪽.
alter table schedules
  add column is_estimate boolean not null default false,
  add column video_screening boolean not null default false;
comment on column schedules.is_estimate is '올해 공지 전이라 작년 날짜로 적은 일정. 화면에는 「2월 · 작년 기준」으로 보이고 마감 알림은 가지 않는다';
comment on column schedules.video_screening is '영상으로 심사하는 일정(「영상 심사」 이름표 · 전문 녹화 신청 버튼)';

-- 마감 알림(3일 전 · 하루 전): 같은 마감일에 어디까지 보냈는지. 마감일이 바뀌면 다시 보낸다
alter table schedule_follows
  add column alarm_due date,
  add column alarm_days smallint;
comment on column schedule_follows.alarm_due is '마지막으로 알림을 보낸 마감일';
comment on column schedule_follows.alarm_days is '그 마감일에 며칠 전 알림까지 보냈는지(3 → 1)';

alter table comment_fix_requests
  add column page_no smallint check (page_no between 1 and 200);
comment on column comment_fix_requests.page_no is '학생이 가리킨 코멘트 노트 쪽(선택)';
