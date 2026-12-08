import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import { ApiError } from './errors.js';
import { decodeCursor } from './pagination.js';
import type { Cursor } from './pagination.js';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:?\d{2})?|Z)?$/;

/** 입력이 틀렸을 때 던진다. app.onError가 400으로 바꾼다. */
export class BadRequest extends Error {}

export function fail(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

/** 경로의 id. UUID 모양이 아니면 없는 것과 똑같이 404를 던진다. */
export function idParam(c: Context, notFoundMessage: string, name = 'id'): string {
  const v = c.req.param(name);
  if (!v || !UUID.test(v)) throw new ApiError(404, 'not_found', notFoundMessage);
  return v;
}

export function parseLimit(raw: string | undefined): number {
  const limit = raw === undefined ? 20 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequest('limit은 1~50이에요.');
  return limit;
}

export function parseCursor(raw: string | undefined): Cursor | undefined {
  if (raw === undefined) return undefined;
  const cursor = decodeCursor(raw);
  if (!cursor || !UUID.test(cursor.id) || !PG_TIMESTAMP.test(cursor.createdAt)) {
    throw new BadRequest('cursor가 올바르지 않아요.');
  }
  return cursor;
}

/** JSON 본문을 읽고 스키마로 확인한다. 틀리면 400. */
export async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequest('JSON 본문이 필요해요.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequest(`입력값을 확인해 주세요${issue ? `: ${issue.path.join('.') || '본문'}` : ''}.`);
  }
  return parsed.data;
}
