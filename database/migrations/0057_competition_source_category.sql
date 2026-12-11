-- 2026-12-11 QA M-9: 악기가 하나인 공식 페이지(예: 파가니니 = 바이올린)는 그 분야로. 자동 수집 일정이 '전체'로 올라가던 것.
update competition_sources s
   set category_id = c.id
  from categories c
 where s.category_id is null
   and cardinality(s.instruments) = 1
   and c.slug = 'music-' || s.instruments[1];

-- 이미 올린 일정도 같은 분야로(관리자가 직접 분야를 정한 것은 그대로)
update schedules sc
   set category_id = s.category_id
  from competition_sources s
 where sc.source_id = s.id and sc.category_id is null and s.category_id is not null;
