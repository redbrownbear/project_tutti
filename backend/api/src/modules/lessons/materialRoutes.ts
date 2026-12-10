import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, idParam, readBody, UUID } from '../../lib/http.js';
import { addMaterial, deleteMaterial, listMaterials, pastFeedback } from './materials.js';

const materialBody = z
  .object({
    kind: z.enum(['score', 'video', 'memo', 'youtube']),
    title: z.string().trim().max(100).optional(),
    fileId: z.string().regex(UUID).optional(),
    youtubeUrl: z.string().trim().max(300).optional(),
    memo: z.string().trim().max(2000).optional(),
  })
  .strict();

/** 레슨 미리 볼 자료 · 지난 코멘트(수강생 · 선생님). `/orders/*` 로그인 미들웨어 뒤에 등록한다. */
export function registerLessonMaterialRoutes(app: App, deps: AppDeps) {
  app.get('/orders/:id/lesson/materials', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    return c.json({ materials: await listMaterials(deps.db, c.get('user').id, id) });
  });
  app.post('/orders/:id/lesson/materials', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    return c.json({ material: await addMaterial(deps.db, c.get('user').id, id, await readBody(c, materialBody)) }, 201);
  });
  app.delete('/orders/:id/lesson/materials/:materialId', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const mid = c.req.param('materialId');
    if (!UUID.test(mid)) return fail(c, 404, 'not_found', '자료가 없어요.');
    await deleteMaterial(deps.db, c.get('user').id, id, mid);
    return c.json({ ok: true });
  });
  app.get('/orders/:id/lesson/past-feedback', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    return c.json({ items: await pastFeedback(deps.db, c.get('user').id, id) });
  });
}
