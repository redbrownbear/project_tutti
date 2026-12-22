-- 악보마켓 구매 동의 기록. 구매 창에서 받는 동의(개인 연습용 · 구매 후 환불 없음)를 주문에 시각으로 남긴다.
-- 동의 없이 온 구매 요청은 서버가 받지 않는다. 문구가 바뀌어도 '언제 동의했는지'는 주문에 남는다.
alter table orders add column note_agreed_at timestamptz;
comment on column orders.note_agreed_at is '악보마켓 구매 창에서 안내(개인 연습용 · 환불)에 동의한 시각. 악보 주문에만 값이 있다';
