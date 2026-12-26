-- 웹 v17 고객정보(가입 질문 맨 앞 · 마이 › 내 정보). 선생님에게는 공개하지 않고 본인과 관리자만 본다.
-- 옛 회원은 모두 비어 있다(내 정보를 저장할 때 채운다). 만 나이 확인 칸(birth_year · guardian_consent_at)은 0033 그대로 쓴다.
alter table users
  -- self: 본인이 가입, guardian: 보호자(법정대리인)가 대신 가입
  add column joined_by     text check (joined_by in ('self', 'guardian')),
  -- 배우는 사람의 생년월일(보호자가 가입했어도 배우는 사람 기준)
  add column birth_date    date check (birth_date >= date '1900-01-01'),
  add column guardian_name text check (char_length(guardian_name) between 1 and 50),
  -- 연락받을 번호 · 이메일(보호자가 가입했으면 보호자 것). 로그인 계정 이메일(users.email)은 로그인할 때마다 계정을 따라가므로 따로 둔다
  add column phone         text check (phone ~ '^(01[0-9]{8,9}|\+[0-9]{8,15})$'),
  add column contact_email text check (char_length(contact_email) <= 254),
  add column english_name  text check (char_length(english_name) between 1 and 50),
  add column nickname      text check (char_length(nickname) between 1 and 30);
-- 「배우고 싶은 음악」(0090이 만든다). 0090 없이 이 파일만 있는 DB에서도 /me가 돌게 없으면 만든다
alter table student_profiles add column if not exists music_style jsonb;
