-- 웹 시안 v17: 일정의 콩쿠르를 국제 · 국내로 나누고, 알림함의 결제 알림을 「결제」로 따로 표시한다.
alter table schedules add column scope text check (scope in ('international', 'domestic'));
comment on column schedules.scope is '콩쿠르일 때 국제 · 국내. 비어 있으면 정하지 않은 것(국내로 묶지 않는다)';
update schedules s set scope = src.scope
  from competition_sources src
 where s.source_id = src.id and s.kind = 'competition' and src.scope in ('international', 'domestic');

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in ('order', 'notice', 'pay'));
