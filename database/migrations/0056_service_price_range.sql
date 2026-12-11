-- 2026-12-11 QA H-2: 0원 · 12,345원 · 1억 원 상품이 저장되던 것. 임시값(관리자 정책에서 바꿀 수 있음, 확정 필요)
insert into app_settings (key, value) values
  ('service_price_range', '{"min": 1000, "max": 5000000}'),
  ('crit_price_unit_krw', '1000')
on conflict (key) do nothing;
