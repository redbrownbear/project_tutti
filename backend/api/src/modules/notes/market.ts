// 악보마켓(앱 v14 A안 목록 · B안 상세 탭): 검색 · 정렬 · HOT 순위와 지난주 대비 변동 · 평점 · 같은 곡 다른 해석 · 선생님 정보.
// 순위는 지난 7일 결제 수, 변동은 그 전 7일 순위와 비교한다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';
import type { NoteKind } from './service.js';
import { notHiddenSql, publicNameSql } from '../experts/publicName.js';
import type { Career } from '../experts/profileFields.js';
import { resolveStudentView, shownText } from '../experts/studentView.js';
import type { StudentView } from '../experts/studentView.js';

export const MARKET_SORTS = ['popular', 'rating', 'reviews', 'recent', 'price', 'price_desc'] as const;
export type MarketSort = (typeof MARKET_SORTS)[number];

export type MarketNote = {
  id: string;
  title: string;
  composer: string | null;
  kind: NoteKind;
  priceKrw: number;
  pageCount: number;
  previewPages: number[];
  /** 맛보기 구절: 1~N마디 */
  previewBars: number;
  tagline: string | null;
  includes: string[];
  category: { id: string; name: string };
  expert: { id: string; displayName: string | null; careerLine: string | null; anonymous: boolean };
  purchaseCount: number;
  rating: number | null;
  reviewCount: number;
  /** 지난 7일 순위(구매가 없으면 null) · HOT 배지 · 지난주 대비 변동(양수 = 올라감, null = 지난주 순위 없음) */
  /** 이번 주 판매 순위(전체) · 지난주와의 차이 — 앱이 쓴다 */
  rank: number | null;
  rankChange: number | null;
  /** HOT(12.27): 탭(클래식 해석 · 편곡)마다 따로, 많이 팔린 순. hot이면 hotRank위 */
  hot: boolean;
  hotRank: number | null;
  isNew: boolean;
  createdAt: string;
};

type Row = {
  id: string;
  title: string;
  composer: string | null;
  kind: NoteKind;
  price_krw: string;
  page_count: number;
  preview_pages: number[];
  preview_bars: number;
  tagline: string | null;
  includes: string[];
  category_id: string;
  category_name: string;
  expert_id: string;
  expert_name: string | null;
  career: Career | null;
  student_view: StudentView | null;
  anonymous: boolean;
  purchases: number;
  rating: string | null;
  review_count: number;
  rank: number | null;
  prev_rank: number | null;
  hot_rank: number | null;
  kind_count: number;
  created_at: string;
  is_new: boolean;
};

const PAID = `o.status in ('paid', 'completed')`;
// 선생님 이름 옆 경력(웹 v17): 선생님이 「학생 화면 넘겨 보며 고르기」에서 고른 하나(「넣지 않기」면 없음).
// 안 골랐으면 재직 · 출강(교수 먼저) → 입상(국제 먼저) → 연주 활동 · 소속 → 학력 순으로 하나(experts/studentView.ts).
// 익명으로 파는 선생님은 보여 주지 않는다(누구인지 드러나므로)
// 판매 수 · 별점은 악보마다 따로 세지 않고 한 번에 묶어 센 뒤 붙인다(순위를 매기려면 판매 중인 악보가 모두 필요하다)
const BASE = `
  with sold as (
    select o.note_id, count(*)::int as purchases,
           count(*) filter (where o.created_at > now() - interval '7 days')::int as wk,
           count(*) filter (where o.created_at > now() - interval '14 days' and o.created_at <= now() - interval '7 days')::int as prev_wk
      from orders o where o.note_id is not null and ${PAID} group by o.note_id
  ), stars as (
    select o.note_id, round(avg(v.stars)::numeric, 1)::text as rating, count(*)::int as review_count
      from reviews v join orders o on o.id = v.order_id where o.note_id is not null and not v.is_hidden group by o.note_id
  ), sale as (
    select n.*, coalesce(k.purchases, 0) as purchases, coalesce(k.wk, 0) as wk, coalesce(k.prev_wk, 0) as prev_wk
      from comment_notes n join users u on u.id = n.expert_id left join sold k on k.note_id = n.id
     where n.status = 'on_sale' and u.status = 'active' and ${notHiddenSql('n.expert_id')}
  ), ranked as (
    select s.*,
           case when s.wk > 0 then rank() over (order by s.wk desc) end as wk_rank,
           case when s.prev_wk > 0 then rank() over (order by s.prev_wk desc) end as prev_rank_raw,
           case when s.purchases > 0 then row_number() over (partition by s.kind order by s.purchases desc, s.created_at) end as hot_rank,
           count(*) over (partition by s.kind) as kind_count
      from sale s
  )
  select r.id, r.title, r.composer, r.kind, r.price_krw::text, r.preview_pages, r.preview_bars, r.tagline, r.includes, r.created_at::text,
         (select count(*) from comment_note_pages p where p.note_id = r.id)::int as page_count,
         c.id as category_id, c.name as category_name, r.expert_id,
         ${publicNameSql('ep')} as expert_name,
         ep.career, ep.student_view, coalesce(ep.anon_status = 'approved', false) as anonymous,
         r.purchases, st.rating, coalesce(st.review_count, 0) as review_count,
         r.wk_rank::int as rank, r.prev_rank_raw::int as prev_rank, r.hot_rank::int as hot_rank, r.kind_count::int as kind_count,
         r.created_at > now() - make_interval(days => $1::int) as is_new
    from ranked r
    join users u on u.id = r.expert_id
    left join expert_profiles ep on ep.user_id = r.expert_id
    join categories c on c.id = r.category_id
    left join stars st on st.note_id = r.id`;
/** 같은 곡인지 볼 때: 띄어쓰기 · 대소문자를 무시한 제목과 작곡가 */
const pieceKey = (a: string) => `lower(regexp_replace(${a}.title || '|' || coalesce(${a}.composer, ''), '\\s+', '', 'g'))`;

async function policy(db: SqlExecutor) {
  const s = await getSettings(db, ['market_hot_count', 'market_new_days']);
  return {
    hot: typeof s.market_hot_count === 'number' ? s.market_hot_count : 0,
    newDays: typeof s.market_new_days === 'number' ? s.market_new_days : 0,
  };
}

/** HOT은 그 탭에서 많이 팔린 순으로 hotCount위까지. 악보가 적은 탭은 절반(올림)까지만 — 몇 개 안 되는 탭이 전부 HOT이 되지 않게 */
function toMarket(r: Row, hotCount: number): MarketNote {
  const hot = r.hot_rank !== null && r.hot_rank <= Math.min(hotCount, Math.ceil(r.kind_count / 2));
  return {
    id: r.id,
    title: r.title,
    composer: r.composer,
    kind: r.kind,
    priceKrw: Number(r.price_krw),
    pageCount: r.page_count,
    previewPages: r.preview_pages,
    previewBars: r.preview_bars,
    tagline: r.tagline,
    includes: r.includes ?? [],
    category: { id: r.category_id, name: r.category_name },
    expert: { id: r.expert_id, displayName: r.expert_name, careerLine: r.anonymous ? null : shownText(resolveStudentView(r.career, r.student_view).mk), anonymous: r.anonymous },
    purchaseCount: r.purchases,
    rating: r.rating === null ? null : Number(r.rating),
    reviewCount: r.review_count,
    rank: r.rank,
    hot,
    hotRank: hot ? r.hot_rank : null,
    rankChange: r.rank === null || r.prev_rank === null ? null : r.prev_rank - r.rank,
    isNew: r.is_new,
    createdAt: r.created_at,
  };
}

const ORDER: Record<MarketSort, string> = {
  popular: 'purchases desc, rank asc nulls last, created_at desc',
  rating: 'rating::numeric desc nulls last, review_count desc, created_at desc',
  reviews: 'review_count desc, created_at desc',
  recent: 'created_at desc',
  price: 'price_krw::numeric asc, created_at desc',
  price_desc: 'price_krw::numeric desc, created_at desc',
};

export async function listMarket(
  db: SqlExecutor,
  f: { q?: string | undefined; kind?: NoteKind | undefined; categoryId?: string | undefined; expertId?: string | undefined; sort?: MarketSort | undefined },
): Promise<MarketNote[]> {
  const p = await policy(db);
  const params: unknown[] = [p.newDays];
  const add = (v: unknown) => (params.push(v), `$${params.length}`);
  const where: string[] = ['true'];
  if (f.kind) where.push(`kind = ${add(f.kind)}`);
  if (f.categoryId) {
    const ph = add(f.categoryId);
    where.push(`(category_id = ${ph} or exists (select 1 from categories pc where pc.id = category_id and pc.parent_id = ${ph}))`);
  }
  if (f.expertId) where.push(`expert_id = ${add(f.expertId)}`);
  // 곡명 · 작곡가 · 선생님 이름(이름 가리기면 가린 이름), 띄어 쓴 말은 모두. 띄어쓰기는 무시한다(웹 v15: "월광소나타" = "월광 소나타")
  for (const t of (f.q ?? '').split(/\s+/).filter(Boolean).slice(0, 5)) {
    const ph = add(`%${t.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    where.push(`replace(concat_ws(' ', title, composer, expert_name), ' ', '') ilike ${ph}`);
  }
  const sql = `select * from (${BASE}) m where ${where.join(' and ')} order by ${ORDER[f.sort ?? 'popular']} limit 200`;
  return (await db.query<Row>(sql, params)).rows.map((r) => toMarket(r, p.hot));
}

/**
 * 목록 왼쪽의 악보 미리보기(12.27 시안): 판매 신청 때 서버가 만들어 둔 맛보기 이미지(위쪽만 선명 · 아래 모자이크 · 워터마크)의 저장 경로.
 * 원본 쪽은 절대 주지 않는다. 판매 중이 아니거나 맛보기 이미지가 없으면 null
 */
export async function marketThumbPath(db: SqlExecutor, id: string): Promise<string | null> {
  const r = await db.query<{ storage_path: string }>(
    `select m.storage_path from comment_notes n join users u on u.id = n.expert_id join media_files m on m.id = n.preview_file_id
      where n.id = $1 and n.status = 'on_sale' and u.status = 'active' and ${notHiddenSql('n.expert_id')} and m.status = 'uploaded'`,
    [id],
  );
  return r.rows[0]?.storage_path ?? null;
}

export type MarketReview = { id: string; stars: number; body: string | null; tags: string[]; createdAt: string; author: string | null };

/** 상세 탭에 더 붙는 것: 같은 곡 다른 해석 · 이 선생님 다른 악보 · 선생님 숫자 · 리뷰 */
export async function marketDetail(db: SqlExecutor, id: string) {
  const p = await policy(db);
  // 이 악보 · 같은 곡 다른 해석 · 이 선생님의 다른 악보만 가져온다(순위는 전체 기준으로 매긴 값)
  const { rows } = await db.query<Row & { same_piece: boolean }>(
    `select m.*, ${pieceKey('m')} = ${pieceKey('t')} as same_piece
       from (${BASE}) m join comment_notes t on t.id = $2 where m.id = t.id or m.expert_id = t.expert_id or ${pieceKey('m')} = ${pieceKey('t')}
      order by m.purchases desc, m.created_at desc, m.id`,
    [p.newDays, id],
  );
  const near = rows.map((r) => ({ samePiece: r.same_piece, note: toMarket(r, p.hot) }));
  const note = near.find((n) => n.note.id === id)?.note;
  if (!note) return null;
  const samePiece = near.filter((n) => n.samePiece && n.note.id !== id).map((n) => n.note);
  const byTeacher = near.filter((n) => n.note.expert.id === note.expert.id).map((n) => n.note);
  const reviews = (
    await db.query<{ id: string; stars: number; body: string | null; tags: string[]; created_at: string; initial: string | null }>(
      `select v.id, v.stars, v.body, v.tags, v.created_at::text, nullif(left(btrim(u.display_name), 1), '') as initial
         from reviews v join orders o on o.id = v.order_id left join users u on u.id = o.buyer_id
        where o.note_id = $1 and not v.is_hidden order by v.created_at desc limit 50`,
      [id],
    )
  ).rows.map((r): MarketReview => ({ id: r.id, stars: r.stars, body: r.body, tags: r.tags, createdAt: r.created_at, author: r.initial && `${r.initial}**` }));
  return {
    note,
    samePiece,
    teacher: {
      noteCount: byTeacher.length,
      totalPurchases: byTeacher.reduce((a, n) => a + n.purchaseCount, 0),
      otherNotes: byTeacher.filter((n) => n.id !== id).slice(0, 6),
    },
    reviews,
  };
}

/** 선생님이 마켓 문구(한 줄 소개 · 담긴 것)를 고친다. 판매 중에도 바로 바뀐다(심사 대상 아님) */
export async function setMarketCopy(db: SqlExecutor, expertId: string, id: string, input: { tagline?: string | null | undefined; includes?: string[] | undefined }) {
  const r = await db.query<{ id: string }>(
    `update comment_notes set tagline = case when $3 then $4 else tagline end, includes = coalesce($5, includes)
      where id = $1 and expert_id = $2 returning id`,
    [id, expertId, input.tagline !== undefined, input.tagline || null, input.includes ? [...new Set(input.includes)] : null],
  );
  if (!r.rows.length) throw new ApiError(404, 'not_found', '노트가 없어요.');
  return (await db.query<{ tagline: string | null; includes: string[] }>('select tagline, includes from comment_notes where id = $1', [id])).rows[0]!;
}
