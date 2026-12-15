-- 2026-12-15 사용자 요청: 토스 입점 심사 캡처를 위해 테스트 결제(결제창 건너뛰기)를 끈다.
-- 이제 결제는 토스 결제창으로 간다(DEV는 토스 테스트 키라 실제 돈은 나가지 않는다). 다시 켜려면 관리자 > 정책.
update app_settings set value = 'false' where key = 'payment_test_mode';
