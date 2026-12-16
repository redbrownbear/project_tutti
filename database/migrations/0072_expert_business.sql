-- 2026-12-16 토스페이먼츠 입점 심사 보완: 사업자등록증이 없는 개인 강사는 입점할 수 없다.
-- 선생님 가입 때 사업자등록번호 · 상호 · 대표자 · 사업자등록증 파일을 받고, 운영팀이 심사 승인할 때 함께 확인한다.
-- 정책값 teacher_business_required가 켜져 있으면 이것이 없을 때 심사 신청 · 승인을 막는다.
-- 2026-12-16 사용자: 다른 PG사를 알아보는 중이라 보류 → 기본은 끔. 웹 · 앱 가입 화면(사업자 정보 칸)을 만든 뒤 켠다.
alter table expert_profiles
  add column biz_number      text check (biz_number ~ '^[0-9]{10}$'),
  add column biz_name        text check (char_length(biz_name) between 1 and 100),
  add column biz_owner       text check (char_length(biz_owner) between 1 and 50),
  add column biz_file_id     uuid references media_files(id),
  add column biz_verified_at timestamptz,
  add column biz_verified_by uuid references users(id);

insert into app_settings (key, value) values ('teacher_business_required', 'false') on conflict (key) do nothing;
