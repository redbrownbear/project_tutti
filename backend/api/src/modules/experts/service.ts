import { ApiError } from '../../lib/errors.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import { hobbyPricePolicy } from './profileFields.js';
import type { Curriculum, HobbyCard, LessonGoal, OfflineRegion, TeachAge } from './profileFields.js';

export type ExpertStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended';

type CategoryRef = { id: string; slug: string; name: string };

export type OwnExpertProfile = {
  id: string;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  reviewNote: string | null;
  categories: CategoryRef[];
  /** 관리자가 확인한 경력 서류가 하나 이상 있음('경력 확인됨') */
  verified: boolean;
  lessonGoals: LessonGoal[];
  teachAges: TeachAge[];
  offlineRegion: OfflineRegion | null;
  curriculum: Curriculum | null;
  hobbyCard: HobbyCard | null;
  /** 선생님이 고른 취미 코멘트 가격(없으면 정책으로 계산) */
  hobbyPriceKrw: number | null;
};

/** 공개 프로필: 심사 정보 · 고른 취미 가격(계산된 가격만 따로 보여 준다)은 뺀다 */
export type PublicExpert = Omit<OwnExpertProfile, 'status' | 'reviewNote' | 'hobbyPriceKrw'>;

export type ProfileInput = {
  displayName?: string | undefined;
  headline?: string | undefined;
  bio?: string | undefined;
  categoryIds?: string[] | undefined;
  lessonGoals?: LessonGoal[] | undefined;
  curriculum?: Curriculum | null | undefined;
  teachAges?: TeachAge[] | undefined;
  hobbyCard?: HobbyCard | null | undefined;
  hobbyPriceKrw?: number | null | undefined;
  offlineRegion?: { sido: string; sigungu?: string | undefined } | null | undefined;
};


type ProfileRow = {
  user_id: string;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  review_note: string | null;
  categories: CategoryRef[] | null;
  created_key: string;
  verified: boolean;
  lesson_goals: LessonGoal[];
  teach_ages: TeachAge[];
  offline_sido: string | null;
  offline_sigungu: string | null;
  curriculum: Curriculum | null;
  hobby_card: HobbyCard | null;
  hobby_price_krw: number | null;
};

const PROFILE_SELECT = `
  select p.user_id, u.display_name, p.headline, p.bio, p.status, p.review_note, p.created_at::text as created_key,
         p.lesson_goals, p.teach_ages, p.offline_sido, p.offline_sigungu, p.curriculum, p.hobby_card, p.hobby_price_krw,
         coalesce((
           select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name)
                           order by pc.sort_order, c.sort_order, c.name)
             from expert_categories ec
             join categories c on c.id = ec.category_id
             left join categories pc on pc.id = c.parent_id
            where ec.expert_id = p.user_id
         ), '[]') as categories,
         exists (select 1 from expert_documents d where d.expert_id = p.user_id and d.status = 'verified') as verified
    from expert_profiles p
    join users u on u.id = p.user_id`;

function toOwn(r: ProfileRow): OwnExpertProfile {
  return {
    id: r.user_id,
    displayName: r.display_name,
    headline: r.headline,
    bio: r.bio,
    status: r.status,
    reviewNote: r.review_note,
    categories: r.categories ?? [],
    verified: r.verified,
    lessonGoals: r.lesson_goals ?? [],
    teachAges: r.teach_ages ?? [],
    offlineRegion: r.offline_sido ? { sido: r.offline_sido, sigungu: r.offline_sigungu } : null,
    curriculum: r.curriculum,
    hobbyCard: r.hobby_card,
    hobbyPriceKrw: r.hobby_price_krw,
  };
}

function toPublic(r: ProfileRow): PublicExpert {
  const { status: _s, reviewNote: _n, hobbyPriceKrw: _h, ...rest } = toOwn(r);
  return rest;
}

export async function getOwnProfile(db: SqlExecutor, userId: string): Promise<OwnExpertProfile | null> {
  const row = (await db.query<ProfileRow>(`${PROFILE_SELECT} where p.user_id = $1`, [userId])).rows[0];
  return row ? toOwn(row) : null;
}

/** 켜져 있는 카테고리만 받는다. 하나라도 없거나 꺼져 있으면 거부. */
async function replaceCategories(tx: SqlExecutor, userId: string, categoryIds: string[]) {
  const unique = [...new Set(categoryIds)];
  if (unique.length > 0) {
    const found = await tx.query<{ n: number }>(
      'select count(*)::int as n from categories where id = any($1::uuid[]) and is_active',
      [unique],
    );
    if (found.rows[0]?.n !== unique.length) {
      throw new ApiError(400, 'validation', '없는 분야가 들어 있어요.');
    }
  }
  await tx.query('delete from expert_categories where expert_id = $1', [userId]);
  if (unique.length > 0) {
    await tx.query(
      'insert into expert_categories (expert_id, category_id) select $1, unnest($2::uuid[])',
      [userId, unique],
    );
  }
}

async function applyInput(tx: SqlExecutor, userId: string, input: ProfileInput) {
  if (input.displayName !== undefined) {
    await tx.query('update users set display_name = $2 where id = $1', [userId, input.displayName]);
  }
  if (input.headline !== undefined || input.bio !== undefined) {
    await tx.query(
      `update expert_profiles
          set headline = case when $2 then $3 else headline end,
              bio      = case when $4 then $5 else bio end
        where user_id = $1`,
      [userId, input.headline !== undefined, input.headline ?? null, input.bio !== undefined, input.bio ?? null],
    );
  }
  if (input.categoryIds !== undefined) await replaceCategories(tx, userId, input.categoryIds);
  if (input.hobbyPriceKrw) {
    // 선생님은 정책의 선택지 안에서만 고른다(정책이 없으면 고를 수 없음)
    const policy = await hobbyPricePolicy(tx);
    if (!policy?.optionsKrw.includes(input.hobbyPriceKrw)) {
      throw new ApiError(400, 'validation', '취미 코멘트 가격은 정해진 선택지 중에서 골라 주세요.');
    }
  }
  const cols: [string, unknown][] = [];
  const json = (v: unknown) => (v === null ? null : JSON.stringify(v));
  if (input.lessonGoals !== undefined) cols.push(['lesson_goals', [...new Set(input.lessonGoals)]]);
  if (input.teachAges !== undefined) cols.push(['teach_ages', [...new Set(input.teachAges)]]);
  if (input.curriculum !== undefined) cols.push(['curriculum', json(input.curriculum)]);
  if (input.hobbyCard !== undefined) cols.push(['hobby_card', json(input.hobbyCard)]);
  if (input.hobbyPriceKrw !== undefined) cols.push(['hobby_price_krw', input.hobbyPriceKrw]);
  if (input.offlineRegion !== undefined) {
    cols.push(['offline_sido', input.offlineRegion?.sido ?? null]);
    cols.push(['offline_sigungu', input.offlineRegion?.sigungu ?? null]);
  }
  if (cols.length) {
    await tx.query(
      `update expert_profiles set ${cols.map(([c], i) => `${c} = $${i + 2}`).join(', ')} where user_id = $1`,
      [userId, ...cols.map(([, v]) => v)],
    );
  }
}

/** 전문가 프로필을 처음 만든다. 작성 중(draft)으로 시작하고, 검토 요청은 따로 한다. */
export async function createProfile(db: Db, userId: string, input: ProfileInput): Promise<OwnExpertProfile> {
  await db.transaction(async (tx) => {
    const inserted = await tx.query<{ user_id: string }>(
      'insert into expert_profiles (user_id) values ($1) on conflict do nothing returning user_id',
      [userId],
    );
    if (!inserted.rows[0]) throw new ApiError(409, 'expert.exists', '이미 전문가 프로필이 있어요.');
    await applyInput(tx, userId, input);
  });
  return (await getOwnProfile(db, userId))!;
}

/**
 * 프로필을 고친다. 검토 중에는 관리자가 보는 내용이 바뀌지 않게 막고, 정지된 프로필도 막는다.
 * 승인된 뒤 고쳐도 승인 상태는 그대로 둔다(재검토 여부는 정책 미정).
 */
export async function updateProfile(db: Db, userId: string, input: ProfileInput): Promise<OwnExpertProfile> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus }>('select status from expert_profiles where user_id = $1 for update', [
        userId,
      ])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status === 'pending') throw new ApiError(409, 'expert.under_review', '검토 중에는 고칠 수 없어요.');
    if (cur.status === 'suspended') throw new ApiError(403, 'expert.suspended', '정지된 프로필이에요.');
    await applyInput(tx, userId, input);
  });
  return (await getOwnProfile(db, userId))!;
}

/** 작성 중이거나 반려된 프로필을 관리자 검토로 보낸다. 소개 한 줄과 분야 하나 이상이 있어야 한다. */
export async function submitProfile(db: Db, userId: string): Promise<OwnExpertProfile> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus; headline: string | null; n: number }>(
        `select p.status, p.headline,
                (select count(*)::int from expert_categories ec where ec.expert_id = p.user_id) as n
           from expert_profiles p where p.user_id = $1 for update`,
        [userId],
      )
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'draft' && cur.status !== 'rejected') {
      throw new ApiError(409, 'expert.not_submittable', '지금은 검토를 요청할 수 없어요.');
    }
    if (!cur.headline?.trim() || cur.n === 0) {
      throw new ApiError(400, 'expert.incomplete', '한 줄 소개와 전문 분야를 먼저 적어 주세요.');
    }
    await tx.query(`update expert_profiles set status = 'pending' where user_id = $1`, [userId]);
  });
  return (await getOwnProfile(db, userId))!;
}

const PUBLIC_WHERE = `p.status = 'approved' and u.status = 'active'`;

export const EXPERT_SORTS = ['recent', 'rating', 'reviews', 'comments', 'price'] as const;
export type ExpertFilters = {
  q?: string | undefined;
  schoolId?: string | undefined;
  relation?: 'alumni' | 'teaching' | undefined;
  gender?: 'female' | 'male' | undefined;
  ageBand?: number | undefined;
  professorOnly?: boolean | undefined;
  verifiedOnly?: boolean | undefined;
  sort?: (typeof EXPERT_SORTS)[number] | undefined;
  /** 음악 장르(클래식 · 실용 · 국악): 그 장르 악기를 하나라도 가르치는 선생님 */
  genre?: 'classical' | 'popular' | 'gugak' | undefined;
};
/** 사용자가 고른 정렬(평점 · 리뷰 수 · 받은 코멘트 수 · 낮은 가격). 기본은 최신 등록 순 */
const SORTS: Record<Exclude<(typeof EXPERT_SORTS)[number], 'recent'>, string> = {
  rating: `(select avg(r.stars) from reviews r where r.expert_id = p.user_id and not r.is_hidden) desc nulls last`,
  reviews: `(select count(*) from reviews r where r.expert_id = p.user_id and not r.is_hidden) desc`,
  comments: `(select count(*) from orders o where o.expert_id = p.user_id and o.status in ('feedback_completed', 'completed')) desc`,
  price: `(select min(s.price_krw) from expert_services s where s.expert_id = p.user_id and s.status = 'active' and s.kind = 'crit') asc nulls last`,
};

export async function getPublicExpert(db: SqlExecutor, id: string): Promise<PublicExpert | null> {
  const row = (await db.query<ProfileRow>(`${PROFILE_SELECT} where p.user_id = $1 and ${PUBLIC_WHERE}`, [id]))
    .rows[0];
  return row ? toPublic(row) : null;
}

/**
 * 승인된 전문가 목록. 분야를 주면 그 분야와 바로 아래 분야의 전문가만.
 * 순서는 프로필을 만든 순서(최신 먼저) — 점수 · 랭킹 기준은 쓰지 않는다.
 */
export async function listPublicExperts(
  db: SqlExecutor,
  opts: { categoryId?: string | undefined; limit: number; cursor?: Cursor | undefined } & ExpertFilters,
): Promise<{ experts: PublicExpert[]; nextCursor: string | null }> {
  const params: unknown[] = [opts.limit + 1];
  const where = [PUBLIC_WHERE];
  const add = (v: unknown) => (params.push(v), `$${params.length}`);
  if (opts.q) where.push(`u.display_name ilike ${add(`%${opts.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)}`);
  if (opts.schoolId) {
    where.push(`exists (select 1 from expert_schools es where es.expert_id = p.user_id and es.school_id = ${add(opts.schoolId)}${
      opts.relation ? ` and es.relation = ${add(opts.relation)}` : ''
    })`);
  }
  if (opts.gender) where.push(`p.gender = ${add(opts.gender)}`);
  if (opts.ageBand) {
    // 나이대(20 = 20대): 올해 기준 출생연도 범위
    const y = new Date().getFullYear();
    where.push(`p.birth_year between ${add(y - opts.ageBand - 9)} and ${add(y - opts.ageBand)}`);
  }
  if (opts.professorOnly) where.push(`p.professor_type is not null`);
  if (opts.verifiedOnly) where.push(`exists (select 1 from expert_documents d where d.expert_id = p.user_id and d.status = 'verified')`);
  if (opts.genre) {
    where.push(`exists (select 1 from expert_categories ec join categories c on c.id = ec.category_id
                         where ec.expert_id = p.user_id and c.genre = ${add(opts.genre)})`);
  }
  if (opts.categoryId) {
    params.push(opts.categoryId);
    where.push(`exists (
      select 1 from expert_categories ec join categories c on c.id = ec.category_id
       where ec.expert_id = p.user_id and (c.id = $${params.length} or c.parent_id = $${params.length}))`);
  }
  const sorted = opts.sort && opts.sort !== 'recent';
  if (opts.cursor && !sorted) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(p.created_at, p.user_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const order = sorted ? `${SORTS[opts.sort as keyof typeof SORTS]}, p.created_at desc, p.user_id desc` : 'p.created_at desc, p.user_id desc';
  const { rows } = await db.query<ProfileRow>(`${PROFILE_SELECT} where ${where.join(' and ')} order by ${order} limit $1`, params);
  // 정렬을 바꾼 목록은 한 쪽만(더 보기 없음)
  if (sorted) return { experts: rows.slice(0, opts.limit).map(toPublic), nextCursor: null };
  const page = rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > opts.limit && last
      ? encodeCursor({ createdAt: last.created_key, id: last.user_id })
      : null;
  return { experts: page.map(toPublic), nextCursor };
}
