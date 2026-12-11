-- 2026-12-10 회의 결정: 선생님 사전 등록. 출시 전에 프로필을 내고 심사를 받은 선생님은 '사전 등록'으로 표시한다
-- (혜택 내용은 아직 정하지 않음 — 표시만 한다). 심사 신청 때 정책값 teacher_preregistration_open이 켜져 있으면 표시하고,
-- 한 번 표시되면 출시(정책을 끈 뒤)에도 그대로 둔다.
alter table expert_profiles
  add column preregistered    boolean not null default false,
  add column preregistered_at timestamptz,
  add constraint expert_profiles_preregistered_at check (not preregistered or preregistered_at is not null);
create index expert_profiles_preregistered_idx on expert_profiles(status, updated_at) where preregistered;

-- 아직 출시 전이라 켬. 출시할 때 관리자가 정책 화면에서 끈다
insert into app_settings (key, value) values ('teacher_preregistration_open', 'true') on conflict (key) do nothing;
