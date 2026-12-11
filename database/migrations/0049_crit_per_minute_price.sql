-- 2026-12-11 사용자 결정: 코멘트 영상 길이 가격 — 1분당 추가 금액은 선생님이 상품마다 정한다(비우면 곡당 단일가).
-- 기본가에 포함된 길이(분)는 플랫폼 정책값(회의 예시 4분).
alter table expert_services add column per_minute_krw integer check (per_minute_krw > 0);
insert into app_settings (key, value) values ('crit_included_minutes', '4') on conflict (key) do nothing;
