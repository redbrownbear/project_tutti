// 화면에 보일 크기로 줄인 이미지. 목록의 동그란 사진 하나에 원본(1MB 안팎)을 그대로 받지 않게 한다.
// 줄인 결과는 이 서버 메모리에만 잠깐 둔다 — 버킷에 따로 남기지 않으므로 원본을 지울 때 같이 지울 것이 없다.
import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import { shrinkImage } from './images.js';
import type { FileStorage } from './storage.js';

/** 받을 수 있는 가로 크기(px). 아무 크기나 만들게 두면 서버가 같은 사진을 끝없이 줄이게 된다 */
const WIDTHS = [320, 640];
const MAX_BYTES = 24 * 1024 * 1024;

const cache = new Map<string, Uint8Array<ArrayBuffer>>(); // 오래 안 쓴 것부터 버린다(Map은 넣은 순서를 지킨다)
let total = 0;
const making = new Map<string, Promise<Uint8Array<ArrayBuffer>>>(); // 같은 사진을 동시에 물으면 한 번만 만든다
let queue: Promise<unknown> = Promise.resolve(); // 큰 원본 여러 장을 한꺼번에 풀지 않게 차례로

function remember(key: string, data: Uint8Array<ArrayBuffer>) {
  cache.set(key, data);
  total += data.length;
  for (const [k, v] of cache) {
    if (total <= MAX_BYTES) break;
    cache.delete(k);
    total -= v.length;
  }
}

async function thumb(storage: FileStorage, path: string, width: number, key: string) {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  let p = making.get(key);
  if (!p) {
    p = (async () => {
      const original = await storage.read(path);
      const turn = queue.then(() => shrinkImage(original, width));
      queue = turn.catch(() => {});
      const data = new Uint8Array(await turn);
      remember(key, data);
      return data;
    })().finally(() => making.delete(key));
    making.set(key, p);
  }
  return p;
}

/**
 * ?w=320 · 640 이면 그 크기로 줄인 사진을 바로 준다. w가 없거나 줄이지 못하면 null — 부른 쪽이 원본 주소로 넘긴다.
 * 볼 수 있는 사진인지(승인 · 이름 가림 · 판매 중)는 부른 쪽이 요청마다 먼저 확인한다.
 */
export async function sendThumb(c: Context, storage: FileStorage, path: string): Promise<Response | null> {
  const width = Number(c.req.query('w'));
  if (!WIDTHS.includes(width)) return null;
  const key = `${width}:${path}`;
  const etag = `"${createHash('sha256').update(key).digest('hex').slice(0, 24)}"`;
  // 파일 경로는 올릴 때마다 새로 생겨서, 경로가 같으면 내용도 같다
  if (c.req.header('if-none-match')?.includes(etag)) return c.body(null, 304, { ETag: etag, 'Cache-Control': 'public, max-age=240' });
  try {
    const data = await thumb(storage, path, width, key);
    return c.body(data, 200, { 'Content-Type': 'image/webp', ETag: etag, 'Cache-Control': 'public, max-age=240' });
  } catch (err) {
    console.error('thumb failed', path, err instanceof Error ? err.message : err);
    return null;
  }
}
