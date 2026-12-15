-- 2026-12-15 사용자 요청: 결제 테스트 동안 코멘트를 영상 없이 바로 결제할 수 있게.
-- false = 상품 고르고 바로 결제 → 결제 뒤에 영상(길이 추가 금액 없음). true = 예전처럼 영상 먼저 올려 금액 확인 뒤 결제.
-- 관리자 > 정책에서 바꾼다. 이 값은 주문을 만들 때 주문 사본(payBeforeUpload)에 남아, 바꿔도 이미 만든 주문은 그대로다.
insert into app_settings (key, value) values ('crit_upload_before_pay', 'false') on conflict (key) do nothing;
