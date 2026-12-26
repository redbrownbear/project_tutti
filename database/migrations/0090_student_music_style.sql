-- 학생 가입 질문 「어떤 음악을 배우고 싶어요?」(웹 v17): 실용음악을 취미로 배우는 학생만 고른다.
-- { music: 음악 이름들, wants: 배우고 싶은 것들, other: 직접 적은 음악 } — 선생님 찾기 「내 맞춤」 순서에만 쓴다. null은 안 고름.
alter table student_profiles
  add column music_style jsonb check (music_style is null or jsonb_typeof(music_style) = 'object');
