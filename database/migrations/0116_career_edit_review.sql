-- 승인된 선생님이 학력 · 경력을 고치면 운영팀이 확인할 때까지 학생 화면에는 지금 내용이 보인다(웹 시안 v17 「내 정보 수정」).
-- 고친 내용은 *_next에 두었다가 확인하면 career · student_view로 옮긴다. career_next_note가 있으면 운영팀이 되돌려 보낸 것.
alter table expert_profiles
  add column career_next jsonb,
  add column student_view_next jsonb,
  add column career_next_at timestamptz,
  add column career_next_note text;
create index expert_profiles_career_next_idx on expert_profiles (career_next_at) where career_next_at is not null;

-- 끄면 예전처럼 저장하는 즉시 학생 화면에 보인다
insert into app_settings (key, value) values ('career_edit_review', 'true') on conflict (key) do nothing;
