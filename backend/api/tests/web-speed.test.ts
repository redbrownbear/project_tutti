// 화면을 빨리 열려고 둔 것들: 응답 압축 · 공개 값의 짧은 캐시 · 줄인 사진
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
beforeAll(async () => {
  w = await makeWorld();
});

const gz = { 'Accept-Encoding': 'gzip, deflate, br' };
const photo = (width?: string, headers: Record<string, string> = {}) =>
  w.app.request(`/experts/${w.expertId}/photo${width === undefined ? '' : `?w=${width}`}`, { headers });

async function setPhoto(data: Buffer) {
  const id = await w.upload('w-expert', { purpose: 'profile', fileName: 'me.jpg', mimeType: 'image/jpeg', data });
  expect((await w.call('PUT', '/experts/profile/photo', 'w-expert', { fileId: id })).status).toBe(200);
}

describe('응답 압축', () => {
  it('긴 JSON은 gzip으로 보내고, 풀면 그대로다', async () => {
    const plain = await (await w.app.request('/categories')).text();
    const res = await w.app.request('/categories', { headers: gz });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('vary')).toMatch(/accept-encoding/i);
    const packed = Buffer.from(await res.arrayBuffer());
    expect(packed.length).toBeLessThan(plain.length / 2);
    expect(gunzipSync(packed).toString()).toBe(plain);
  });

  it('짧은 답과 압축을 모르는 쪽에는 그대로 보낸다', async () => {
    expect((await w.app.request('/healthz', { headers: gz })).headers.get('content-encoding')).toBeNull();
    const res = await w.app.request('/categories');
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(Number(res.headers.get('content-length'))).toBe(Buffer.byteLength(await res.text()));
  });
});

describe('짧은 캐시', () => {
  it('누구에게나 같은 공개 값만 1분 기억하게 한다', async () => {
    for (const path of ['/categories', '/experts/regions', '/experts/category-counts', '/policies/refund', '/policies/upload', '/faqs']) {
      const res = await w.app.request(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control'), path).toBe('public, max-age=60');
    }
    // 선생님 목록 · 거래 상태 · 내 정보는 늘 새로 받는다
    for (const path of ['/experts', `/experts/${w.expertId}`, '/trade/status']) expect((await w.app.request(path)).headers.get('cache-control'), path).toBeNull();
    expect((await w.call('GET', '/auth/me', 'w-buyer')).headers.get('cache-control')).toBeNull();
    // 실패한 답은 기억하지 않는다
    expect((await w.app.request('/policies/none')).headers.get('cache-control')).toBeNull();
  });
});

describe('줄인 사진', () => {
  it('?w= 로 물으면 그 크기의 WebP를 바로 준다. 원본보다 키우지 않고 촬영 정보는 뺀다', async () => {
    const original = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#7a6a5a' } })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'secret-exif' } })
      .toBuffer();
    await setPhoto(original);
    const res = await photo('320');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('public, max-age=240');
    const bytes = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(bytes).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(['webp', 320, 240, undefined]);
    // 같은 사진을 다시 물으면 바뀌지 않았다고만 답한다
    const again = await photo('320', { 'If-None-Match': res.headers.get('etag')! });
    expect(again.status).toBe(304);
    expect((await photo('640', { 'If-None-Match': res.headers.get('etag')! })).status).toBe(200);
    // 작은 원본은 키우지 않는다
    await setPhoto(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#fff' } }).jpeg().toBuffer());
    const small = await photo('640');
    expect((await sharp(Buffer.from(await small.arrayBuffer())).metadata()).width).toBe(200);
    // 사진이 바뀌면 예전 표시로는 304를 받지 않는다
    expect((await photo('320', { 'If-None-Match': res.headers.get('etag')! })).status).toBe(200);
  });

  it('w가 없거나 정해 둔 크기가 아니거나 줄일 수 없는 파일이면 원본 주소로 넘긴다', async () => {
    for (const q of [undefined, '321', '100000', 'abc', '']) expect((await photo(q)).status, String(q)).toBe(302);
    await setPhoto(Buffer.from('not an image'));
    expect((await photo('320')).status).toBe(302);
  });

  it('줄인 사진이 남아 있어도 볼 수 없게 된 선생님 사진은 주지 않는다', async () => {
    await setPhoto(await sharp({ create: { width: 400, height: 400, channels: 3, background: '#123456' } }).jpeg().toBuffer());
    const ok = await photo('320');
    expect(ok.status).toBe(200);
    await w.db.query(`update expert_profiles set anon_status = 'approved' where user_id = $1`, [w.expertId]);
    expect((await photo('320')).status).toBe(404);
    expect((await photo('320', { 'If-None-Match': ok.headers.get('etag')! })).status).toBe(404);
    await w.db.query(`update expert_profiles set anon_status = 'none' where user_id = $1`, [w.expertId]);
  });
});
