-- 앱 v14 가입 질문(학생): 장르 · 악기(category_ids) · 레슨 유형(goals: major/hobby/hadv) · 유형별 레벨 · 원하는 방식 · 대면 지역.
-- 홈 개인화(필터 기본값)에 쓰고, 이용 안내(튜토리얼 5장)는 역할마다 한 번 보여 준다.
alter table student_profiles
  add column genre   text check (genre in ('classical', 'popular', 'gugak')),
  add column levels  jsonb check (levels is null or jsonb_typeof(levels) = 'object'),
  add column methods text[] not null default '{}' check (methods <@ array['comment', 'online', 'offline']::text[]),
  add column region  text check (char_length(region) <= 20),
  add column onboarded_at timestamptz;
alter table users
  add column tutorial_student_at timestamptz,
  add column tutorial_teacher_at timestamptz;
