-- 레슨 결제 대기 주문이 시간 칸을 붙잡는 한도(분). 결제창을 닫고 떠나면 그 시간이 레슨 시작까지 막히던 문제.
-- 결제 대기로 들어온 뒤 이 시간이 지나도록 결제가 안 되면 예약 작업이 취소하고 칸을 푼다. 임시값 30분(확인 필요).
insert into app_settings (key, value) values ('lesson_unpaid_hold_minutes', '30')
on conflict (key) do nothing;
