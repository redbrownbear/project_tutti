-- 페이플 결제(2026-12-19 토스 대신 선택). 예전 토스 결제 기록은 그대로 두고 결제사 값에 'payple'을 더한다.
alter table payments drop constraint payments_provider_check;
alter table payments add constraint payments_provider_check check (provider in ('toss', 'test', 'payple'));
