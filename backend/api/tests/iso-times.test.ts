import { describe, expect, it } from 'vitest';
import { toIsoTimes } from '../src/lib/isoTimes.js';
import { makeWorld } from './fixtures.js';

describe('JSON 응답 시각은 ISO 8601(iOS Safari가 읽을 수 있게)', () => {
  it('PostgreSQL 글자 시각을 바꾼다', () => {
    expect(toIsoTimes('{"a":"2026-12-10 13:55:36.646+00","b":"2026-12-22 01:00:00+09:30","c":"2026-12-10 13:55 메모"}')).toBe(
      '{"a":"2026-12-10T13:55:36.646+00:00","b":"2026-12-22T01:00:00+09:30","c":"2026-12-10 13:55 메모"}',
    );
  });
  it('API 응답의 createdAt 이 Date.parse 가능한 ISO 모양', async () => {
    const w = await makeWorld();
    const id = await w.orderReady('iso-buyer');
    const o = (await w.json(await w.call('GET', `/orders/${id}`, 'iso-buyer'))).order;
    expect(o.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?[+-]\d\d:\d\d$/);
  });
});
