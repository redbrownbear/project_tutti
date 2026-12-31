-- 코멘트 신청에서 IMSLP(저작권이 끝난 악보 사이트) 악보를 골라 붙인 것(2026-12-27 요청). 파일은 저장하지 않고 어느 판본인지만 남긴다.
--  { page, id, name, arrangement, sizeText, pages, edition, copyright } — 직접 올린 악보(score_file_id)와 함께 쓰지 않는다.
alter table submissions
  add column score_imslp jsonb check (score_imslp is null or (jsonb_typeof(score_imslp) = 'object' and score_file_id is null));
