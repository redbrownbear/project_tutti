-- 앱 v14 선생님 내 정보 "공개 설정 · 이름 가리기": 승인 뒤 신청 → 관리자 승인이면 "윤OO 선생님", 사진 숨김, 이력은 그대로.
alter table expert_profiles
  add column anon_status       text not null default 'none' check (anon_status in ('none', 'pending', 'approved', 'rejected')),
  add column anon_reason       text check (anon_reason in ('dual_job', 'org_rule', 'safety', 'other')),
  add column anon_detail       text check (char_length(anon_detail) between 10 and 300),
  add column anon_file_id      uuid references media_files(id),
  add column anon_requested_at timestamptz,
  add column anon_reviewed_at  timestamptz,
  add column anon_reviewed_by  uuid references users(id),
  add column anon_review_note  text check (char_length(anon_review_note) <= 300);
create index expert_profiles_anon_pending_idx on expert_profiles (anon_requested_at) where anon_status = 'pending';
