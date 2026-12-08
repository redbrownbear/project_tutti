-- 리뷰(시안): 수강생이 확정한 주문에 별점 1~5 · 좋았던 점 태그 · 글. 주문 하나에 하나.
-- 추가 질문(시안): 코멘트가 도착한 뒤 정해진 기간 안에 한 번, 선생님은 글(+필기 이미지)로 답한다.

create table reviews (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null unique references orders(id),
  buyer_id    uuid not null references users(id),
  expert_id   uuid not null references expert_profiles(user_id),
  stars       smallint not null check (stars between 1 and 5),
  tags        text[] not null default '{}',
  body        text check (char_length(body) <= 1000),
  is_hidden   boolean not null default false,   -- 신고 처리로 숨김
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index reviews_expert_idx on reviews(expert_id, created_at desc) where not is_hidden;
create trigger reviews_updated_at before update on reviews
  for each row execute function set_updated_at();

create table order_questions (
  order_id        uuid primary key references orders(id),
  question        text not null check (char_length(question) between 1 and 1000),
  asked_at        timestamptz not null default now(),
  answer          text check (char_length(answer) <= 3000),
  answer_file_id  uuid references media_files(id),
  answered_at     timestamptz
);

-- 추가 질문 기한(코멘트 도착 뒤 며칠)은 미정 정책이라 넣지 않는다 — 관리자 정책 메뉴 order_followup_days. 값이 없으면 기한 없음
