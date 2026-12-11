import { beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

// 2026-12-10 회의: 코멘트 받은 원본 영상은 선생님 · 수강생 각자 약 5번까지 내려받는다(정책값 media_download_limit).
// 화면 안 재생은 세지 않는다.
let w: World;
let mediaId: string;
const B = 'dl-buyer';
const E = 'w-expert';

beforeAll(async () => {
  w = await makeWorld();
  const order = await w.orderReady(B, 'video');
  mediaId = await w.upload(B, { fileName: 'play.mp4', mimeType: 'video/mp4' });
  const res = await w.call('POST', `/orders/${order}/submissions`, B, { mediaId });
  expect(res.status).toBe(201);
  // 선생님은 수락해야 원본을 볼 수 있다
  expect((await w.call('POST', `/orders/${order}/review/start`, E)).status).toBe(200);
});

const access = (uid: string, download = false) => w.call('GET', `/media/${mediaId}/access${download ? '?download=1' : ''}`, uid);
const setLimit = (v: unknown) =>
  w.db.query(
    `insert into app_settings (key, value) values ('media_download_limit', $1) on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(v)],
  );

describe('original download limit', () => {
  it('is seeded at 5', async () => {
    const r = await w.db.query<{ value: number }>(`select value from app_settings where key = 'media_download_limit'`);
    expect(r.rows[0]?.value).toBe(5);
  });

  it('counts downloads per person, returns what is left, and stops at the limit', async () => {
    const first = await w.json(await access(E));
    expect(first.downloads).toEqual({ limit: 5, remaining: 5 });
    for (let left = 4; left >= 0; left--) {
      const res = await access(E, true);
      expect(res.status).toBe(200);
      expect((await w.json(res)).downloads).toEqual({ limit: 5, remaining: left });
    }
    const over = await access(E, true);
    expect(over.status).toBe(409);
    expect((await w.json(over)).error.code).toBe('media.download_limit');
    // 재생(내려받기가 아닌 보기 주소)은 막지 않고 세지도 않는다
    const play = await access(E);
    expect(play.status).toBe(200);
    expect((await w.json(play)).downloads).toEqual({ limit: 5, remaining: 0 });
    // 수강생은 따로 센다
    expect((await w.json(await access(B, true))).downloads).toEqual({ limit: 5, remaining: 4 });
    const row = await w.db.query<{ count: number }>(
      `select count from media_downloads d join users u on u.id = d.user_id where d.media_id = $1 and u.firebase_uid = $2`,
      [mediaId, E],
    );
    expect(row.rows[0]?.count).toBe(5);
  });

  it('does not count a refused download, and strangers still get 404', async () => {
    expect((await access(E, true)).status).toBe(409);
    const r = await w.db.query<{ count: number }>(`select max(count)::int as count from media_downloads where media_id = $1`, [mediaId]);
    expect(r.rows[0]?.count).toBe(5);
    expect((await access('dl-stranger', true)).status).toBe(404);
  });

  it('follows the policy value: raising it gives more, removing it means no limit', async () => {
    await setLimit(7);
    expect((await w.json(await access(E))).downloads).toEqual({ limit: 7, remaining: 2 });
    expect((await w.json(await access(E, true))).downloads).toEqual({ limit: 7, remaining: 1 });
    await w.db.query(`delete from app_settings where key = 'media_download_limit'`);
    const free = await access(E, true);
    expect(free.status).toBe(200);
    expect((await w.json(free)).downloads).toEqual({ limit: null, remaining: null });
    await setLimit(5);
  });

  it('parallel clicks never go past the limit', async () => {
    const id = await w.upload(B, { fileName: 'b.mp4', mimeType: 'video/mp4' });
    const results = await Promise.all(Array.from({ length: 8 }, () => w.call('GET', `/media/${id}/access?download=1`, B)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    const r = await w.db.query<{ count: number }>(`select count from media_downloads where media_id = $1`, [id]);
    expect(r.rows[0]?.count).toBe(5);
  });
});
