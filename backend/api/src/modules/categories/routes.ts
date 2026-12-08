import type { App, AppDeps } from '../../lib/context.js';
import { fail, UUID } from '../../lib/http.js';
import { getCategory, listCategories } from './service.js';

/** 카테고리는 로그인 전에도 둘러볼 수 있다. */
export function registerCategoryRoutes(app: App, deps: AppDeps) {
  app.get('/categories', async (c) => c.json({ categories: await listCategories(deps.db) }));

  app.get('/categories/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    const category = await getCategory(deps.db, id);
    if (!category) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ category });
  });
}
