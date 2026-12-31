-- 코멘트가 신청 질문 몇 번(1부터)에 대한 답인지. null이면 질문에 묶이지 않은 글(예전 코멘트 포함)
alter table comments add column question_no int check (question_no between 1 and 10);
create unique index comments_question_uniq on comments (submission_id, question_no) where question_no is not null and deleted_at is null;
