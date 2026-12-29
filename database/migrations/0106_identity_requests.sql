-- 인증 업체 창으로 하는 본인인증(KG이니시스 통합인증): 창을 연 사람과 돌아온 결과를 잇는다.
-- 결과는 업체 창(브라우저)이 로그인 정보 없이 서버로 보내므로, 추측할 수 없는 번호 하나를 한 번만 쓰게 한다.
create table identity_requests (
  -- 업체에 가맹점 거래 번호로 넘기는 값(20자)
  id          text primary key,
  user_id     uuid not null references users (id) on delete cascade,
  provider    text not null,
  created_at  timestamptz not null default now(),
  -- 결과를 받은 시각. 두 번째부터는 받지 않는다
  finished_at timestamptz,
  -- 끝난 결과: ok / 업체 결과코드 / 우리 쪽 이유(문의 대조용. 개인정보는 남기지 않는다)
  result      text
);
create index identity_requests_user_idx on identity_requests (user_id, created_at desc);
