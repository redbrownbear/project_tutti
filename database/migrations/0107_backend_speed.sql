-- 서버 점검(2026-12-29): 데이터가 많아지면 느려지는 조회를 받쳐 주는 인덱스와, 주문마다 처음 접수된 시각 칸.
-- 값의 뜻은 바뀌지 않는다. 화면에 새로 보이는 것도 없다.

-- 1) 파일이 어디에 붙었는지 찾기(영상 · 첨부를 열 때마다 확인하는 권한 검사, 내 파일, 관리자 파일 목록)
create index submissions_media_file_idx on submissions (media_file_id) where media_file_id is not null;
create index comments_voice_file_idx on comments (voice_file_id) where voice_file_id is not null;
create index comments_attachment_file_idx on comments (attachment_file_id) where attachment_file_id is not null;
create index order_questions_answer_file_idx on order_questions (answer_file_id) where answer_file_id is not null;
create index comment_notes_preview_file_idx on comment_notes (preview_file_id) where preview_file_id is not null;
create index expert_documents_file_idx on expert_documents (file_id);
-- 관리자 파일 목록(최신 먼저): 저장소에 남아 있는 파일만
create index media_files_stored_idx on media_files (created_at desc, id desc)
  where status in ('uploaded', 'expired', 'delete_failed');
-- 파일 정리 작업: 기한을 아직 안 잡은 제출 파일
create index media_files_open_retention_idx on media_files (id)
  where purpose = 'submission' and status = 'uploaded' and expires_at is null;

-- 2) 찜 수 · 최근 30일 신청 수(선생님 목록)
create index favorites_expert_idx on favorites (expert_id);
create index orders_expert_paid_idx on orders (expert_id, paid_at) where paid_at is not null;

-- 3) 악보마켓 판매 수 · 주간 순위
create index orders_note_sold_idx on orders (note_id, created_at)
  where note_id is not null and status in ('paid', 'completed');

-- 4) 지급 건에 묶인 정산 · 조정(지급 결과 반영), 확정 시각 순(매출 · 통계)
create index settlements_payout_idx on settlements (payout_id) where payout_id is not null;
create index settlement_adjustments_payout_idx on settlement_adjustments (payout_id) where payout_id is not null;
create index settlements_confirmed_idx on settlements (confirmed_at);
create index payments_approved_idx on payments (approved_at) where approved_at is not null;

-- 5) 주문이 처음 접수된 시각. 평균 회신 시간을 낼 때 주문마다 상태 기록을 뒤지지 않게 한다.
--    상태를 바꾸는 곳(transitionOrder)이 처음 접수될 때 한 번 적는다. 기록이 원본이고 이 칸은 그 값을 옮겨 적은 것이다.
alter table orders add column submitted_at timestamptz;
-- 옮겨 적는 동안 모든 주문의 updated_at이 지금으로 바뀌지 않게 한다(파일 보관 기한 · 작업 순서가 이 값을 본다)
alter table orders disable trigger orders_updated_at;
update orders o set submitted_at = h.at
  from (select order_id, min(created_at) as at from order_status_history where to_status = 'submitted' group by order_id) h
 where h.order_id = o.id;
alter table orders enable trigger orders_updated_at;
create index orders_expert_reply_idx on orders (expert_id) include (submitted_at, delivered_at)
  where delivered_at is not null and submitted_at is not null;
