-- 2026-12-11 사용자 요청: 올린 영상을 서버에서 자동으로 압축해 원본을 바꾼다(전송 · 보관 비용).
-- 짧은 변 기준 최대 화소(720 = 720p). 값이 없으면 압축하지 않는다.
alter table media_jobs drop constraint media_jobs_kind_check;
alter table media_jobs add constraint media_jobs_kind_check check (kind in ('face_blur', 'compress'));
insert into app_settings (key, value) values ('video_compress_max_short_px', '720') on conflict (key) do nothing;
