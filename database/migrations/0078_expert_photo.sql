-- 웹 v15 선생님 가입 1단계: 프로필 사진(필수). 파일은 media_files(purpose 'profile', 이미지만)
alter table expert_profiles add column photo_file_id uuid references media_files(id) on delete set null;
