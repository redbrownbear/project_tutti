-- 선생님 경력: 학교 마스터 · 출신/출강 학교 · 인증 서류(관리자 확인 → '경력 확인됨') · 소개 영상(유튜브 링크, 관리자 확인 뒤 공개)
-- 출생연도는 나이대만 공개한다.

create table schools (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 1 and 100),
  short_name  text check (short_name is null or char_length(short_name) <= 30),
  name_en     text check (name_en is null or char_length(name_en) <= 150),
  region      text not null default 'domestic' check (region in ('domestic', 'overseas')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table expert_schools (
  expert_id  uuid not null references expert_profiles(user_id) on delete cascade,
  school_id  uuid not null references schools(id),
  relation   text not null check (relation in ('alumni', 'teaching')),
  detail     text check (detail is null or char_length(detail) <= 50),
  primary key (expert_id, school_id, relation)
);
create index expert_schools_school_idx on expert_schools (school_id, relation);

alter table expert_profiles
  add column birth_year     int check (birth_year is null or birth_year between 1900 and 2100),
  add column gender         text check (gender is null or gender in ('female', 'male')),
  add column professor_type text check (professor_type is null or professor_type in ('professor', 'adjunct', 'lecturer'));

create table expert_documents (
  id           uuid primary key default gen_random_uuid(),
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  kind         text not null check (kind in ('education', 'employment', 'award', 'other')),
  title        text not null check (char_length(title) between 1 and 100),
  file_id      uuid not null references media_files(id),
  status       text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  review_note  text,
  reviewed_by  uuid references users(id),
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index expert_documents_expert_idx on expert_documents (expert_id, created_at);
create index expert_documents_status_idx on expert_documents (status, created_at);

create table expert_media (
  id           uuid primary key default gen_random_uuid(),
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  url          text not null check (url ~ '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  title        text check (title is null or char_length(title) <= 100),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note  text,
  reviewed_by  uuid references users(id),
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index expert_media_expert_idx on expert_media (expert_id, created_at);
create index expert_media_status_idx on expert_media (status, created_at);
