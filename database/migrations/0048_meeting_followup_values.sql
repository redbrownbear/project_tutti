-- 2026-12-11 사용자 결정(회의 후속)
-- 추천 이벤트: 지금부터 시작, 끝나는 날은 정하지 않고 관리자가 나중에 넣는다(끝 값이 없으면 계속 진행)
insert into app_settings (key, value) values ('referral_event_starts_at', '"2026-12-11T00:00:00+09:00"') on conflict (key) do nothing;
-- 무응답 5번이면 휴면(새 신청 멈춤), 그 전 3번째에 경고
insert into app_settings (key, value) values ('expert_no_response_pause_count', '5') on conflict (key) do nothing;
insert into app_settings (key, value) values ('expert_no_response_warn_count', '3') on conflict (key) do nothing;
