// 정산 계좌 본인인증(12.27 시안 · PASS): ① 정산받을 분 확인 → ② 은행 · 계좌번호.
// 정책 payout_identity_required가 켜져 있으면 계좌를 등록 · 변경할 때마다 방금 한 본인인증이 있어야 하고,
// 예금주(사업자는 대표자)는 인증한 이름과 같아야 한다 — "정산금은 본인 명의 계좌로만 보내요".
// 업체마다 IdentityClient 하나(KG이니시스 통합인증 = inicis.ts). 키가 있으면 index.ts가 BankPayoutDeps.identity로 넣고, 없으면 DEV만 연습용(test).
import { randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

export type IdentityResult = { name: string; birthDate?: string | null; txId: string };
export type IdentityClient = {
  /** 업체 이름(기록용) */
  provider: string;
  /** 업체 창이 결과를 서버(/settlements/identity/return/:id)로 직접 보내는지. 아니면 화면이 /complete로 보낸다 */
  byReturn?: boolean;
  /** 인증 창을 열 때 화면에 줄 값(업체 창 주소 · 폼 값 등). requestId = 이번 인증의 거래 번호(20자) */
  start(userId: string, requestId: string): Promise<Record<string, unknown>>;
  /** 돌아온 값으로 업체에 결과를 확인한다. 인증이 안 됐으면 ApiError */
  complete(userId: string, payload: Record<string, unknown>, requestId: string): Promise<IdentityResult>;
};
export type Identity = { name: string; verifiedAt: string; expiresAt: string };

/** 인증하고 이 시간 안에 계좌를 등록해야 한다(분) */
export const IDENTITY_VALID_MINUTES = 30;
const PURPOSE = 'payout_account';
const VALID = `used_at is null and verified_at > now() - make_interval(mins => ${IDENTITY_VALID_MINUTES})`;

/** 띄어쓰기 · 대소문자를 빼고 비교한다(홍 길동 = 홍길동) */
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export async function identityRequired(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'payout_identity_required')) === true;
}

/**
 * 돈이 걸리지 않는 연습용 인증: 화면에서 적은 이름을 그대로 인증된 이름으로 돌려준다.
 * DEV 접속 제한이 켜진 환경에서만 쓴다(index.ts — IDENTITY_PROVIDER=test + DEV_ACCESS=1).
 */
export function createTestIdentityClient(): IdentityClient {
  return {
    provider: 'test',
    start: async () => ({ mode: 'test' }),
    complete: async (userId, payload) => {
      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!name || name.length > 50) throw new ApiError(400, 'identity.failed', '본인인증을 마치지 못했어요. 다시 시도해 주세요.');
      return { name, txId: `test_${userId.slice(0, 8)}_${Date.now()}` };
    },
  };
}

const unavailable = () => new ApiError(503, 'identity.unavailable', '본인인증을 아직 연결하지 않았어요. 열리면 다시 알려 드릴게요.');

/** 인증 창을 열어 둘 수 있는 시간(분) */
const REQUEST_MINUTES = 15;

export async function startIdentity(db: SqlExecutor, client: IdentityClient | undefined, userId: string): Promise<Record<string, unknown>> {
  if (!client) throw unavailable();
  const id = randomBytes(10).toString('hex');
  if (client.byReturn) await db.query('insert into identity_requests (id, user_id, provider) values ($1, $2, $3)', [id, userId, client.provider]);
  return { provider: client.provider, ...(await client.start(userId, id)) };
}

const save = (db: SqlExecutor, userId: string, provider: string, r: IdentityResult) =>
  db.query(
    `insert into identity_verifications (user_id, purpose, provider, verified_name, birth_date, provider_tx) values ($1, $2, $3, $4, $5::date, $6)`,
    [userId, PURPOSE, provider, r.name, r.birthDate ?? null, r.txId],
  );

/** 화면이 보낸 인증 결과를 업체에 확인하고 남긴다. 계좌 등록에 한 번 쓸 수 있다 */
export async function completeIdentity(db: SqlExecutor, client: IdentityClient | undefined, userId: string, payload: Record<string, unknown>): Promise<Identity> {
  if (!client) throw unavailable();
  if (client.byReturn) throw new ApiError(400, 'identity.use_window', '인증 창에서 본인인증을 마쳐 주세요.');
  await save(db, userId, client.provider, await client.complete(userId, payload, ''));
  return (await currentIdentity(db, userId))!;
}

/**
 * 업체 창이 직접 보낸 결과. 로그인 정보가 없으므로 거래 번호로 누구의 인증인지 찾고, 한 번만 받는다.
 * 돌려주는 값은 성공 여부뿐이다(창에 이름을 보여 주지 않는다).
 */
export async function finishIdentityReturn(db: SqlExecutor, client: IdentityClient | undefined, requestId: string, payload: Record<string, unknown>): Promise<boolean> {
  if (!client?.byReturn) throw unavailable();
  const req = (
    await db.query<{ user_id: string }>(
      `update identity_requests set finished_at = now()
        where id = $1 and provider = $2 and finished_at is null and created_at > now() - make_interval(mins => ${REQUEST_MINUTES}) returning user_id`,
      [requestId, client.provider],
    )
  ).rows[0];
  if (!req) return false;
  let result = 'ok';
  try {
    await save(db, req.user_id, client.provider, await client.complete(req.user_id, payload, requestId));
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    result = 'result' in err ? String(err.result) : err.code;
  }
  await db.query('update identity_requests set result = $2 where id = $1', [requestId, result.slice(0, 100)]);
  return result === 'ok';
}

/** 가장 최근에 연 인증 창의 상태(화면이 창을 닫을 때를 아는 데 쓴다): 기다리는 중 / 성공 / 실패 */
export async function lastIdentityRequest(db: SqlExecutor, userId: string): Promise<'waiting' | 'done' | 'failed' | null> {
  const r = (
    await db.query<{ finished_at: string | null; result: string | null }>('select finished_at, result from identity_requests where user_id = $1 order by created_at desc limit 1', [userId])
  ).rows[0];
  if (!r) return null;
  return r.result === null ? 'waiting' : r.result === 'ok' ? 'done' : 'failed';
}

/** 아직 쓰지 않은 방금 한 인증(없으면 null) */
export async function currentIdentity(db: SqlExecutor, userId: string): Promise<Identity | null> {
  const r = (
    await db.query<{ verified_name: string; verified_at: string; expires_at: string }>(
      `select verified_name, verified_at::text, (verified_at + make_interval(mins => ${IDENTITY_VALID_MINUTES}))::text as expires_at
         from identity_verifications where user_id = $1 and purpose = $2 and ${VALID} order by verified_at desc limit 1`,
      [userId, PURPOSE],
    )
  ).rows[0];
  return r ? { name: r.verified_name, verifiedAt: r.verified_at, expiresAt: r.expires_at } : null;
}

/**
 * 계좌를 저장하는 트랜잭션 안에서 부른다: 방금 한 인증이 있어야 하고, 그 이름이 who(개인은 예금주, 사업자는 대표자)와 같아야 한다.
 * 맞으면 그 인증을 쓴 것으로 표시한다(계좌를 바꿀 때마다 다시 인증). 이름이 다르면 인증은 그대로 두어 고쳐서 다시 낼 수 있다.
 */
export async function consumeIdentity(tx: SqlExecutor, userId: string, who: string, business: boolean): Promise<void> {
  const r = (
    await tx.query<{ id: string; verified_name: string }>(
      `select id, verified_name from identity_verifications where user_id = $1 and purpose = $2 and ${VALID} order by verified_at desc limit 1 for update`,
      [userId, PURPOSE],
    )
  ).rows[0];
  if (!r) throw new ApiError(400, 'payout.identity_required', '정산받을 분 본인인증을 먼저 해 주세요.');
  if (norm(r.verified_name) !== norm(who)) {
    throw new ApiError(
      400,
      'payout.identity_mismatch',
      business ? '본인인증한 이름과 대표자 이름이 달라요. 대표자 본인이 인증해 주세요.' : '본인인증한 이름과 예금주가 달라요. 정산금은 본인 명의 계좌로만 보내요.',
    );
  }
  await tx.query('update identity_verifications set used_at = now() where id = $1', [r.id]);
}
