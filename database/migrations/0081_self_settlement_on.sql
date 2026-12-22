-- 2026-12-22 사용자 결정: 선생님 지급은 자체 정산(페이플이 회사에 정산 → 회사가 수수료 · 원천세를 빼고 선생님께 이체).
-- DEV · LIVE 모두 정산 계좌 등록을 연다. 실제 이체는 관리자 검토 · 승인 뒤에만 나간다. 다시 끄려면 관리자 > 정책.
insert into app_settings (key, value) values ('self_settlement_enabled', 'true')
  on conflict (key) do update set value = excluded.value;
