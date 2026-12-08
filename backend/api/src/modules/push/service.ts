// 푸시 알림(FCM). 알림함(notifications)에 쌓인 알림을 예약 작업이 기기로 보낸다.
// 알림은 주문 상태 변경과 같은 트랜잭션에서 남으므로, 되돌려진 변경의 알림은 보내지 않는다(아웃박스 방식).
import type { Db } from '../../lib/db/types.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';

export type PushPlatform = 'web' | 'android' | 'ios';
export type PushMessage = { id: string; kind: string; title: string; body: string | null; link: string | null };
export type PushSender = {
  send(tokens: string[], m: PushMessage): Promise<{ successCount: number; failureCount: number; deadTokens: string[] }>;
};

/** 기기 토큰 등록. 같은 토큰이 다른 계정에 있었으면 지금 로그인한 사람에게 옮긴다. */
export async function registerPushToken(db: SqlExecutor, userId: string, token: string, platform: PushPlatform) {
  await db.query(
    `insert into push_tokens (token, user_id, platform) values ($1, $2, $3)
     on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now()`,
    [token, userId, platform],
  );
}

/** 로그아웃할 때. 내 토큰만 지운다. */
export async function removePushToken(db: SqlExecutor, userId: string, token: string) {
  await db.query(`delete from push_tokens where token = $1 and user_id = $2`, [token, userId]);
}

const BATCH = 200;
/** 이보다 오래 못 보낸 알림은 보내지 않는다(늦은 푸시는 혼란만 준다) */
const STALE_HOURS = 24;

/** 한국 시간 21시~다음 날 8시. 야간 알림을 켜지 않은 사람에게는 이 시간에 보내지 않고 아침에 보낸다. */
export function isNightKst(now: Date) {
  const h = (now.getUTCHours() + 9) % 24;
  return h >= 21 || h < 8;
}

export type PushJobResult = { sent: number; skipped: number; failed: number; deferred: number; deadTokensRemoved: number };

/**
 * 보내지 않은 알림을 보낸다. 여러 번 · 동시에 불려도 같은 알림을 두 번 집지 않는다(skip locked로 먼저 표시한 뒤 보냄).
 * 보내는 중에 서버가 죽으면 그 알림은 다시 보내지 않는다 — 두 번 가는 것보다 낫다.
 */
export async function dispatchPush(db: Db, sender: PushSender, now = new Date()): Promise<PushJobResult> {
  const result: PushJobResult = { sent: 0, skipped: 0, failed: 0, deferred: 0, deadTokensRemoved: 0 };

  // 너무 오래됐거나, 푸시를 끈 사람 · 탈퇴한 사람의 알림은 건너뛴다
  const skipped = await db.query(
    `update notifications n set push_state = 'skipped', pushed_at = now()
      where n.push_state is null
        and (n.created_at < now() - make_interval(hours => $1)
             or exists (select 1 from notification_settings s where s.user_id = n.user_id and not s.browser)
             or exists (select 1 from users u where u.id = n.user_id and u.status = 'deleted'))
     returning n.id`,
    [STALE_HOURS],
  );
  result.skipped += skipped.rows.length;

  const night = isNightKst(now);
  const claimed = (
    await db.query<{ id: string; user_id: string; kind: string; title: string; body: string | null; link: string | null }>(
      `with cand as (
         select n.id from notifications n
          where n.push_state is null
            and ($1::boolean = false
                 or exists (select 1 from notification_settings s where s.user_id = n.user_id and s.night))
          order by n.created_at
          limit ${BATCH}
          for update skip locked)
       update notifications n set push_state = 'sent', pushed_at = now()
         from cand where n.id = cand.id
       returning n.id, n.user_id, n.kind, n.title, n.body, n.link`,
      [night],
    )
  ).rows;
  if (night) {
    const left = (await db.query<{ c: number }>(`select count(*)::int as c from notifications where push_state is null`)).rows[0];
    result.deferred = left?.c ?? 0;
  }
  if (claimed.length === 0) return result;

  const userIds = [...new Set(claimed.map((n) => n.user_id))];
  const tokenRows = (
    await db.query<{ user_id: string; token: string }>(`select user_id, token from push_tokens where user_id = any($1::uuid[])`, [userIds])
  ).rows;
  const tokensOf = new Map<string, string[]>();
  for (const r of tokenRows) tokensOf.set(r.user_id, [...(tokensOf.get(r.user_id) ?? []), r.token]);

  const noToken: string[] = [];
  const failed: string[] = [];
  const dead = new Set<string>();
  for (const n of claimed) {
    const tokens = tokensOf.get(n.user_id) ?? [];
    if (tokens.length === 0) {
      noToken.push(n.id);
      continue;
    }
    try {
      let ok = 0;
      for (let i = 0; i < tokens.length; i += 500) {
        const r = await sender.send(tokens.slice(i, i + 500), { id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link });
        ok += r.successCount;
        r.deadTokens.forEach((t) => dead.add(t));
      }
      // 지운 토큰은 다음 알림부터 빼고 보낸다
      tokensOf.set(n.user_id, tokens.filter((t) => !dead.has(t)));
      if (ok > 0) result.sent++;
      else failed.push(n.id);
    } catch (err) {
      console.error('push send failed', n.id, err);
      failed.push(n.id);
    }
  }

  if (noToken.length) {
    await db.query(`update notifications set push_state = 'skipped' where id = any($1::uuid[])`, [noToken]);
    result.skipped += noToken.length;
  }
  if (failed.length) {
    await db.query(`update notifications set push_state = 'failed' where id = any($1::uuid[])`, [failed]);
    result.failed += failed.length;
  }
  if (dead.size) {
    const del = await db.query(`delete from push_tokens where token = any($1::text[]) returning token`, [[...dead]]);
    result.deadTokensRemoved = del.rows.length;
  }
  return result;
}
