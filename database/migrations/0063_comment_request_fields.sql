-- 앱 v14 연주 코멘트 신청 5단계: 익명(이름 · 사진 비공개, 얼굴 가림 확인), 곡 정보(작곡가 · 곡명 · 악장/부분 · 목적),
-- 점수 받기(기본 켬). 선생님 코멘트에는 항목별 점수(정확성 · 리듬 · 음색 · 페달 · 해석, 각 0~100)를 남긴다.
alter table submissions
  add column anonymous        boolean not null default false,
  add column face_confirmed_at timestamptz,
  add column composer         text check (char_length(composer) <= 60),
  add column piece_title      text check (char_length(piece_title) <= 100),
  add column movement         text check (char_length(movement) <= 60),
  add column purpose          text check (purpose in ('univ_exam', 'arts_school_exam', 'competition', 'recital', 'hobby', 'other')),
  add column want_scores      boolean not null default true;
alter table order_feedbacks
  add column scores jsonb check (scores is null or jsonb_typeof(scores) = 'object');
