-- 2026-12-22 사용자 결정: PG 연결 전까지 회원(학생 · 선생님)만 모은다. 새 주문 · 악보 구매 · 결제를 서버에서 막는다(DEV · LIVE).
-- PG를 연결하면 관리자 > 정책 '거래 열기'를 켠다. 결제 시험을 하는 환경에서는 그 환경만 켜면 된다.
insert into app_settings (key, value) values ('trade_open', 'false') on conflict (key) do update set value = excluded.value;
