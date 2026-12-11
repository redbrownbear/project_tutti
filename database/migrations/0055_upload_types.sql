-- 2026-12-11 QA C-1: 운영 upload_limits에 영상만 있어서 이미지 · PDF · 녹음 올리기가 전부 거절됐다.
-- 빠진 유형만 넣는다(이미 있는 유형 값은 그대로 둔다). 값은 임시 — 관리자 정책으로 바꿀 수 있다.
update app_settings
   set value = jsonb_build_object(
         'image', jsonb_build_object(
           'maxBytes', 20971520,
           'mimeTypes', jsonb_build_array('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'),
           'extensions', jsonb_build_array('jpg', 'jpeg', 'png', 'webp', 'heic', 'heif')),
         'document', jsonb_build_object(
           'maxBytes', 31457280,
           'mimeTypes', jsonb_build_array('application/pdf'),
           'extensions', jsonb_build_array('pdf')),
         'audio', jsonb_build_object(
           'maxBytes', 1073741824,
           'mimeTypes', jsonb_build_array('audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/webm', 'audio/ogg'),
           'extensions', jsonb_build_array('mp3', 'm4a', 'aac', 'wav', 'webm', 'ogg'))
       ) || value,
       updated_at = now()
 where key = 'upload_limits';
