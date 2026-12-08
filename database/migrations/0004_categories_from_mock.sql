-- 분야를 시안(app_v9 · web_v2)에 맞춘다: 큰 분야 6개(음악 · 연기 · 무용 · 아나운서·방송 · 체육 · CEO·발표 중 음악만 오픈).
-- 0002 초안 분야는 지우지 않고 끈다(is_active=false) — 이미 참조한 데이터가 있어도 깨지지 않게.
-- is_open=false 분야는 목록에 '오픈 예정'으로만 보이고, 선생님 등록 · 신청은 받지 않는다(서버에서 검사).

alter table categories add column is_open boolean not null default true;

update categories set is_active = false
 where slug in ('fitness', 'speech', 'hobby', 'webtoon')
    or parent_id in (select id from categories where slug in ('fitness', 'speech', 'hobby', 'webtoon', 'acting'))
    or slug in ('music-vocal', 'music-instrument', 'music-composition');

-- 큰 분야: 기존 music · acting은 이름 · 순서만 맞추고 재사용
update categories set name = '음악', sort_order = 1, media_types = '{audio,video,image,document}', is_open = true where slug = 'music';
update categories set name = '연기', sort_order = 2, media_types = '{audio,video}', is_open = false where slug = 'acting';

insert into categories (slug, name, sort_order, media_types, is_open) values
  ('dance',     '무용',            3, '{video}',       false),
  ('broadcast', '아나운서 · 방송', 4, '{audio,video}', false),
  ('sports',    '체육',            5, '{video}',       false),
  ('ceo',       'CEO · 발표',      6, '{audio,video}', false);

-- 하위 분야. 음악은 연주(영상 · 녹음) + 악보(PDF · 사진)를 받는다.
insert into categories (parent_id, slug, name, sort_order, media_types, is_open)
select p.id, c.slug, c.name, c.sort_order, c.media_types::text[], p.is_open
  from (values
    ('music',     'music-piano',         '피아노',          1, '{audio,video,image,document}'),
    ('music',     'music-voice',         '성악',            2, '{audio,video,image,document}'),
    ('music',     'music-violin',        '바이올린',        3, '{audio,video,image,document}'),
    ('music',     'music-cello',         '첼로',            4, '{audio,video,image,document}'),
    ('acting',    'acting-free',         '자유연기',        1, '{video}'),
    ('acting',    'acting-camera',       '카메라 연기',     2, '{video}'),
    ('acting',    'acting-stage',        '연극 연기',       3, '{video}'),
    ('acting',    'acting-musical',      '뮤지컬 연기',     4, '{video}'),
    ('acting',    'acting-speech',       '발성 · 화술',     5, '{audio,video}'),
    ('acting',    'acting-movement',     '움직임',          6, '{video}'),
    ('dance',     'dance-ballet',        '발레',            1, '{video}'),
    ('dance',     'dance-contemporary',  '현대무용',        2, '{video}'),
    ('dance',     'dance-korean',        '한국무용',        3, '{video}'),
    ('dance',     'dance-kpop',          'K-POP 댄스',      4, '{video}'),
    ('dance',     'dance-street',        '스트릿 댄스',     5, '{video}'),
    ('dance',     'dance-jazz',          '재즈댄스',        6, '{video}'),
    ('broadcast', 'broadcast-announcer', '아나운서',        1, '{audio,video}'),
    ('broadcast', 'broadcast-showhost',  '쇼호스트',        2, '{video}'),
    ('broadcast', 'broadcast-weather',   '기상캐스터',      3, '{video}'),
    ('broadcast', 'broadcast-mc',        '리포터 · MC',     4, '{video}'),
    ('broadcast', 'broadcast-interview', '면접 스피치',     5, '{audio,video}'),
    ('broadcast', 'broadcast-voice',     '발음 · 보이스',   6, '{audio,video}'),
    ('sports',    'sports-admission',    '체대 입시 실기',  1, '{video}'),
    ('sports',    'sports-golf',         '골프',            2, '{video}'),
    ('sports',    'sports-tennis',       '테니스',          3, '{video}'),
    ('sports',    'sports-swim',         '수영',            4, '{video}'),
    ('sports',    'sports-bboy',         '비보이',          5, '{video}'),
    ('sports',    'sports-skateboard',   '스케이트보드',    6, '{video}'),
    ('sports',    'sports-longboard',    '롱보드',          7, '{video}'),
    ('sports',    'sports-taekwondo',    '태권도',          8, '{video}'),
    ('ceo',       'ceo-ir',              'IR 피칭',         1, '{video}'),
    ('ceo',       'ceo-presentation',    '프레젠테이션',    2, '{video}'),
    ('ceo',       'ceo-keynote',         '강연 · 키노트',   3, '{video}'),
    ('ceo',       'ceo-media',           '미디어 인터뷰',   4, '{video}'),
    ('ceo',       'ceo-internal',        '사내 스피치',     5, '{audio,video}'),
    ('ceo',       'ceo-negotiation',     '회의 · 협상',     6, '{audio,video}')
  ) as c(parent_slug, slug, name, sort_order, media_types)
  join categories p on p.slug = c.parent_slug;
