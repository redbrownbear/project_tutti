-- 악기 목록을 웹 v17과 같게(모든 화면이 같은 목록). 이름 바꾸기 · 더하기만 하고 지우지 않는다.
-- 목록에서 빠진 악기는 아무도 쓰지 않을 때만 끈다 — 이미 고른 선생님 · 학생 · 상품 · 악보가 있으면 그대로 켜 둔다.
update categories set name = '언어튜터'    where slug = 'broadcast'         and name = '아나운서';
update categories set name = '피아노'      where slug = 'music-pop-keys'    and name = '피아노 · 키보드';
update categories set name = '색소폰'      where slug = 'music-jazz-sax'    and name = '재즈 색소폰';
update categories set name = '작곡 · 편곡' where slug = 'music-pop-compose' and name = '작곡';
update categories set name = '미디'        where slug = 'music-midi'        and name = '미디 · 프로듀싱';
update categories set name = '대금 · 소금' where slug = 'music-daegeum'     and name = '대금';

insert into categories (parent_id, slug, name, sort_order, media_types, is_open, genre)
select p.id, c.slug, c.name, c.sort_order, '{audio,video,image,document}', p.is_open, c.genre
  from (values
    ('music-recorder',      '리코더',   24, 'classical'),
    ('music-harmonica',     '하모니카', 25, 'classical'),
    ('music-marimba',       '마림바',   26, 'classical'),
    ('music-pop-percussion', '퍼커션',  115, 'popular'),
    ('music-pop-trumpet',   '트럼펫',   116, 'popular'),
    ('music-pop-harmonica', '하모니카', 117, 'popular'),
    ('music-gugak-compose', '국악 작곡', 213, 'gugak')
  ) as c(slug, name, sort_order, genre)
  join categories p on p.slug = 'music'
on conflict (slug) do nothing;

update categories c set is_active = false
 where c.slug in ('music-accompany', 'music-theory', 'music-jazz-piano', 'music-arrange', 'music-songwriter', 'music-musical-vocal')
   and not exists (select 1 from expert_categories x where x.category_id = c.id)
   and not exists (select 1 from expert_services x where x.category_id = c.id)
   and not exists (select 1 from comment_notes x where x.category_id = c.id)
   and not exists (select 1 from student_profiles x where c.id = any(x.category_ids))
   and not exists (select 1 from expert_onboarding_drafts x where x.data::text like '%' || c.id::text || '%');
