-- 2026-12-10 사용자 결정: 모음 사이트는 쓰지 않고, 국내외 유명 콩쿠르의 공식 페이지를 하루 한 번 읽어 일정 후보를 만든다.
-- 후보는 관리자가 확인하고 올린다(날짜를 잘못 읽은 일정이 학생 '내 목표'에 들어가지 않게).

-- 학생에게 가장 중요한 날짜는 대회일보다 접수 마감
alter table schedules add column apply_ends_on date;

create table competition_sources (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 200),
  scope           text not null check (scope in ('international', 'domestic')),
  country         text,
  instruments     text[] not null default '{}',
  url             text not null unique check (url ~ '^https?://'),
  category_id     uuid references categories(id),
  is_active       boolean not null default true,
  last_checked_at timestamptz,
  last_hash       text,          -- 본문이 바뀌었을 때만 다시 읽는다
  last_status     text,          -- ok · unchanged · blocked(robots) · error
  last_error      text,
  created_at      timestamptz not null default now()
);

alter table schedules add column source_id uuid references competition_sources(id) on delete set null;

create table schedule_candidates (
  id            uuid primary key default gen_random_uuid(),
  source_id     uuid not null references competition_sources(id) on delete cascade,
  title         text not null,
  starts_on     date not null,
  ends_on       date,
  apply_ends_on date,
  url           text not null,
  snippet       text,           -- 날짜를 읽은 주변 글(관리자 확인용, 짧게)
  status        text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  schedule_id   uuid references schedules(id) on delete set null,
  decided_by    uuid references users(id),
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (source_id, starts_on)
);
create index schedule_candidates_pending_idx on schedule_candidates (created_at desc) where status = 'pending';

-- 처음 넣는 공식 페이지(2026-12-10 검색으로 확인한 주소). 관리자 화면에서 고치고 더할 수 있다
insert into competition_sources (name, scope, country, instruments, url) values
  ('쇼팽 국제 피아노 콩쿠르', 'international', 'PL', '{piano}', 'https://www.chopincompetition.pl/en'),
  ('차이콥스키 국제 콩쿠르', 'international', 'RU', '{piano,violin,cello,voice,winds}', 'https://tchaikovskycompetition.com/en/'),
  ('퀸 엘리자베스 콩쿠르(성악 2027)', 'international', 'BE', '{voice}', 'https://queenelisabethcompetition.be/en/competitions/voice-2027/'),
  ('퀸 엘리자베스 콩쿠르(바이올린 2028)', 'international', 'BE', '{violin}', 'https://concoursreineelisabeth.be/en/competitions/violin-2028/'),
  ('리즈 국제 피아노 콩쿠르', 'international', 'GB', '{piano}', 'https://www.leedspiano.com/competition/'),
  ('ARD 국제 음악 콩쿠르(뮌헨)', 'international', 'DE', '{}', 'https://www.ard-musikwettbewerb.de/en'),
  ('부조니 국제 피아노 콩쿠르', 'international', 'IT', '{piano}', 'https://www.busoni-mahler.eu/competition/en/schedule/'),
  ('파가니니 국제 바이올린 콩쿠르', 'international', 'IT', '{violin}', 'https://www.premiopaganini.it/'),
  ('반 클라이번 콩쿠르', 'international', 'US', '{piano}', 'https://cliburn.org/'),
  ('반 클라이번 청소년 콩쿠르 2027', 'international', 'US', '{piano}', 'https://cliburn.org/2027-junior-competition/'),
  ('이화·경향 음악콩쿠르', 'domestic', 'KR', '{}', 'https://business.khan.co.kr/ekconcours/guide/notice/view/1056'),
  ('윤이상 국제음악콩쿠르(통영)', 'domestic', 'KR', '{}', 'https://app.getacceptd.com/isangyun');
