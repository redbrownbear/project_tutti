-- 건의하기(2026-12-27 회의 · 2026-12-29 사용자): "제 악기가 없어요" 같은 요청을 1:1 문의보다 가볍게 받는다.
-- 따로 표를 만들지 않고 1:1 문의(inquiries)에 분류 하나(suggestion)를 더한다 — 관리자는 문의 화면에서 '건의'로 걸러 보고, 답하면 보낸 사람이 고객센터에서 본다.
alter table inquiries drop constraint inquiries_category_check;
alter table inquiries add constraint inquiries_category_check
  check (category in ('order', 'payment', 'account', 'teacher', 'etc', 'suggestion'));
