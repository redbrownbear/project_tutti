-- 웹 v15 12.19~20(김진): 선생님 가입 1단계 연락처(필수, 학생에게 안 보임) · 임시저장(다시 들어오면 이어서).
-- 연락처는 학생이 코멘트를 사면 알리고 심사 결과 · 정산 같은 일을 전하려고 받는다. 휴대폰 문자 인증은 아직 없다.
alter table expert_profiles
  add column contact_phone text check (contact_phone is null or contact_phone ~ '^0\d{9,10}$'),
  add column contact_email text check (contact_email is null or length(contact_email) <= 200),
  add column contact_email_public boolean not null default false;

-- 임시저장: 사용자마다 하나(선생님 프로필을 만들기 전에도 저장할 수 있다). 심사 신청하면 지운다
create table expert_onboarding_drafts (
  user_id    uuid primary key references users(id) on delete cascade,
  step       integer not null check (step between 0 and 20),
  data       jsonb not null,
  saved_at   timestamptz not null default now()
);
