-- admin v7: 운영팀이 승인된 이름 가리기를 실명으로 되돌릴 수 있게 'revoked' 상태를 더한다(선생님은 다시 신청 가능).
alter table expert_profiles drop constraint if exists expert_profiles_anon_status_check;
alter table expert_profiles add constraint expert_profiles_anon_status_check
  check (anon_status in ('none', 'pending', 'approved', 'rejected', 'revoked'));
