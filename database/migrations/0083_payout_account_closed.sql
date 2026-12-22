-- 2026-12-22 사용자 결정: 개인정보 처리방침 · 약관을 실제 처리(계좌번호 암호화 보관 · 회사 직접 정산)에 맞춰 고치는 동안 정산 계좌 · 세무 정보 등록을 닫는다.
-- 이미 등록한 계좌는 그대로 두고, 닫혀 있는 동안 승인된 선생님은 계좌 없이도 메뉴를 쓴다. 다시 열려면 관리자 > 정책 '정산 계좌 등록 받기'.
insert into app_settings (key, value) values ('payout_account_open', 'false') on conflict (key) do update set value = excluded.value;
