-- 웹 v4 #27: 선생님 마감 미루기. 주문마다 정책 횟수 · 시간만큼(시안: 한 번 · 24시간). 누가 · 언제 미뤘는지 남긴다.
alter table orders add column deadline_extension_count integer not null default 0 check (deadline_extension_count >= 0);
alter table orders add column deadline_extended_at timestamptz;
alter table orders add column deadline_extended_by uuid references users(id);

insert into app_settings (key, value) values ('order_deadline_extension', '{"maxCount": 1, "hours": 24}')
on conflict (key) do nothing;
