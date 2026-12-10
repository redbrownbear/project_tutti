-- 2026-12-10 사용자 결정(웹 v4 #1 #2): 큰 분류 5개 = 음악 · 체육 · 아나운서 · 연기 · 입시컨설팅(오픈 예정).
-- 무용 · CEO는 지우지 않고 끈다(is_active=false) — 이미 참조한 선생님 · 대기자 데이터가 깨지지 않게.
-- 음악 장르(클래식 · 실용음악 · 국악)는 분류 단계를 늘리지 않고 악기(하위 분류)의 genre 컬럼으로 둔다.
-- 기존 분류 id · slug는 그대로 쓴다(피아노 · 성악 · 바이올린 · 첼로는 클래식).

alter table categories add column genre text check (genre is null or genre in ('classical', 'popular', 'gugak'));

update categories set is_active = false
 where slug in ('dance', 'ceo')
    or parent_id in (select id from categories where slug in ('dance', 'ceo'));

update categories set sort_order = 1 where slug = 'music';
update categories set sort_order = 2 where slug = 'sports';
update categories set sort_order = 3, name = '아나운서' where slug = 'broadcast';
update categories set sort_order = 4 where slug = 'acting';

insert into categories (slug, name, sort_order, media_types, is_open) values
  ('consult', '입시컨설팅', 5, '{document,video}', false)
on conflict (slug) do nothing;

update categories set genre = 'classical' where slug in ('music-piano', 'music-voice', 'music-violin', 'music-cello');

-- 악기 시드. 순서는 장르별로 100 단위(클래식 1~ · 실용 101~ · 국악 201~)
insert into categories (parent_id, slug, name, sort_order, media_types, is_open, genre)
select p.id, c.slug, c.name, c.sort_order, '{audio,video,image,document}', p.is_open, c.genre
  from (values
    ('music-viola',        '비올라',          5, 'classical'),
    ('music-contrabass',   '더블베이스',      6, 'classical'),
    ('music-harp',         '하프',            7, 'classical'),
    ('music-cl-guitar',    '클래식 기타',     8, 'classical'),
    ('music-flute',        '플루트',          9, 'classical'),
    ('music-oboe',         '오보에',         10, 'classical'),
    ('music-clarinet',     '클라리넷',       11, 'classical'),
    ('music-bassoon',      '바순',           12, 'classical'),
    ('music-saxophone',    '색소폰',         13, 'classical'),
    ('music-horn',         '호른',           14, 'classical'),
    ('music-trumpet',      '트럼펫',         15, 'classical'),
    ('music-trombone',     '트롬본',         16, 'classical'),
    ('music-tuba',         '튜바',           17, 'classical'),
    ('music-percussion',   '타악기',         18, 'classical'),
    ('music-organ',        '오르간',         19, 'classical'),
    ('music-composition-cl', '작곡',         20, 'classical'),
    ('music-conducting',   '지휘',           21, 'classical'),
    ('music-accompany',    '반주',           22, 'classical'),
    ('music-theory',       '음악 이론',      23, 'classical'),
    ('music-pop-vocal',    '보컬',          101, 'popular'),
    ('music-pop-keys',     '피아노 · 키보드', 102, 'popular'),
    ('music-jazz-piano',   '재즈 피아노',   103, 'popular'),
    ('music-ac-guitar',    '어쿠스틱 기타', 104, 'popular'),
    ('music-el-guitar',    '일렉 기타',     105, 'popular'),
    ('music-bass',         '베이스',        106, 'popular'),
    ('music-drums',        '드럼',          107, 'popular'),
    ('music-jazz-sax',     '재즈 색소폰',   108, 'popular'),
    ('music-pop-compose',  '작곡',          109, 'popular'),
    ('music-arrange',      '편곡',          110, 'popular'),
    ('music-midi',         '미디 · 프로듀싱', 111, 'popular'),
    ('music-rap',          '랩',            112, 'popular'),
    ('music-songwriter',   '싱어송라이터',  113, 'popular'),
    ('music-musical-vocal', '뮤지컬 보컬',  114, 'popular'),
    ('music-gayageum',     '가야금',        201, 'gugak'),
    ('music-geomungo',     '거문고',        202, 'gugak'),
    ('music-haegeum',      '해금',          203, 'gugak'),
    ('music-ajaeng',       '아쟁',          204, 'gugak'),
    ('music-daegeum',      '대금',          205, 'gugak'),
    ('music-piri',         '피리',          206, 'gugak'),
    ('music-danso',        '단소',          207, 'gugak'),
    ('music-pansori',      '판소리',        208, 'gugak'),
    ('music-minyo',        '민요',          209, 'gugak'),
    ('music-jeongga',      '정가',          210, 'gugak'),
    ('music-janggu',       '장구',          211, 'gugak'),
    ('music-buk',          '북',            212, 'gugak')
  ) as c(slug, name, sort_order, genre)
  join categories p on p.slug = 'music'
on conflict (slug) do nothing;

create index categories_genre_idx on categories(genre) where genre is not null;
