-- 2026-12-15 사용자: 코멘트는 다시 영상 올리기 → 길이로 금액 → 결제 흐름으로 되돌린다(0069를 되돌림).
-- 대신 영상 없이도 결제할 수 있고, 그러면 기본 금액(길이 추가 없음)을 받는다. 영상은 결제 뒤에 낸다.
update app_settings set value = 'true' where key = 'crit_upload_before_pay';
