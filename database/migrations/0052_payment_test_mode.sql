-- 2026-12-11 사용자 요청: 테스트하는 동안 결제를 건너뛸 수 있게(토스 결제창 없이 '결제 완료'로 진행).
-- 정책 payment_test_mode가 켜져 있을 때만 된다. 출시 전에 반드시 끈다(관리자 > 정책).
-- 테스트 결제는 provider 'test'로 남기고, 정산(선생님 지급)을 만들지 않으며, 환불은 결제사 없이 바로 취소로 처리한다.
alter table payments drop constraint payments_provider_check;
alter table payments add constraint payments_provider_check check (provider in ('toss', 'test'));
insert into app_settings (key, value) values ('payment_test_mode', 'true') on conflict (key) do nothing;
