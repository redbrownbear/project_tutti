// 선생님 기본 순서(웹 v17 · 어드민 v8): 찾기에서 정렬을 안 골랐을 때 보이는 순서를 악기(분야)마다 관리자가 정한다.
// 읽기 · 저장은 관리자만(/admin/*). 공개 목록은 search.ts가 sort=default · popular일 때 이 표를 쓴다.
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, UUID, readBody } from '../../lib/http.js';
import { audit } from '../admin/service.js';
import { PUBLIC_WHERE } from './service.js';

export type ExpertOrderItem = {
  id: string;
  displayName: string | null;
  careerLine: string | null;
  reviewCount: number;
  /** 최근 30일 신청(결제) 수 — 찾기의 「인기 많은 순」과 같은 값 */
  orders30d: number;
  /** 정한 순서(1부터). 아직 안 정했으면 null(정한 선생님들 뒤에 최신 등록 순) */
  position: number | null;
};
export type ExpertOrder = {
  category: { id: string; name: string; genre: string | null };
  /** 마지막으로 저장한 때. 한 번도 안 정했으면 null */
  updatedAt: string | null;
  /** 지금 찾기에 보이는 순서 그대로 */
  experts: ExpertOrderItem[];
};

async function requireCategory(db: SqlExecutor, id: string) {
  const c = (await db.query<{ id: string; name: string; genre: string | null }>('select id, name, genre from categories where id = $1 and is_active', [id])).rows[0];
  if (!c) throw new ApiError(404, 'not_found', '분야가 없어요.');
  return c;
}

export async function getExpertOrder(db: SqlExecutor, categoryId: string): Promise<ExpertOrder> {
  const category = await requireCategory(db, categoryId);
  const { rows } = await db.query<{
    id: string; name: string | null; line: string | null; reviews: number; orders: number; position: number | null; updated_at: string | null;
  }>(
    `select p.user_id as id, u.display_name as name, case when p.career_line_status = 'verified' then p.career_line end as line,
            (select count(*)::int from reviews r where r.expert_id = p.user_id and not r.is_hidden) as reviews,
            (select count(*)::int from orders o where o.expert_id = p.user_id and o.paid_at > now() - interval '30 days') as orders,
            eo.position, eo.updated_at::text
       from expert_profiles p
       join users u on u.id = p.user_id
       left join expert_orders eo on eo.expert_id = p.user_id and eo.category_id = $1
      where ${PUBLIC_WHERE}
        and exists (select 1 from expert_categories ec join categories c on c.id = ec.category_id
                     where ec.expert_id = p.user_id and (c.id = $1 or c.parent_id = $1))
      order by eo.position asc nulls last, p.created_at desc, p.user_id desc`,
    [categoryId],
  );
  const times = rows.map((r) => r.updated_at).filter((x): x is string => !!x).sort();
  return {
    category,
    updatedAt: times.at(-1) ?? null,
    experts: rows.map((r) => ({ id: r.id, displayName: r.name, careerLine: r.line, reviewCount: r.reviews, orders30d: r.orders, position: r.position })),
  };
}

/** 순서를 통째로 바꾼다. 빈 목록이면 정한 순서를 없앤다(최신 등록 순) */
export async function saveExpertOrder(db: Db, adminId: string, categoryId: string, expertIds: string[]): Promise<ExpertOrder> {
  if (new Set(expertIds).size !== expertIds.length) throw new BadRequest('같은 선생님이 두 번 들어 있어요.');
  await db.transaction(async (tx) => {
    // 같은 분야를 두 관리자가 같이 저장하면 차례로 처리한다
    await tx.query('select 1 from categories where id = $1 for update', [categoryId]);
    const before = await getExpertOrder(tx, categoryId);
    const known = new Set(before.experts.map((e) => e.id));
    if (expertIds.some((id) => !known.has(id))) throw new ApiError(400, 'validation', '이 분야에 보이지 않는 선생님이 들어 있어요. 새로 고친 뒤 다시 저장해 주세요.');
    await tx.query('delete from expert_orders where category_id = $1', [categoryId]);
    if (expertIds.length) {
      await tx.query(
        'insert into expert_orders (category_id, expert_id, position) select $1, x.id, x.n from unnest($2::uuid[]) with ordinality as x(id, n)',
        [categoryId, expertIds],
      );
    }
    await audit(tx, {
      actorId: adminId,
      action: 'expert_order.update',
      targetType: 'category',
      targetId: categoryId,
      detail: { category: before.category.name, before: before.experts.filter((e) => e.position !== null).map((e) => e.id), after: expertIds },
    });
  });
  return getExpertOrder(db, categoryId);
}

const orderBody = z.object({ expertIds: z.array(z.string().regex(UUID)).max(1000) }).strict();

/** GET · PUT /admin/expert-order?category=<분야 id> (권한은 /admin/* 공통 확인) */
export function registerAdminExpertOrderRoutes(app: App, deps: AppDeps) {
  const categoryOf = (v: string | undefined) => {
    if (!v || !UUID.test(v)) throw new BadRequest('category가 올바르지 않아요.');
    return v;
  };
  app.get('/admin/expert-order', async (c) => c.json(await getExpertOrder(deps.db, categoryOf(c.req.query('category')))));
  app.put('/admin/expert-order', async (c) => {
    const { expertIds } = await readBody(c, orderBody);
    return c.json(await saveExpertOrder(deps.db, c.get('user').id, categoryOf(c.req.query('category')), expertIds));
  });
}
