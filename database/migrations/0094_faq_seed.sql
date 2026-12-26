-- 자주 묻는 질문 기본 3개(웹 v17 시안, 확정 정책 기준). 운영팀이 올린 질문이 하나라도 있으면 아무것도 넣지 않는다.
-- {{ACCEPT_DAYS}} · {{DELIVER_DAYS}}는 보여 줄 때 서버가 정책값(수락 기한 · 완료 마감)으로 바꾼다. id를 정해 둬서 DEV → LIVE로 옮겨도 겹치지 않는다.
insert into faqs (id, category, question, answer, sort_order)
select v.id::uuid, v.category, v.question, v.answer, v.sort_order
  from (values
    ('5f0a1700-0000-4000-8000-000000000001', 'order', '필기한 악보는 언제 도착하나요?',
     '선생님이 결제 후 {{ACCEPT_DAYS}}일 안에 수락하고, 수락한 날부터 {{DELIVER_DAYS}}일 안에 도착해요. 기한 안에 도착하지 않으면 자동으로 전액 환불돼요.', 1),
    ('5f0a1700-0000-4000-8000-000000000002', 'payment', '신청을 취소하고 환불받을 수 있나요?',
     '선생님이 수락하기 전에는 내 코멘트 > 신청 상세에서 취소하면 전액 환불돼요. 선생님이 결제 후 {{ACCEPT_DAYS}}일 안에 수락하지 않으면 자동으로 전액 환불돼요. 수락한 뒤에는 취소할 수 없어요.', 2),
    ('5f0a1700-0000-4000-8000-000000000003', 'etc', '올린 영상은 누가 볼 수 있나요?',
     '신청한 선생님만 재생할 수 있고, 내려받을 수는 없어요.', 3)
  ) as v(id, category, question, answer, sort_order)
 where not exists (select 1 from faqs);
