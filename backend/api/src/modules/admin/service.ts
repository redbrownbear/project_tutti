import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import type { ExpertStatus } from '../experts/service.js';

export type ReviewItem = {
  id: string;
  email: string | null;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  reviewNote: string | null;
  categories: { id: string; slug: string; name: string }[];
  createdAt: string;
  updatedAt: string;
};

type ReviewRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  review_note: string | null;
  categories: ReviewItem['categories'];
  created_at: string;
  updated_at: string;
};

/** 관리자 작업 기록. 같은 트랜잭션 안에서 남겨, 작업이 되돌려지면 기록도 남지 않는다. */
export async function audit(
  tx: SqlExecutor,
  entry: { actorId: string; action: string; targetType: string; targetId: string; detail?: unknown },
) {
  await tx.query(
    'insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, $3, $4, $5)',
    [entry.actorId, entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.detail ?? {})],
  );
}

/** 상태별 전문가 프로필. 검토 대기는 먼저 요청한 순서(오래된 것부터). */
export async function listExpertsForReview(db: SqlExecutor, status: ExpertStatus, limit: number) {
  const { rows } = await db.query<ReviewRow>(
    `select p.user_id, u.email, u.display_name, p.headline, p.bio, p.status, p.review_note,
            p.created_at::text as created_at, p.updated_at::text as updated_at,
            coalesce((select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name) order by c.slug)
                        from expert_categories ec join categories c on c.id = ec.category_id
                       where ec.expert_id = p.user_id), '[]') as categories
       from expert_profiles p join users u on u.id = p.user_id
      where p.status = $1
      order by p.updated_at, p.user_id
      limit $2`,
    [status, limit],
  );
  return rows.map(
    (r): ReviewItem => ({
      id: r.user_id,
      email: r.email,
      displayName: r.display_name,
      headline: r.headline,
      bio: r.bio,
      status: r.status,
      reviewNote: r.review_note,
      categories: r.categories,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }),
  );
}

/**
 * 검토 대기 중인 프로필을 승인 또는 반려한다. 승인하면 expert 역할을 준다.
 * 상태 확인과 변경 · 역할 · 기록을 한 트랜잭션으로 묶어, 두 관리자가 동시에 눌러도 한 번만 처리된다.
 */
export async function reviewExpert(
  db: Db,
  adminId: string,
  expertId: string,
  decision: { approve: true; note?: string | undefined } | { approve: false; reason: string },
): Promise<{ status: ExpertStatus }> {
  return db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus }>('select status from expert_profiles where user_id = $1 for update', [
        expertId,
      ])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'pending') {
      throw new ApiError(409, 'expert.not_pending', '검토 대기 중인 프로필만 처리할 수 있어요.');
    }
    const next: ExpertStatus = decision.approve ? 'approved' : 'rejected';
    const note = decision.approve ? (decision.note ?? null) : decision.reason;
    await tx.query(
      `update expert_profiles set status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
        where user_id = $1`,
      [expertId, next, adminId, note],
    );
    if (decision.approve) {
      await tx.query(
        `insert into user_roles (user_id, role, granted_by) values ($1, 'expert', $2) on conflict do nothing`,
        [expertId, adminId],
      );
    }
    await audit(tx, {
      actorId: adminId,
      action: decision.approve ? 'expert.approve' : 'expert.reject',
      targetType: 'expert_profile',
      targetId: expertId,
      detail: { from: cur.status, to: next, note },
    });
    return { status: next };
  });
}
