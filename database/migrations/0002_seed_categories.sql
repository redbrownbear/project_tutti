-- 카테고리 초안(기획서 1장 초기 지원 분야). 슬러그 · 허용 미디어 유형은 초안 — 확정 전 바뀔 수 있다.
-- 상위 분야의 media_types는 하위 분야를 합친 것. 서비스는 하위 분야에 등록한다.

insert into categories (slug, name, sort_order, media_types) values
  ('music',   '음악',   1, '{audio,video,document}'),
  ('fitness', '운동',   2, '{video,image}'),
  ('speech',  '스피치', 3, '{audio,video}'),
  ('hobby',   '취미',   4, '{image,video}'),
  ('webtoon', '웹툰',   5, '{image,document}'),
  ('acting',  '연기',   6, '{audio,video}');

insert into categories (parent_id, slug, name, sort_order, media_types)
select p.id, c.slug, c.name, c.sort_order, c.media_types::text[]
  from (values
    ('music',   'music-vocal',          '보컬',       1, '{audio,video}'),
    ('music',   'music-instrument',     '악기 연주',  2, '{audio,video}'),
    ('music',   'music-composition',    '작곡',       3, '{audio,document}'),
    ('fitness', 'fitness-gym',          '헬스',       1, '{video,image}'),
    ('fitness', 'fitness-pilates',      '필라테스',   2, '{video}'),
    ('fitness', 'fitness-yoga',         '요가',       3, '{video}'),
    ('fitness', 'fitness-golf',         '골프',       4, '{video}'),
    ('fitness', 'fitness-sports',       '스포츠',     5, '{video}'),
    ('speech',  'speech-announcing',    '아나운싱',   1, '{audio,video}'),
    ('speech',  'speech-presentation',  '발표',       2, '{video,audio}'),
    ('speech',  'speech-vocalization',  '발성',       3, '{audio,video}'),
    ('speech',  'speech-speaking',      '말하기',     4, '{audio,video}'),
    ('hobby',   'hobby-drawing',        '그림',       1, '{image}'),
    ('hobby',   'hobby-craft',          '공예',       2, '{image,video}'),
    ('hobby',   'hobby-photo',          '사진',       3, '{image}'),
    ('hobby',   'hobby-cooking',        '요리',       4, '{image,video}'),
    ('webtoon', 'webtoon-storyboard',   '콘티',       1, '{image,document}'),
    ('webtoon', 'webtoon-artwork',      '작화',       2, '{image}'),
    ('webtoon', 'webtoon-direction',    '연출',       3, '{image,document}'),
    ('webtoon', 'webtoon-story',        '스토리',     4, '{document}'),
    ('acting',  'acting-acting',        '연기',       1, '{video}'),
    ('acting',  'acting-monologue',     '독백',       2, '{video,audio}'),
    ('acting',  'acting-audition',      '오디션',     3, '{video}'),
    ('acting',  'acting-voice',         '보이스',     4, '{audio}')
  ) as c(parent_slug, slug, name, sort_order, media_types)
  join categories p on p.slug = c.parent_slug;
