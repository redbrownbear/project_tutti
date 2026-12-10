-- 2026-12-10 사용자 결정(웹 v4 #30 · admin v6 T-55): 레슨 가격(대면 · 온라인) 단위 1천 원. 관리자 정책 화면에서 바꾼다.
insert into app_settings (key, value) values ('lesson_price_unit_krw', '1000') on conflict (key) do nothing;
