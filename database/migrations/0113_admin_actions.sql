-- 어드민 시안 v8에 있던 운영자 동작: 선생님 · 소개 영상 노출 중지, 운영자 마감 연장, 리뷰 숨김 사유, 신고 조치 결과, 운영 메모, 없는 학교 반려.

-- 노출 중지한 선생님은 목록 · 검색 · 상세 · 새 주문 · 악보마켓에서 빠진다. 자격(status)은 그대로라 받은 주문은 마칠 수 있다
alter table expert_profiles add column hidden_at timestamptz;
alter table expert_profiles add column hidden_reason text;
comment on column expert_profiles.hidden_at is '운영자가 노출을 중지한 시각. null이면 공개';

-- 승인해 공개한 소개 영상을 운영자가 내린 것. status는 approved 그대로
alter table expert_media add column hidden_at timestamptz;
alter table expert_media add column hidden_reason text;
comment on column expert_media.hidden_at is '운영자가 노출을 중지한 시각. null이면 status대로';

alter table reviews add column hidden_reason text;
comment on column reviews.hidden_reason is '운영자가 숨긴 사유(운영팀만 봄)';

alter table reports add column resolution_action text;
comment on column reports.resolution_action is '운영자가 고른 조치 · 기각 사유(운영팀만 봄). 신고한 사람에게 보낸 글은 resolution_note';

-- 선생님이 미룬 것(deadline_extension_count · deadline_extended_at)과 따로 둔다: 선생님이 미룰 수 있는 횟수는 줄지 않는다
alter table orders add column ops_extended_at timestamptz;
alter table orders add column ops_extended_days integer not null default 0 check (ops_extended_days >= 0);
comment on column orders.ops_extended_days is '운영자가 마감을 미룬 날 수의 합';

alter table users add column admin_memo text check (char_length(admin_memo) <= 1000);
comment on column users.admin_memo is '운영자끼리만 보는 메모. 탈퇴하면 지운다';

-- 선생님이 적은 「목록에 없는 학교」를 운영자가 반려한 것. 같은 이름을 다른 선생님이 적으면 다시 확인 목록에 나온다
create table school_name_rejections (
  expert_id    uuid not null references expert_profiles(user_id) on delete cascade,
  name_key     text not null,
  name         text not null,
  reason       text not null,
  rejected_by  uuid references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (expert_id, name_key)
);
comment on column school_name_rejections.name_key is '띄어쓰기를 빼고 소문자로 바꾼 이름(experts/schools.ts의 견주는 방식)';
