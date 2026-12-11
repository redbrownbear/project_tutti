-- 2026-12-11 관리자 추가: 회사 Google 계정 이메일을 미리 등록해 두면, 그 계정으로 관리자 웹에 처음 들어올 때 관리자 역할을 받는다.
-- (이미 가입한 회원은 관리자 웹 '회원' 상세에서 바로 관리자로 지정한다.)
create table admin_invites (
  email       text primary key check (email = lower(email)),
  invited_by  uuid references users(id),
  created_at  timestamptz not null default now()
);

-- 사용자 요청(2026-12-11)으로 추가하는 관리자
insert into admin_invites (email) values ('xmrtn30@marketmile.net') on conflict do nothing;
