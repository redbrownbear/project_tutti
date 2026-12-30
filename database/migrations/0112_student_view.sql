-- 웹 시안 v17 「학생 화면 넘겨 보며 고르기」: 선생님이 카드 · 상세 · 악보마켓에서 적은 내용 중 무엇을 보일지 고른 값.
-- 비어 있으면(null) 서버가 기본값으로 고른다. 모양과 규칙은 backend/api/src/modules/experts/studentView.ts
alter table expert_profiles add column student_view jsonb;
comment on column expert_profiles.student_view is '학생 화면에 보일 항목 { card, chips, en, off, mk }. null이면 기본값';
