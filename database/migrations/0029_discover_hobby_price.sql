-- 2026-12-10 사용자 결정(웹 v4 #11): 취미 코멘트 가격 정책 — 시안(앱 v12) 값으로 시드, 관리자 정책 화면에서 바꾼다.
-- 선생님이 정하지 않으면 기본 코멘트 가격 × 0.4를 1만 원 단위로 반올림, 최저 2만 원. 선생님은 2 · 3 · 4 · 5만 원 중에서 고른다.
-- 주문 금액은 서버가 이 값으로 계산한다(주문 사본에 audience='hobby' · 기본 가격을 남김).
insert into app_settings (key, value) values
  ('hobby_comment_price', '{"ratio": 0.4, "minKrw": 20000, "roundKrw": 10000, "optionsKrw": [20000, 30000, 40000, 50000]}')
on conflict (key) do nothing;
