-- 웹 v4 #22: 가입 정보 — 태어난 해, 만 14세 미만(일 수 있으면) 법정대리인 동의 시각.
-- 태어난 해만 받으므로 올해 만 14세가 안 될 수 있는 해(올해 - 태어난 해 <= 14)는 동의를 받는다.
alter table users add column birth_year integer check (birth_year between 1900 and 2100);
alter table users add column age_confirmed_at timestamptz;
alter table users add column guardian_consent_at timestamptz;
