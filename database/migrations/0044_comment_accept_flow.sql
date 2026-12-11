-- 2026-12-10 회의 결정: 코멘트 흐름 = 결제 → 선생님 수락 → 수락 후 7일 안에 완료.
-- 3일 안에 수락이 없으면 취소(전액 환불)하고 비슷한 선생님을 추천한다.
-- 무응답이 반복되면 공개 평점이 아니라 내부 기록으로 경고 · 휴면 처리한다(기준 횟수는 미정 → 정책값, 시드 없음).
insert into app_settings (key, value) values ('order_accept_hours', '72') on conflict (key) do nothing;
-- 마감은 이제 '수락 후 7일'(예전 값 120시간 = 접수 후 5일을 그대로 쓰던 경우만 바꾼다)
update app_settings set value = '168', updated_at = now() where key = 'order_feedback_deadline_hours' and value = '120'::jsonb;

create table expert_no_responses (
  id         bigint generated always as identity primary key,
  expert_id  uuid not null references users(id),
  order_id   uuid not null references orders(id),
  stage      text not null check (stage in ('accept', 'deliver')),
  created_at timestamptz not null default now(),
  unique (order_id, stage)
);
create index expert_no_responses_expert_idx on expert_no_responses(expert_id, created_at desc);
