// 마이 페이지 — 찜.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getExpertCards } from '../experts/search.js';
import type { ExpertCard } from '../experts/search.js';
import { getPublicExpert } from '../experts/service.js';

// ── 찜 ───────────────────────────────────────────────────

export async function listFavorites(db: SqlExecutor, userId: string): Promise<(ExpertCard & { favoritedAt: string })[]> {
  const { rows } = await db.query<{ expert_id: string; created_at: string }>(
    'select expert_id, created_at::text from favorites where user_id = $1 order by created_at desc limit 200',
    [userId],
  );
  const experts = await getExpertCards(db, rows.map((r) => r.expert_id));
  // 승인이 풀린 선생님은 목록에서 빠진다
  return rows.flatMap((r) => {
    const e = experts.get(r.expert_id);
    return e ? [{ ...e, favoritedAt: r.created_at }] : [];
  });
}

export async function setFavorite(db: SqlExecutor, userId: string, expertId: string, on: boolean) {
  if (on) {
    if (!(await getPublicExpert(db, expertId))) throw new ApiError(404, 'not_found', '선생님이 없어요.');
    if (expertId === userId) throw new ApiError(400, 'validation', '나를 찜할 수는 없어요.');
    await db.query('insert into favorites (user_id, expert_id) values ($1, $2) on conflict do nothing', [userId, expertId]);
  } else {
    await db.query('delete from favorites where user_id = $1 and expert_id = $2', [userId, expertId]);
  }
  return { expertId, favorite: on };
}

export async function favoriteIds(db: SqlExecutor, userId: string): Promise<string[]> {
  return (await db.query<{ expert_id: string }>('select expert_id from favorites where user_id = $1', [userId])).rows.map((r) => r.expert_id);
}
