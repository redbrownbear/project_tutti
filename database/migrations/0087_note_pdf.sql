-- 악보마켓 '산 악보 PDF 내려받기'(웹 v16). 쪽 이미지를 한 PDF로 묶어 두고(처음 받을 때 만든다) 산 사람 · 올린 선생님에게만 내준다.
alter table comment_notes add column pdf_file_id uuid references media_files(id);
comment on column comment_notes.pdf_file_id is '쪽 이미지를 묶은 PDF(산 사람이 내려받는 파일). 처음 내려받을 때 만들고, 쪽이 바뀌면 비운다';
alter table orders add column note_downloaded_at timestamptz;
comment on column orders.note_downloaded_at is '악보 주문: 산 사람이 PDF를 처음 내려받은 시각(내가 산 악보의 내려받음 표시)';

alter table media_files drop constraint media_files_purpose_check;
alter table media_files add constraint media_files_purpose_check
  check (purpose in ('submission', 'voice_feedback', 'verification', 'profile', 'feedback_page', 'note_page', 'lesson_material', 'note_preview', 'note_pdf'));
