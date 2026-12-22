-- 악보마켓 맛보기(웹 v16): 첫 쪽의 위쪽(선생님이 고른 구절)만 선명하고 나머지는 모자이크인 이미지를 서버가 만들어 둔다.
-- 사기 전에는 원본 쪽을 내보내지 않고 이 맛보기 이미지만 내보낸다(전에는 맛보기 쪽 원본이 그대로 나갔다).
alter table comment_notes
  add column preview_bars smallint not null default 8 check (preview_bars in (4, 6, 8)),
  add column preview_file_id uuid references media_files(id);
comment on column comment_notes.preview_bars is '맛보기 구절(1~N마디). 화면에 보이는 말이자, 첫 쪽을 위에서 얼마나 선명하게 둘지 고르는 값';
comment on column comment_notes.preview_file_id is '서버가 만든 맛보기 이미지(위쪽만 선명 · 아래 모자이크 · 워터마크). 판매 신청 때 만든다';

alter table media_files drop constraint media_files_purpose_check;
alter table media_files add constraint media_files_purpose_check
  check (purpose in ('submission', 'voice_feedback', 'verification', 'profile', 'feedback_page', 'note_page', 'lesson_material', 'note_preview'));

-- 구절별로 첫 쪽을 위에서 얼마나 선명하게 둘지(0~1). 마디 위치는 악보마다 달라 자동으로 셀 수 없어 비율로 정한다.
-- 시안 임시값(시안의 1~8마디 = 위 42%). 관리자 정책에서 바꿀 수 있다.
insert into app_settings (key, value) values ('note_preview_clear_ratio', '{"4": 0.3, "6": 0.36, "8": 0.42}')
on conflict (key) do nothing;
