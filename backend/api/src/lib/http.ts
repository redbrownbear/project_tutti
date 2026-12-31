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

// 화면에 보일 칸 이름(영문 필드 이름이 그대로 보이지 않게). 없는 칸은 '입력값'
const FIELD_LABELS: Record<string, string> = {
  weeklyLimit: '주당 받는 신청 수',
  priceKrw: '가격',
  title: '제목',
  displayName: '이름',
  headline: '직함',
  bio: '소개',
  body: '내용',
  reason: '사유',
  message: '남길 말',
  startsAt: '레슨 시간',
  durationMin: '레슨 길이',
  rating: '평점',
  year: '태어난 해',
  birthYear: '태어난 해',
  email: '이메일',
  phone: '전화번호',
  url: '주소',
  youtubeUrl: '유튜브 주소',
  categoryIds: '분야',
  note: '메모',
  referralCode: '초대코드',
};

/** zod 오류 → 사용자에게 보일 한국어 한 줄. 스키마에 한국어 안내가 있으면 그대로 쓴다 */
function issueText(issue: z.core.$ZodIssue | undefined): string {
  if (!issue) return '입력값을 확인해 주세요.';
  if (/[가-힣]/.test(issue.message)) return issue.message;
  const key = [...issue.path].reverse().find((p): p is string => typeof p === 'string');
  const label = key ? FIELD_LABELS[key] : undefined;
  if (!label) return '입력값을 확인해 주세요.';
  const c = label.charCodeAt(label.length - 1);
  const josa = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 0 ? '를' : '을';
  return `${label}${josa} 확인해 주세요.`;
}

/** 널 문자(\\u0000)를 지운다. PostgreSQL이 글자로 저장하지 못해 500이 난다 */
export function stripNul(v: unknown): unknown {
  if (typeof v === 'string') return v.includes('\0') ? v.replaceAll('\0', '') : v;
  if (Array.isArray(v)) return v.map(stripNul);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripNul(x)]));
  return v;
}

/** JSON 본문을 읽고 스키마로 확인한다. 틀리면 400. */
export async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequest('JSON 본문이 필요해요.');
  }
  const parsed = schema.safeParse(stripNul(raw));
  if (!parsed.success) {
    throw new BadRequest(issueText(parsed.error.issues[0]));
  }
  return parsed.data;
}
