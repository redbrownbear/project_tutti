-- 앱 v14 악보마켓 A안 · 상세 B안: 한 줄 소개(인용 상자) · 담긴 것 칩, HOT 순위(지난 7일 구매) · 지난주 대비 변동, NEW 표시.
alter table comment_notes
  add column tagline  text check (char_length(tagline) <= 60),
  add column includes text[] not null default '{}' check (cardinality(includes) <= 8);
-- 임시값(확정 필요): HOT 배지 상위 5개(시안 HOT top5), NEW는 판매 시작 14일 안
insert into app_settings (key, value) values
  ('market_hot_count', '5'),
  ('market_new_days', '14')
on conflict (key) do nothing;
