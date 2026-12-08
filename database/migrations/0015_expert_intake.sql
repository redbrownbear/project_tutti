-- 선생님 접수 설정: 주간 접수 한도(넘으면 그 주는 자동 마감) · 잠시 멈춤. 크리틱(코멘트) 주문에만 적용한다
alter table expert_profiles
  add column weekly_limit  int check (weekly_limit is null or weekly_limit between 1 and 1000),
  add column intake_paused boolean not null default false;
