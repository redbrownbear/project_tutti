import type { SqlExecutor } from './db/migrate.js';
import type { Db } from './db/types.js';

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
};

export type PublicExpert = Omit<OwnExpertProfile, 'status' | 'reviewNote'>;

export type ProfileInput = {
  displayName?: string | undefined;
  headline?: string | undefined;
  bio?: string | undefined;
  categoryIds?: string[] | undefined;
};

export class ExpertError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type ProfileRow = {
  user_id: string;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  review_note: string | null;
  categories: CategoryRef[] | null;
  created_key: string;
};

const PROFILE_SELECT = `
  select p.user_id, u.display_name, p.headline, p.bio, p.status, p.review_note, p.created_at::text as created_key,
         coalesce((
           select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name)
                           order by pc.sort_order, c.sort_order, c.name)
             from expert_categories ec
             join categories c on c.id = ec.category_id
             left join categories pc on pc.id = c.parent_id
            where ec.expert_id = p.user_id
         ), '[]') as categories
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
  };
}

function toPublic(r: ProfileRow): PublicExpert {
  const { status: _s, reviewNote: _n, ...rest } = toOwn(r);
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
      throw new ExpertError(400, 'validation', '없는 분야가 들어 있어요.');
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
}

/** 전문가 프로필을 처음 만든다. 작성 중(draft)으로 시작하고, 검토 요청은 따로 한다. */
export async function createProfile(db: Db, userId: string, input: ProfileInput): Promise<OwnExpertProfile> {
  await db.transaction(async (tx) => {
    const inserted = await tx.query<{ user_id: string }>(
      'insert into expert_profiles (user_id) values ($1) on conflict do nothing returning user_id',
      [userId],
    );
    if (!inserted.rows[0]) throw new ExpertError(409, 'expert.exists', '이미 전문가 프로필이 있어요.');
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
    if (!cur) throw new ExpertError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status === 'pending') throw new ExpertError(409, 'expert.under_review', '검토 중에는 고칠 수 없어요.');
    if (cur.status === 'suspended') throw new ExpertError(403, 'expert.suspended', '정지된 프로필이에요.');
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
    if (!cur) throw new ExpertError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'draft' && cur.status !== 'rejected') {
      throw new ExpertError(409, 'expert.not_submittable', '지금은 검토를 요청할 수 없어요.');
    }
    if (!cur.headline?.trim() || cur.n === 0) {
      throw new ExpertError(400, 'expert.incomplete', '한 줄 소개와 전문 분야를 먼저 적어 주세요.');
    }
    await tx.query(`update expert_profiles set status = 'pending' where user_id = $1`, [userId]);
  });
  return (await getOwnProfile(db, userId))!;
}

const PUBLIC_WHERE = `p.status = 'approved' and u.status = 'active'`;

export async function getPublicExpert(db: SqlExecutor, id: string): Promise<PublicExpert | null> {
  const row = (await db.query<ProfileRow>(`${PROFILE_SELECT} where p.user_id = $1 and ${PUBLIC_WHERE}`, [id]))
    .rows[0];
  return row ? toPublic(row) : null;
}

type Cursor = { createdAt: string; id: string };

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify([c.createdAt, c.id])).toString('base64url');
}

export function decodeCursor(s: string): Cursor | null {
  try {
    const v: unknown = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string') {
      return { createdAt: v[0], id: v[1] };
    }
  } catch {
    // 아래에서 null
  }
  return null;
}

/**
 * 승인된 전문가 목록. 분야를 주면 그 분야와 바로 아래 분야의 전문가만.
 * 순서는 프로필을 만든 순서(최신 먼저) — 점수 · 랭킹 기준은 쓰지 않는다.
 */
export async function listPublicExperts(
  db: SqlExecutor,
  opts: { categoryId?: string | undefined; limit: number; cursor?: Cursor | undefined },
): Promise<{ experts: PublicExpert[]; nextCursor: string | null }> {
  const params: unknown[] = [opts.limit + 1];
  const where = [PUBLIC_WHERE];
  if (opts.categoryId) {
    params.push(opts.categoryId);
    where.push(`exists (
      select 1 from expert_categories ec join categories c on c.id = ec.category_id
       where ec.expert_id = p.user_id and (c.id = $${params.length} or c.parent_id = $${params.length}))`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(p.created_at, p.user_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<ProfileRow>(
    `${PROFILE_SELECT} where ${where.join(' and ')} order by p.created_at desc, p.user_id desc limit $1`,
    params,
  );
  const page = rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > opts.limit && last
      ? encodeCursor({ createdAt: last.created_key, id: last.user_id })
      : null;
  return { experts: page.map(toPublic), nextCursor };
}
