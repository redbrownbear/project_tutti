-- 올린 파일의 원래 이름. 올린 본인에게만 보여 준다(이름에 학생 실명이 들어 있을 수 있어 선생님에게는 주지 않는다).
-- 예전에 올린 파일은 null. 파일을 지우면 이름도 지운다.
alter table media_files add column if not exists file_name text;
-- 악보 쪽수. 화면이 PDF를 읽어 센 값이라 보여 주는 데만 쓴다. 모르면 null
alter table media_files add column if not exists page_count int check (page_count between 1 and 2000);
create or replace function clear_media_file_name() returns trigger language plpgsql as $$
begin
  new.file_name := null;
  return new;
end $$;
create trigger media_files_clear_name before update on media_files
  for each row when (new.status = 'deleted' and new.file_name is not null) execute function clear_media_file_name();
