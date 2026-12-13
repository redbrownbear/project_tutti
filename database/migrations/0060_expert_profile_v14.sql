-- 앱 v14 선생님 가입 7단계 · 프로필 v13: 영문 이름, 레슨 대상(취미 심화 추가)과 대상별 레벨, 나이(대학생 · 시니어 추가),
-- 레슨 방식, 학력(최종 학위 · 단계별 학교) · 재직/출강(직위) · 입상(국제) · 심사 · 연주 활동 · 매니지먼트,
-- 대표 경력 한 줄(마켓), 전문 분야 태그, 가르치는 방식.
alter table expert_profiles drop constraint if exists expert_profiles_lesson_goals_check;
alter table expert_profiles add constraint expert_profiles_lesson_goals_check
  check (lesson_goals <@ array['major', 'hobby', 'hadv']::text[]);
alter table expert_profiles drop constraint if exists expert_profiles_teach_ages_check;
alter table expert_profiles add constraint expert_profiles_teach_ages_check
  check (teach_ages <@ array['kid', 'ele', 'teen', 'univ', 'adult', 'senior']::text[]);

alter table expert_profiles
  add column english_name   text check (char_length(english_name) <= 50),
  add column lesson_levels  jsonb check (lesson_levels is null or jsonb_typeof(lesson_levels) = 'object'),
  add column lesson_modes   text[] not null default '{}' check (lesson_modes <@ array['comment', 'online', 'offline']::text[]),
  add column career         jsonb check (career is null or jsonb_typeof(career) = 'object'),
  add column career_line    text check (char_length(career_line) <= 16),
  add column specialties    text[] not null default '{}' check (cardinality(specialties) <= 5),
  add column teaching_style text check (char_length(teaching_style) <= 400);

create index expert_profiles_degree_idx on expert_profiles ((career->>'degree'));
