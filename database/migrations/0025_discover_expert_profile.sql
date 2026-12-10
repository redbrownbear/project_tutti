-- 2026-12-10 사용자 결정(웹 v4 #3 #6 #9 #10 #11 #29): 선생님 프로필 항목.
--   lesson_goals    : 수업 목표 — major(전공 레슨: 입시 · 콩쿠르 · 연주회) · hobby(취미)
--   curriculum      : 커리큘럼 · 진행 방식(선택) {title, description, steps:[{period, content}]} — 비면 프로필에서 숨김
--   teach_ages      : 수업하는 나이 kid(유치원 · 미취학) · ele(초등) · teen(중 · 고등) · adult(성인). 고를 때는 1개 이상(서버 검사)
--   hobby_card      : 취미 카드 {message ≤40, show:[2개], years, songs, time}
--   hobby_price_krw : 선생님이 고른 취미 코멘트 가격. 비면 정책값(hobby_comment_price)으로 계산
--   offline_sido · offline_sigungu : 대면 레슨 지역(시/도 · 구). 선생님이 직접 고른다
-- 학교 상태(졸업 · 수료 · 재학 중)는 학교마다 expert_schools.status.

alter table expert_profiles
  add column lesson_goals    text[] not null default '{}' check (lesson_goals <@ array['major', 'hobby']::text[]),
  add column curriculum      jsonb check (curriculum is null or jsonb_typeof(curriculum) = 'object'),
  add column teach_ages      text[] not null default '{}' check (teach_ages <@ array['kid', 'ele', 'teen', 'adult']::text[]),
  add column hobby_card      jsonb check (hobby_card is null or jsonb_typeof(hobby_card) = 'object'),
  add column hobby_price_krw integer check (hobby_price_krw is null or hobby_price_krw > 0),
  add column offline_sido    text check (offline_sido is null or char_length(offline_sido) between 1 and 20),
  add column offline_sigungu text check (offline_sigungu is null or char_length(offline_sigungu) between 1 and 20),
  add constraint expert_profiles_region_check check (offline_sigungu is null or offline_sido is not null);

create index expert_profiles_goals_idx on expert_profiles using gin (lesson_goals);
create index expert_profiles_region_idx on expert_profiles (offline_sido, offline_sigungu) where offline_sido is not null;

alter table expert_schools
  add column status text check (status is null or status in ('graduated', 'completed', 'enrolled'));
