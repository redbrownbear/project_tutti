-- 2026-12-10 사용자 결정: 코멘트 신청 때 파일 대신 유튜브 링크를 낼 수 있다(영상 서비스만).
-- 선생님은 앱 · 웹 안에서 재생하며 시간별 코멘트를 남긴다. 영상은 유튜브에 있으므로 우리 저장소에 원본이 없다.
alter table submissions alter column media_file_id drop not null;
alter table submissions add column youtube_id text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$');
alter table submissions add constraint submissions_one_source_check check ((media_file_id is null) <> (youtube_id is null));
