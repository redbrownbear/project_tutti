-- 지급 상태 확인 예약 작업이 마지막으로 토스에 물어본 때(승인 반려 · 만료는 웹훅이 없어서 주기적으로 확인한다)
alter table payouts add column checked_at timestamptz;
