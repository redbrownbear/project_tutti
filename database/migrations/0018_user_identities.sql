-- 카카오 · 네이버 로그인 연결. 한 회원(users)에 여러 회사 계정을 묶는다.
-- 로그인하면 (회사, 회사 사용자 번호)로 회원을 찾고, Firebase 토큰은 그 회원의 firebase_uid로 내준다.
create table user_identities (
  provider          text not null check (provider in ('kakao', 'naver')),
  provider_user_id  text not null,
  user_id           uuid not null references users(id) on delete cascade,
  email             text,
  created_at        timestamptz not null default now(),
  primary key (provider, provider_user_id)
);
create index user_identities_user_idx on user_identities(user_id);
-- 회원 한 명에 회사마다 계정 하나
create unique index user_identities_user_provider_idx on user_identities(user_id, provider);

-- 지금까지 카카오 · 네이버로 가입한 회원
insert into user_identities (provider, provider_user_id, user_id, email)
select split_part(firebase_uid, ':', 1), substr(firebase_uid, strpos(firebase_uid, ':') + 1), id, email
  from users
 where firebase_uid ~ '^(kakao|naver):.+'
on conflict do nothing;
