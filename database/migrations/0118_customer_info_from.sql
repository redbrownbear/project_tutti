-- 고객정보(생년월일 · 연락처 · 보호자)와 영어 이름 · 닉네임 · 배우고 싶은 음악을 받기 시작하는 때.
-- 처리방침은 바뀐 내용을 시행 7일 전부터 알린다. LIVE에는 2026-12-31에 처음 알리므로 2027-01-07부터 받는다(2026-12-31 사용자 결정).
-- DEV는 배포 설정(POLICY_PRESET)이 지난 날짜로 바꿔 계속 받는다.
insert into app_settings (key, value) values ('customer_info_from', '"2027-01-07T00:00:00+09:00"') on conflict (key) do nothing;
