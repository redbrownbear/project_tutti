import type { MiddlewareHandler } from 'hono';

// SQL에서 timestamptz::text 로 꺼낸 값은 "2026-12-10 13:55:36.646+00" 모양이다.
// iOS Safari는 이 모양을 Date로 못 읽으므로(Invalid Date), JSON 응답에서는 ISO 8601("2026-12-10T13:55:36.646+00:00")로 바꿔 준다.
const PG_TS = /"(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d{1,6})?)([+-]\d\d)(?::?(\d\d))?"/g;

export function toIsoTimes(json: string): string {
  return json.replace(PG_TS, (_m, d: string, t: string, h: string, mi?: string) => `"${d}T${t}${h}:${mi ?? '00'}"`);
}

/** JSON 응답 속 PostgreSQL 시각 문자열을 ISO 8601로 바꾼다 */
export const isoTimes: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.res.headers.get('content-type')?.includes('application/json')) return;
  const body = await c.res.text();
  const fixed = toIsoTimes(body);
  const headers = new Headers(c.res.headers);
  // 길이를 알려야 아주 짧은 답은 압축하지 않는다(app.ts compress)
  headers.set('content-length', String(Buffer.byteLength(fixed)));
  c.res = new Response(fixed, { status: c.res.status, headers });
};
