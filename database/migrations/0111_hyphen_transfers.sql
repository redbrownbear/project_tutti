-- 하이픈 송금: 지급 하나에 하이픈 일련번호 하나. 하이픈은 거래를 '보낸 날 + 6자리 일련번호(매일 000000부터)'로만 구분하므로
-- 결과를 다시 조회하려면 보낼 때 쓴 날짜와 번호를 남겨 둬야 한다. 지급 id가 기본키라 같은 지급은 두 번 보낼 수 없다.
create table hyphen_transfers (
  payout_id  uuid primary key references payouts(id) on delete restrict,
  send_date  date not null,                                         -- 한국 날짜
  seq_no     integer not null check (seq_no between 0 and 999999),
  created_at timestamptz not null default now(),
  unique (send_date, seq_no)
);
