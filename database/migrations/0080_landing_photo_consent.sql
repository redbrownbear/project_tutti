-- 2026-12-22 사용자: 선생님 가입 「내 소개」에서 소개(랜딩) 화면에 내 사진을 써도 되는지 따로 동의받는다(선택).
-- 동의한 때를 남기고, 끄면 null. 동의하지 않은 선생님은 랜딩에 사진 없이 이름 첫 글자로 나온다.
alter table expert_profiles add column landing_photo_agreed_at timestamptz;
