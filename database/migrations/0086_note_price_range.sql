-- 악보마켓 악보 가격 범위(웹 v16 시안: 5,000~50,000원 · 1천 원 단위). 시안 임시값 — 관리자 정책에서 바꿀 수 있다.
-- 범위가 없던 동안에는 상품 공통 범위(1천~500만 원)가 적용됐다. 이미 올라온 악보 값은 그대로 두고, 새로 만들거나 값을 바꿀 때부터 본다.
insert into app_settings (key, value) values ('note_price_range', '{"min": 5000, "max": 50000}')
on conflict (key) do nothing;
