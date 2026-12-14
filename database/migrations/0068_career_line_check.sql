-- admin v7 "악보마켓 표시": 대표 경력 한 줄은 운영팀이 서류로 확인한 것만 공개 화면(카드 · 프로필 · 악보마켓 괄호)에 보인다.
-- 선생님이 고치면 다시 확인 대기. 이미 적어 둔 한 줄도 확인 대기로 시작한다.
alter table expert_profiles
  add column career_line_status      text not null default 'none'
    check (career_line_status in ('none', 'pending', 'verified', 'fix_requested')),
  add column career_line_note        text check (char_length(career_line_note) <= 300),
  add column career_line_reviewed_at timestamptz,
  add column career_line_reviewed_by uuid references users(id);
update expert_profiles set career_line_status = 'pending' where career_line is not null;
create index expert_profiles_career_line_pending_idx on expert_profiles (user_id) where career_line_status = 'pending';
