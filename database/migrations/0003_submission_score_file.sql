-- 제출물 첨부 2종: 연주(기존 media_file_id) + 악보(PDF · 사진).
-- 선생님은 악보 위에 필기해 피드백하므로 악보 파일을 따로 둔다. 음악 밖 분야는 비워 둘 수 있다.
alter table submissions
  add column score_file_id uuid references media_files(id);

alter table submissions
  add constraint submissions_score_differs check (score_file_id is null or score_file_id <> media_file_id);

create unique index submissions_score_file_uniq on submissions(score_file_id) where score_file_id is not null;
