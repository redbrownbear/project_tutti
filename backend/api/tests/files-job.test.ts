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

  it('제출 파일은 주문이 진행 중이면 지우지 않고, 주문이 끝난 날부터 보관 일수를 센다', async () => {
    const exp = async (id: string) =>
      (await w.db.query<{ status: string; left: number | null }>(
        `select status, round(extract(epoch from (expires_at - now())) / 86400)::int as left from media_files where id = $1`,
        [id],
      )).rows[0]!;
    const orderId = await w.orderReady('buyer1');
    const media = await w.upload('buyer1');
    const loose = await w.upload('buyer1', { fileName: 'loose.mp3' }); // 어느 주문에도 내지 않은 파일
    expect((await w.call('POST', `/orders/${orderId}/submissions`, 'buyer1', { mediaId: media })).status).toBe(201);
    // 올린 지 오래돼 '올린 날 + 보관 일수'가 지난 경우(수락 3일 + 작성 5일이 보관 7일보다 길다)
    await w.db.query(`update media_files set expires_at = now() - interval '1 hour' where id = any($1::uuid[])`, [[media, loose]]);

    expect(await run()).toMatchObject({ expired: 1, deleted: 1 }); // 주문에 안 낸 파일만 지워진다
    expect(await exp(media)).toEqual({ status: 'uploaded', left: null });
    expect((await exp(loose)).status).toBe('deleted');

    // 주문이 끝나면 그날부터 보관 일수(file_retention_days)
    const days = (await w.db.query<{ value: number }>(`select value from app_settings where key = 'file_retention_days'`)).rows[0]!.value;
    await w.db.query(`update orders set status = 'completed', completed_at = now() where id = $1`, [orderId]);
    expect(await run()).toMatchObject({ expired: 0, deleted: 0 });
    expect(await exp(media)).toEqual({ status: 'uploaded', left: Number(days) });
    // 다시 돌아도 기한은 그대로, 기한이 지나면 지운다
    await run();
    expect((await exp(media)).left).toBe(Number(days));
    await w.db.query(`update media_files set expires_at = now() - interval '1 minute' where id = $1`, [media]);
    expect(await run()).toMatchObject({ expired: 1, deleted: 1 });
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
