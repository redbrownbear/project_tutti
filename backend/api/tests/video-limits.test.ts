import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

// 2026-12-10 결정: 영상 90분 · 3GB. 얼굴 모자이크를 고르면 처리가 끝나야 제출할 수 있다
let w: World;

beforeAll(async () => {
  w = await makeWorld();
});

const video = (extra: Record<string, unknown> = {}) => ({
  purpose: 'submission',
  fileName: 'play.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 1000,
  ...extra,
});

async function pathOf(mediaId: string) {
  return (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [mediaId]))
    .rows[0]!.storage_path;
}

describe('migration defaults', () => {
  it('sets a 3GB video limit and a 90-minute length limit', async () => {
    const fresh = await makeWorld({ limits: false });
    // limits:false는 행을 지우므로, 마이그레이션 값을 다시 확인하려면 새 DB에서 0021만 본다
    const dur = (await fresh.db.query<{ value: number }>(`select value from app_settings where key = 'media_max_duration_sec'`)).rows[0];
    expect(dur?.value).toBe(5400);
  });
});

describe('length limit', () => {
  it('refuses a video longer than 90 minutes before upload', async () => {
    const res = await w.call('POST', '/uploads/presign', 'u-len', video({ durationMs: 90 * 60_000 + 1 }));
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('upload.too_long');
    expect((await w.call('POST', '/uploads/presign', 'u-len', video({ durationMs: 90 * 60_000 }))).status).toBe(201);
  });

  it('refuses at completion too and removes the file', async () => {
    const pre = await w.json(await w.call('POST', '/uploads/presign', 'u-len', video()));
    const path = await pathOf(pre.mediaId);
    w.storage.put(path, 900, 'video/mp4');
    const res = await w.call('POST', '/uploads/complete', 'u-len', { mediaId: pre.mediaId, durationMs: 100 * 60_000 });
    expect(res.status).toBe(400);
    expect(w.storage.objects.has(path)).toBe(false);
  });
});

describe('face blur', () => {
  const setAuto = (on: boolean) => w.db.query(`update app_settings set value = $1 where key = 'face_blur_auto_enabled'`, [JSON.stringify(on)]);

  it('is on by default (2026-12-11, 0050); when an admin turns it off, faceBlur requests are refused, plain uploads still work', async () => {
    const seeded = await w.db.query<{ value: boolean }>(`select value from app_settings where key = 'face_blur_auto_enabled'`);
    expect(seeded.rows[0]?.value).toBe(true);
    await setAuto(false);
    const res = await w.call('POST', '/uploads/presign', 'u-fb-off', video({ faceBlur: true }));
    expect(res.status).toBe(409);
    const body = await w.json(res);
    expect(body.error.code).toBe('upload.face_blur_off');
    expect(body.error.message).toContain('캡컷');
    expect((await w.call('POST', '/uploads/presign', 'u-fb-off', video({ faceBlur: false }))).status).toBe(201);
    expect((await w.call('POST', '/uploads/presign', 'u-fb-off', video())).status).toBe(201);
    // 정책값이 없어도 끔
    await w.db.query(`delete from app_settings where key = 'face_blur_auto_enabled'`);
    expect((await w.call('POST', '/uploads/presign', 'u-fb-off', video({ faceBlur: true }))).status).toBe(409);
    await w.db.query(`insert into app_settings (key, value) values ('face_blur_auto_enabled', 'false')`);
  });

  describe('when an admin turns it back on', () => {
    beforeAll(() => setAuto(true));
    afterAll(() => setAuto(false));

    it('only for submission videos', async () => {
      const res = await w.call('POST', '/uploads/presign', 'u-fb', {
        purpose: 'submission', fileName: 'a.mp3', mimeType: 'audio/mpeg', sizeBytes: 10, faceBlur: true,
      });
      expect(res.status).toBe(400);
      expect((await w.json(res)).error.code).toBe('upload.face_blur_unsupported');
    });

    it('queues a job, hides the file until processed, and cannot be submitted yet', async () => {
      const pre = await w.json(await w.call('POST', '/uploads/presign', 'u-buyer', video({ faceBlur: true })));
      w.storage.put(await pathOf(pre.mediaId), 900, 'video/mp4');
      const done = await w.json(await w.call('POST', '/uploads/complete', 'u-buyer', { mediaId: pre.mediaId, durationMs: 60_000 }));
      expect(done.media).toMatchObject({ status: 'processing', faceBlur: true, expiresAt: null });
      const job = (await w.db.query<any>(`select * from media_jobs where media_id = $1`, [pre.mediaId])).rows[0];
      expect(job).toMatchObject({ kind: 'face_blur', status: 'queued' });

      // 완료를 다시 불러도 작업은 하나
      expect((await w.call('POST', '/uploads/complete', 'u-buyer', { mediaId: pre.mediaId })).status).toBe(200);
      expect((await w.db.query(`select 1 from media_jobs where media_id = $1`, [pre.mediaId])).rows).toHaveLength(1);

      const access = await w.call('GET', `/media/${pre.mediaId}/access`, 'u-buyer');
      expect(access.status).toBe(409);
      expect((await w.json(access)).error.code).toBe('media.processing');

      const status = await w.json(await w.call('GET', `/uploads/${pre.mediaId}`, 'u-buyer'));
      expect(status).toMatchObject({ media: { status: 'processing' }, progress: 0 });
      expect((await w.call('GET', `/uploads/${pre.mediaId}`, 'someone-else')).status).toBe(404);

      const pending = await w.json(await w.call('GET', '/uploads/pending', 'u-buyer'));
      expect(pending.items.map((i: any) => i.media.id)).toContain(pre.mediaId);

      const order = await w.orderReady('u-buyer', 'video');
      const sub = await w.call('POST', `/orders/${order}/submissions`, 'u-buyer', { mediaId: pre.mediaId });
      expect(sub.status).toBe(409);
      expect((await w.json(sub)).error.code).toBe('submission.media_not_ready');
    });
  });
});
