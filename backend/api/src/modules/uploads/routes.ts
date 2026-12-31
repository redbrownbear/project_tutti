import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { idParam, readBody, UUID } from '../../lib/http.js';
import { faceBlurAuto } from '../../lib/faceBlur.js';
import { requireUser } from '../auth/middleware.js';
import { listPendingSubmissionMedia, mediaAccess, ownMediaStatus } from './access.js';
import { completeUpload, presignUpload, UPLOAD_PURPOSES, uploadTypes } from './service.js';

// 크기 상한은 정책(app_settings)이 정하고, 여기 값은 말이 안 되는 입력만 막는 안전선(10GB)
const presignBody = z
  .object({
    purpose: z.enum(UPLOAD_PURPOSES),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3).max(100),
    sizeBytes: z.number().int().min(1).max(10 * 1024 ** 3),
    durationMs: z.number().int().min(0).max(24 * 3600 * 1000).optional(),
    faceBlur: z.boolean().optional(),
    /** 악보 쪽수(화면이 센 값, 보여 주는 데만 쓴다) */
    pageCount: z.number().int().min(1).max(2000).optional(),
  })
  .strict();

const completeBody = z
  .object({
    mediaId: z.string().regex(UUID),
    durationMs: z.number().int().min(0).max(24 * 3600 * 1000).optional(),
    width: z.number().int().min(1).max(100_000).optional(),
    height: z.number().int().min(1).max(100_000).optional(),
  })
  .strict();

/** 파일 올리기 · 보기. 원본은 비공개 버킷, 주고받기는 짧은 Signed URL로만. */
export function registerUploadRoutes(app: App, deps: AppDeps) {
  // 올리기 화면이 미리 알아야 하는 것(로그인 없이): 얼굴 자동 모자이크를 쓰는지(켜져 있을 때만 「얼굴 모자이크」 체크를 보여 준다) · 받는 파일 형식(파일 고르기 창이 같은 것만 보여 준다)
  app.get('/policies/upload', async (c) => {
    const [auto, types] = await Promise.all([faceBlurAuto(deps.db), uploadTypes(deps.db)]);
    return c.json({ faceBlurAuto: auto, types });
  });
  app.use('/uploads/*', requireUser(deps));
  app.use('/media/*', requireUser(deps));

  app.post('/uploads/presign', async (c) => {
    const input = await readBody(c, presignBody);
    return c.json(await presignUpload(deps.db, deps.storage, c.get('user').id, input), 201);
  });

  app.post('/uploads/complete', async (c) => {
    const input = await readBody(c, completeBody);
    const media = await completeUpload(deps.db, deps.storage, c.get('user').id, input);
    // 얼굴 모자이크 · 영상 압축은 처리기(Cloud Run Job)를 바로 깨운다. 실패해도 예약 실행이 다시 가져간다
    if (media.status === 'processing' || media.fileType === 'video') await deps.mediaWorker?.kick().catch((err) => console.error('media worker kick failed', err));
    return c.json({ media });
  });

  // 얼굴 모자이크 처리 중인(또는 끝난) 아직 내지 않은 내 영상
  app.get('/uploads/pending', async (c) => c.json({ items: await listPendingSubmissionMedia(deps.db, c.get('user').id) }));

  app.get('/uploads/:id', async (c) => {
    const id = idParam(c, '파일이 없어요.');
    return c.json(await ownMediaStatus(deps.db, c.get('user').id, id));
  });

  app.get('/media/:id/access', async (c) => {
    const id = idParam(c, '파일이 없어요.');
    return c.json(await mediaAccess(deps.db, deps.storage, c.get('user').id, id, { download: c.req.query('download') === '1' }));
  });
}
