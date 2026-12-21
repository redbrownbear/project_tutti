-- 웹 v15 12.20(김진): 정산 확정 = 학생이 코멘트를 확인하거나 도착 후 order_auto_confirm_days(7일)가 지나 자동 확정될 때.
-- (코드: orderStates — completed에서만 정산을 만든다. 이미 만든 정산은 그대로)
-- 선생님이 자료 보완을 요청했는데 학생이 이 기간 안에 다시 올리지 않으면 코멘트 없이 그대로 확정 · 정산(환불 없음, 가정)
insert into app_settings (key, value) values ('material_fix_reply_days', '3') on conflict (key) do nothing;
