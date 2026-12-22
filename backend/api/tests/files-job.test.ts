import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const JOBS = 'jobs-secret';

describe('파일 만료 · 삭제 작업', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ jobsToken: JOBS });
  });
  const run = async () => w.json(await w.call('POST', '/jobs/files', undefined, undefined, { 'x-jobs-token': JOBS }));
  const row = async (id: string) =>
    (
      await w.db.query<{ status: string; deleted_at: string | null; delete_attempts: number }>(
        `select status, deleted_at::text, delete_attempts from media_files where id = $1`,
        [id],
      )
    ).rows[0]!;

  it('기한이 지난 파일만 만료 → 원본 삭제 → 삭제 완료', async () => {
    const old = await w.upload('buyer1');
    const fresh = await w.upload('buyer1', { fileName: 'take2.mp3' });
    await w.db.query(`update media_files set expires_at = now() - interval '1 minute' where id = $1`, [old]);
    await w.db.query(`update media_files set expires_at = now() + interval '1 day' where id = $1`, [fresh]);
    const path = (await w.db.query<{ storage_path: string }>(`select storage_path from media_files where id = $1`, [old])).rows[0]!.storage_path;

    expect(await run()).toEqual({ expired: 1, deleted: 1, deleteFailed: 0, rrnPurged: 0 });
    expect(await row(old)).toMatchObject({ status: 'deleted' });
    expect((await row(old)).deleted_at).not.toBeNull();
    expect(w.storage.objects.has(path)).toBe(false);
    expect((await row(fresh)).status).toBe('uploaded');
    expect(await run()).toEqual({ expired: 0, deleted: 0, deleteFailed: 0, rrnPurged: 0 });
  });

  it('삭제가 실패하면 다시 하고, 5번 실패하면 멈춘다', async () => {
    const id = await w.upload('buyer1');
    await w.db.query(`update media_files set expires_at = now() - interval '1 minute' where id = $1`, [id]);
    const path = (await w.db.query<{ storage_path: string }>(`select storage_path from media_files where id = $1`, [id])).rows[0]!.storage_path;
    w.storage.failDeleteOf(path);
    for (let i = 0; i < 6; i++) await run();
    expect(await row(id)).toMatchObject({ status: 'delete_failed', delete_attempts: 5 });
    expect(w.storage.objects.has(path)).toBe(true);
  });
});
