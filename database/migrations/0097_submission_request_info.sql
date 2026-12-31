-- 웹 v17(2026-12-26): 신청 화면의 목표별 정보 · 질문 여러 개를 메모 글에 합치지 않고 칸으로 남긴다.
--  request_info: { goal, goalGroup, schools[], track, age, eventName, eventDate, eventPart, currentSchool, questions[] } — 안 적은 칸은 없다.
--  예전 제출물은 null이고 화면은 note를 그대로 보여 준다(앱도 note를 쓰므로 새 제출물에도 같은 내용을 note로 남긴다).
--  resubmit_note: 선생님이 자료를 다시 요청해 다시 올릴 때 선생님께 남긴 말.
--  media_carried · score_carried: 다시 올릴 때 바꾸지 않아 앞 제출물 파일을 이어 쓴 것.
alter table submissions
  add column request_info  jsonb check (request_info is null or jsonb_typeof(request_info) = 'object'),
  add column resubmit_note text check (char_length(resubmit_note) <= 1000),
  add column media_carried boolean not null default false,
  add column score_carried boolean not null default false;

-- 한 악보 파일은 한 번만 낸다. 같은 주문에서 이어 쓴 것만 예외
drop index submissions_score_file_uniq;
create unique index submissions_score_file_uniq on submissions(score_file_id) where score_file_id is not null and not score_carried;
create index submissions_score_file_idx on submissions(score_file_id) where score_file_id is not null;
