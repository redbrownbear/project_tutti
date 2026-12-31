-- 12.27 시안: 가입 때 고객정보를 「나중에 하기」로 미룰 수 있다. 대신 고객정보 없이는 코멘트 신청 · 악보 구매를 받지 않는다.
-- 화면은 신청 · 구매 직전에 고객정보 창을 다시 띄우고, 서버는 주문을 만들 때 한 번 더 확인한다(user.customer_required).
insert into app_settings (key, value) values ('customer_info_required', 'true')
on conflict (key) do nothing;
