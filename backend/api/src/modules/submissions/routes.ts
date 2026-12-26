import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { imslpFiles, imslpFileUrl, imslpPageUrl, searchImslp } from '../../lib/imslp.js';
import { requestInfoSchema } from './requestInfo.js';
import { createSubmission, getSubmissionFor, listSubmissionsFor, SUBMISSION_PURPOSES } from './service.js';

const createBody = z
  .object({
    mediaId: z.string().regex(UUID).optional(),
    // 파일 대신 유튜브 링크(영상 서비스만). mediaId와 둘 중 하나
    youtubeUrl: z.string().trim().max(300).optional(),
    // 유튜브는 길이를 함께 낸다(결제 전 길이 가격 계산용, 초)
    youtubeDurationSec: z.number().int().min(1).max(24 * 3600).optional(),
    scoreMediaId: z.string().regex(UUID).optional(),
    note: z.string().trim().max(1000).optional(),
    // 앱 v14 신청 5단계
    anonymous: z.boolean().optional(),
    faceConfirmed: z.boolean().optional(),
    composer: z.string().trim().max(60).optional(),
    pieceTitle: z.string().trim().min(1).max(100).optional(),
    movement: z.string().trim().max(60).optional(),
    purpose: z.enum(SUBMISSION_PURPOSES).optional(),
    wantScores: z.boolean().optional(),
    // 웹 v17: 목표별 정보 · 질문들(칸으로 저장), 자료를 다시 올릴 때 선생님께 남긴 말
    request: requestInfoSchema.optional(),
    resubmitNote: z.string().trim().max(1000).optional(),
    // 악보 파일 대신 IMSLP에서 고른 악보
    scoreImslp: z.object({ page: z.string().trim().min(3).max(255), fileId: z.number().int().min(1).max(99_999_999) }).strict().optional(),
  })
  .strict();

/** 제출물 — 주문의 구매자가 내고, 구매자와 그 전문가만 본다. `/orders/*` 로그인은 주문 라우트가 건다. */
export function registerSubmissionRoutes(app: App, deps: AppDeps) {
  app.use('/submissions/*', requireUser(deps));

  // 코멘트 신청의 악보 칸: IMSLP에서 곡 찾기 → 그 곡의 악보(판본) 목록
  app.use('/imslp/*', requireUser(deps));
  app.get('/imslp/works', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (!q || q.length > 100) throw new BadRequest('찾을 곡을 적어 주세요.');
    return c.json(await searchImslp(q));
  });
  app.get('/imslp/scores', async (c) => {
    const page = (c.req.query('page') ?? '').trim().slice(0, 255);
    const files = await imslpFiles(page);
    return c.json({ page, pageUrl: imslpPageUrl(page), files: files.map((f) => ({ ...f, url: imslpFileUrl(f.id) })) });
  });

  app.post('/orders/:id/submissions', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const input = await readBody(c, createBody);
    return c.json({ submission: await createSubmission(deps.db, c.get('user').id, id, input) }, 201);
  });

  app.get('/orders/:id/submissions', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const submissions = await listSubmissionsFor(deps.db, c.get('user').id, id);
    if (!submissions) return fail(c, 404, 'not_found', '주문이 없어요.');
    return c.json({ submissions });
  });

  app.get('/submissions/:id', async (c) => {
    const id = idParam(c, '제출물이 없어요.');
    const submission = await getSubmissionFor(deps.db, c.get('user').id, id);
    if (!submission) return fail(c, 404, 'not_found', '제출물이 없어요.');
    return c.json({ submission });
  });
}
