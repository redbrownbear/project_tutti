// 마이 페이지 — 알림함 · 알림 설정.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';

// ── 알림함 ───────────────────────────────────────────────

export type Notification = { id: string; kind: string; event: string | null; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

export async function listNotifications(db: SqlExecutor, userId: string, limit: number, cursor?: Cursor) {
  const params: unknown[] = [userId, limit + 1];
  let where = 'user_id = $1';
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    where += ' and (created_at, id) < ($3::timestamptz, $4::uuid)';
  }
  const { rows } = await db.query<{ id: string; kind: string; event: string | null; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }>(
    `select id, kind, event, title, body, link, read_at::text, created_at::text from notifications where ${where}
      order by created_at desc, id desc limit $2`,
    params,
  );
  const items: Notification[] = rows.slice(0, limit).map((r) => ({
    id: r.id,
    kind: r.kind,
    event: r.event,
    title: r.title,
    body: r.body,
    link: r.link,
    readAt: r.read_at,
    createdAt: r.created_at,
  }));
  const unread = (await db.query<{ n: number }>('select count(*)::int as n from notifications where user_id = $1 and read_at is null', [userId])).rows[0]!.n;
  const last = items[items.length - 1];
  return { notifications: items, unread, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}

/** ids가 없으면 모두 읽음 */
export async function markNotificationsRead(db: SqlExecutor, userId: string, ids?: string[]) {
  const r = ids
    ? await db.query('update notifications set read_at = now() where user_id = $1 and id = any($2) and read_at is null returning id', [userId, ids])
    : await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null returning id', [userId]);
  return { updated: r.rows.length };
}

// ── 알림 설정 ────────────────────────────────────────────

export type NotificationSettings = {
  browser: boolean;
  alimtalk: boolean;
  marketing: boolean;
  marketingAgreedAt: string | null;
  night: boolean;
  nightAgreedAt: string | null;
};

export async function getNotificationSettings(db: SqlExecutor, userId: string): Promise<NotificationSettings> {
  const r = (
    await db.query<{ browser: boolean; alimtalk: boolean; marketing: boolean; marketing_agreed_at: string | null; night: boolean; night_agreed_at: string | null }>(
      `select browser, alimtalk, marketing, marketing_agreed_at::text, night, night_agreed_at::text from notification_settings where user_id = $1`,
      [userId],
    )
  ).rows[0];
  return r
    ? { browser: r.browser, alimtalk: r.alimtalk, marketing: r.marketing, marketingAgreedAt: r.marketing_agreed_at, night: r.night, nightAgreedAt: r.night_agreed_at }
    : { browser: true, alimtalk: true, marketing: false, marketingAgreedAt: null, night: false, nightAgreedAt: null };
}

/** 마케팅 · 야간 수신은 켤 때 동의 시각을 남기고, 끄면 지운다 */
export async function updateNotificationSettings(db: SqlExecutor, userId: string, p: { [K in 'browser' | 'alimtalk' | 'marketing' | 'night']?: boolean | undefined }) {
  const cur = await getNotificationSettings(db, userId);
  const next = { ...cur, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) };
  const agreed = (key: 'marketing' | 'night', at: string | null) => (next[key] ? (cur[key] ? at : 'now') : null);
  await db.query(
    `insert into notification_settings (user_id, browser, alimtalk, marketing, marketing_agreed_at, night, night_agreed_at)
     values ($1, $2, $3, $4, case when $5::text = 'now' then now() else $5::timestamptz end, $6, case when $7::text = 'now' then now() else $7::timestamptz end)
     on conflict (user_id) do update set browser = excluded.browser, alimtalk = excluded.alimtalk, marketing = excluded.marketing,
       marketing_agreed_at = excluded.marketing_agreed_at, night = excluded.night, night_agreed_at = excluded.night_agreed_at`,
    [userId, next.browser, next.alimtalk, next.marketing, agreed('marketing', cur.marketingAgreedAt), next.night, agreed('night', cur.nightAgreedAt)],
  );
  return getNotificationSettings(db, userId);
}
