-- 2026-12-10 사용자 결정(웹 v4 #13 #30): 선생님 악보 판매에 종류를 둔다 — 코멘트 악보(annotated) · 편곡(arrangement) · 작곡(composition).
-- 저작권 확인은 종류별 문구로 받고, 동의한 근거를 남긴다(own_work: 직접 만든 곡 / licensed_or_expired: 허락받았거나 저작권이 끝난 곡).
-- 가격 단위는 정책값 note_price_unit_krw(시안 1천 원).
alter table comment_notes
  add column kind text not null default 'annotated' check (kind in ('annotated', 'arrangement', 'composition')),
  add column copyright_basis text check (copyright_basis is null or copyright_basis in ('own_work', 'licensed_or_expired'));
update comment_notes set copyright_basis = 'licensed_or_expired' where copyright_confirmed;

insert into app_settings (key, value) values ('note_price_unit_krw', '1000') on conflict (key) do nothing;
