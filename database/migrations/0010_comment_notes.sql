-- 코멘트 노트(시안): 선생님이 필기한 악보를 판매한다. 등록 → 관리자 검수 → 판매 / 판매 중지.
-- 구매하면 바로 모든 쪽을 볼 수 있고, 사지 않은 사람에게는 맛보기 쪽만 이미지 주소를 준다(나머지는 잠김).
-- 가격 범위는 정책값 note_price_range({"min","max"}) — 없으면 1원 이상만 확인.

alter table media_files drop constraint media_files_purpose_check;
alter table media_files add constraint media_files_purpose_check
  check (purpose in ('submission', 'voice_feedback', 'verification', 'profile', 'feedback_page', 'note_page'));

create table comment_notes (
  id                   uuid primary key default gen_random_uuid(),
  expert_id            uuid not null references expert_profiles(user_id) on delete cascade,
  category_id          uuid not null references categories(id),
  title                text not null,            -- 곡명
  composer             text,
  description          text,
  price_krw            bigint not null check (price_krw > 0),
  preview_pages        integer[] not null default '{}', -- 맛보기 쪽 번호
  copyright_confirmed  boolean not null default false,
  status               text not null default 'draft'
                       check (status in ('draft', 'pending', 'on_sale', 'paused', 'rejected', 'suspended')),
  review_note          text,
  reviewed_by          uuid references users(id),
  reviewed_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index comment_notes_sale_idx on comment_notes(category_id, created_at desc) where status = 'on_sale';
create index comment_notes_expert_idx on comment_notes(expert_id);
create trigger comment_notes_updated_at before update on comment_notes
  for each row execute function set_updated_at();

create table comment_note_pages (
  note_id     uuid not null references comment_notes(id) on delete cascade,
  page_no     integer not null check (page_no >= 1),
  file_id     uuid not null unique references media_files(id),
  primary key (note_id, page_no)
);

-- 노트 구매도 주문이다(결제 · 환불 · 정산을 같이 쓴다). 서비스 대신 노트를 가리킨다
alter table orders alter column service_id drop not null;
alter table orders add column note_id uuid references comment_notes(id);
alter table orders add constraint orders_item_check check ((service_id is null) <> (note_id is null));
create index orders_note_idx on orders(note_id) where note_id is not null;
