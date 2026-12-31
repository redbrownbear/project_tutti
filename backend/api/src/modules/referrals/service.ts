import { randomInt } from 'node:crypto';
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';
import { kstDayStart } from '../../lib/sql.js';

/**
 * 추천 보상(2026-12-10 회의 결정).
 *  - 선생님을 '직접' 추천한 사람에게 그 선생님 주문(실제 결제 금액)의 N%(정책값 referral_reward_pct)를 준다.
 *    추천의 추천(다단계)은 보상하지 않는다.
 *  - 보상은 플랫폼 수수료 안에서 나간다 — 선생님 정산액은 줄지 않고, 보상은 그 주문 수수료를 넘지 않는다.
 *  - 이벤트는 모두에게 같은 기간(정책값 referral_event_starts_at ~ referral_event_ends_at). 시작이 없으면 꺼짐,
 *    끝이 없으면 관리자가 끝을 넣을 때까지 계속(2026-12-11 사용자 결정).
 *    이벤트 기간 안에 결제된 주문만 보상한다.
 */

export type ReferralRewardStatus = 'pending' | 'payable' | 'paid' | 'cancelled';
export const REFERRAL_REWARD_STATUSES = ['pending', 'payable', 'paid', 'cancelled'] as const;

export type ReferralEvent = { active: boolean; startsAt: string | null; endsAt: string | null; rewardPct: number | null };

const POLICY = ['referral_reward_pct', 'referral_event_starts_at', 'referral_event_ends_at'] as const;

/** 초대코드: 헷갈리는 글자(0 · O · 1 · I · L)는 뺀다 */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const REFERRAL_CODE = /^[A-Z0-9]{4,16}$/;

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function newCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

/** 보상 금액 = floor(결제 금액 × 비율 / 100). 그 주문의 플랫폼 수수료를 넘지 않는다. */
export function computeReferralReward(grossKrw: number, feeKrw: number, pct: number): number {
  if (!(pct > 0) || grossKrw <= 0 || feeKrw <= 0) return 0;
  // 소수 비율(예: 2.5%)에서 부동소수 오차로 1원 덜 나오지 않게 정수 계산(만분율)
  const bp = Math.round(pct * 100);
  return Math.min(feeKrw, Math.floor((grossKrw * bp) / 10000));
}

function toTime(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** 지금 이벤트 정책. at(밀리초)이 기간 안이면 active. */
export async function referralEvent(db: SqlExecutor, at: number = Date.now()): Promise<ReferralEvent> {
  const s = await getSettings(db, POLICY);
  const start = toTime(s.referral_event_starts_at);
  const end = toTime(s.referral_event_ends_at);
  const pct = typeof s.referral_reward_pct === 'number' && s.referral_reward_pct > 0 ? s.referral_reward_pct : null;
  return {
    active: start !== null && pct !== null && start <= at && (end === null || at < end),
    startsAt: start === null ? null : new Date(start).toISOString(),
    endsAt: end === null ? null : new Date(end).toISOString(),
    rewardPct: pct,
  };
}

/** 내 초대코드. 없으면 만든다(겹치면 다시). */
export async function ensureReferralCode(db: SqlExecutor, userId: string): Promise<string> {
  const cur = (await db.query<{ referral_code: string | null }>('select referral_code from users where id = $1', [userId])).rows[0];
  if (cur?.referral_code) return cur.referral_code;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const r = await db.query<{ referral_code: string }>(
      `update users set referral_code = $2
        where id = $1 and referral_code is null
          and not exists (select 1 from users where referral_code = $2)
        returning referral_code`,
      [userId, code],
    );
    if (r.rows[0]) return r.rows[0].referral_code;
    // 그사이 다른 요청이 먼저 만들었으면 그 코드
    const again = (await db.query<{ referral_code: string | null }>('select referral_code from users where id = $1', [userId]))
      .rows[0];
    if (again?.referral_code) return again.referral_code;
  }
  throw new Error('referral code: could not allocate');
}

/** 코드 주인(탈퇴 · 정지 회원은 없는 코드로 본다). */
export async function findReferrer(db: SqlExecutor, rawCode: string): Promise<{ id: string; displayName: string | null } | null> {
  const code = normalizeCode(rawCode);
  if (!REFERRAL_CODE.test(code)) return null;
  const row = (
    await db.query<{ id: string; display_name: string | null }>(
      `select id, display_name from users where referral_code = $1 and status = 'active'`,
      [code],
    )
  ).rows[0];
  return row ? { id: row.id, displayName: row.display_name } : null;
}

/**
 * 선생님 프로필에 추천한 사람을 붙인다. 트랜잭션 안에서 부른다.
 *  - 자기 코드는 안 된다 · 한 번 정하면 바꾸지 않는다(같은 사람이면 그대로 통과)
 *  - 심사를 한 번도 받지 않은 작성 중 프로필에만 붙인다(신청 전까지만)
 */
export async function attachReferrer(tx: SqlExecutor, expertId: string, rawCode: string): Promise<void> {
  const referrer = await findReferrer(tx, rawCode);
  if (!referrer) throw new ApiError(400, 'referral.invalid_code', '초대코드를 찾을 수 없어요. 다시 확인해 주세요.');
  if (referrer.id === expertId) throw new ApiError(400, 'referral.self', '내 초대코드는 넣을 수 없어요.');
  const cur = (
    await tx.query<{ referred_by: string | null; status: string; reviewed_at: string | null }>(
      'select referred_by, status, reviewed_at::text from expert_profiles where user_id = $1 for update',
      [expertId],
    )
  ).rows[0];
  if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  if (cur.referred_by) {
    if (cur.referred_by === referrer.id) return;
    throw new ApiError(409, 'referral.already_set', '추천한 분은 이미 정해져 있어 바꿀 수 없어요.');
  }
  if (cur.status !== 'draft' || cur.reviewed_at !== null) {
    throw new ApiError(409, 'referral.too_late', '초대코드는 심사 신청 전에만 넣을 수 있어요.');
  }
  await tx.query('update expert_profiles set referred_by = $2, referred_at = now() where user_id = $1', [expertId, referrer.id]);
}

/**
 * 정산이 새로 만들어질 때 부른다(같은 트랜잭션). 추천받은 선생님의 주문이고 이벤트 기간 안에 결제됐으면 보상을 쌓는다.
 * 주문마다 한 건(이미 있으면 그대로).
 */
export async function accrueReferralReward(
  tx: SqlExecutor,
  input: { orderId: string; settlementId: string; grossKrw: number; feeKrw: number },
): Promise<boolean> {
  const o = (
    await tx.query<{ expert_id: string; referred_by: string | null; referrer_status: string | null; paid_ms: string | null }>(
      `select o.expert_id, p.referred_by, u.status as referrer_status, (extract(epoch from o.paid_at) * 1000)::bigint::text as paid_ms
         from orders o
         join expert_profiles p on p.user_id = o.expert_id
         left join users u on u.id = p.referred_by
        where o.id = $1`,
      [input.orderId],
    )
  ).rows[0];
  if (!o?.referred_by || o.referred_by === o.expert_id || o.referrer_status === 'deleted') return false;
  if (o.paid_ms === null) return false;
  const paidAt = Number(o.paid_ms);
  const ev = await referralEvent(tx, paidAt);
  if (!ev.active || ev.rewardPct === null) return false;
  const amount = computeReferralReward(input.grossKrw, input.feeKrw, ev.rewardPct);
  if (amount <= 0) return false;
  const r = await tx.query(
    `insert into referral_rewards (referrer_id, expert_id, order_id, settlement_id, gross_krw, fee_krw, reward_pct, amount_krw)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (order_id) do nothing returning id`,
    [o.referred_by, o.expert_id, input.orderId, input.settlementId, input.grossKrw, input.feeKrw, ev.rewardPct, amount],
  );
  return r.rows.length > 0;
}

/** 주문이 환불로 가면 아직 보내지 않은 보상은 취소한다. 이미 보낸 보상은 그대로 둔다. */
export async function cancelReferralRewardForRefund(tx: SqlExecutor, orderId: string): Promise<void> {
  await tx.query(
    `update referral_rewards set status = 'cancelled', cancelled_at = now() where order_id = $1 and status in ('pending', 'payable')`,
    [orderId],
  );
}

/** 예약 작업: 정산이 지급 대상이 된(또는 지급된) 주문의 보상을 지급 대상으로 옮긴다. */
export async function makeReferralRewardsPayable(db: SqlExecutor): Promise<number> {
  const r = await db.query(
    `update referral_rewards rr set status = 'payable'
       from settlements st
      where rr.status = 'pending' and st.order_id = rr.order_id and st.status in ('payable', 'processing', 'paid')
      returning rr.id`,
  );
  return r.rows.length;
}

type Totals = { pendingKrw: number; payableKrw: number; paidKrw: number; cancelledKrw: number };

/** 마이 페이지: 내 코드 · 추천한 선생님 수 · 보상 합계 · 이벤트 기간. */
export async function getMyReferral(db: SqlExecutor, userId: string) {
  const code = await ensureReferralCode(db, userId);
  const teachers = (
    await db.query<{ n: number; approved: number }>(
      `select count(*)::int as n, count(*) filter (where status = 'approved')::int as approved
         from expert_profiles where referred_by = $1`,
      [userId],
    )
  ).rows[0]!;
  const sums = (
    await db.query<{ status: ReferralRewardStatus; amount: string }>(
      `select status, coalesce(sum(amount_krw), 0)::text as amount from referral_rewards where referrer_id = $1 group by status`,
      [userId],
    )
  ).rows;
  const sum = (s: ReferralRewardStatus) => Number(sums.find((t) => t.status === s)?.amount ?? 0);
  const totals: Totals = { pendingKrw: sum('pending'), payableKrw: sum('payable'), paidKrw: sum('paid'), cancelledKrw: sum('cancelled') };
  return {
    code,
    referredTeachers: teachers.n,
    approvedTeachers: teachers.approved,
    totals,
    event: await referralEvent(db),
  };
}

export type AdminReferralReward = {
  id: string;
  referrer: { id: string; displayName: string | null; email: string | null };
  expert: { id: string; displayName: string | null };
  orderId: string;
  orderTitle: string | null;
  grossKrw: number;
  feeKrw: number;
  rewardPct: number;
  amountKrw: number;
  status: ReferralRewardStatus;
  createdAt: string;
  paidAt: string | null;
  paidNote: string | null;
  cancelledAt: string | null;
};

type AdminRow = {
  id: string;
  referrer_id: string;
  referrer_name: string | null;
  referrer_email: string | null;
  expert_id: string;
  expert_name: string | null;
  order_id: string;
  order_title: string | null;
  gross_krw: string | number;
  fee_krw: string | number;
  reward_pct: string | number;
  amount_krw: string | number;
  status: ReferralRewardStatus;
  created_at: string;
  paid_at: string | null;
  paid_note: string | null;
  cancelled_at: string | null;
};

const ADMIN_SELECT = `
  select rr.id, rr.referrer_id, ru.display_name as referrer_name, ru.email as referrer_email,
         rr.expert_id, eu.display_name as expert_name, rr.order_id, o.service_snapshot->>'title' as order_title,
         rr.gross_krw, rr.fee_krw, rr.reward_pct, rr.amount_krw, rr.status, rr.created_at::text, rr.paid_at::text,
         rr.paid_note, rr.cancelled_at::text
    from referral_rewards rr
    join users ru on ru.id = rr.referrer_id
    join users eu on eu.id = rr.expert_id
    join orders o on o.id = rr.order_id`;

function toAdmin(r: AdminRow): AdminReferralReward {
  return {
    id: r.id,
    referrer: { id: r.referrer_id, displayName: r.referrer_name, email: r.referrer_email },
    expert: { id: r.expert_id, displayName: r.expert_name },
    orderId: r.order_id,
    orderTitle: r.order_title,
    grossKrw: Number(r.gross_krw),
    feeKrw: Number(r.fee_krw),
    rewardPct: Number(r.reward_pct),
    amountKrw: Number(r.amount_krw),
    status: r.status,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    paidNote: r.paid_note,
    cancelledAt: r.cancelled_at,
  };
}

export async function listReferralRewardsForAdmin(db: SqlExecutor, status: ReferralRewardStatus | undefined) {
  const { rows } = await db.query<AdminRow>(
    `${ADMIN_SELECT} ${status ? 'where rr.status = $1' : ''} order by rr.created_at desc, rr.id desc limit 200`,
    status ? [status] : [],
  );
  return rows.map(toAdmin);
}

/** 그 달(한국 시간, YYYY-MM)이 끝날 때까지 쌓인 지급 대상. 앞 달에 못 보낸 보상도 함께 나간다. $1 = 그 달 1일 */
const PAYABLE_THROUGH = `rr.status = 'payable' and rr.created_at < ${kstDayStart(`$1::date + interval '1 month'`)}`;
const monthStart = (month: string) => `${month}-01`;

/** 추천한 분마다 모은 한 달 치 보상(2026-12-27 회의: 한 달 치를 모아 한 번에 지급). */
export async function listReferralPayouts(db: SqlExecutor, month: string) {
  const { rows } = await db.query<{ id: string; name: string | null; email: string | null; n: number; teachers: number; amount: string }>(
    `select rr.referrer_id as id, u.display_name as name, u.email, count(*)::int as n,
            count(distinct rr.expert_id)::int as teachers, sum(rr.amount_krw)::text as amount
       from referral_rewards rr join users u on u.id = rr.referrer_id
      where ${PAYABLE_THROUGH}
      group by rr.referrer_id, u.display_name, u.email
      order by sum(rr.amount_krw) desc, rr.referrer_id`,
    [monthStart(month)],
  );
  return rows.map((r) => ({
    referrer: { id: r.id, displayName: r.name, email: r.email },
    count: r.n,
    teachers: r.teachers,
    amountKrw: Number(r.amount),
  }));
}

/**
 * 관리자가 한 분에게 한 달 치를 직접 보낸 뒤 한 번에 지급 완료로 기록한다(감사 로그). 보상 받을 계좌 등록 방식은 아직 미정.
 * 화면에서 본 합계(amountKrw)와 지금 합계가 다르면(그사이 환불 · 추가) 아무것도 바꾸지 않는다.
 */
export async function markReferralPayoutPaid(
  db: Db,
  adminId: string,
  input: { referrerId: string; month: string; amountKrw: number; note?: string | undefined },
): Promise<{ count: number; amountKrw: number }> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string; amount: string }>(
      `select rr.id, rr.amount_krw::text as amount from referral_rewards rr
        where ${PAYABLE_THROUGH} and rr.referrer_id = $2 order by rr.id for update`,
      [monthStart(input.month), input.referrerId],
    );
    const amountKrw = rows.reduce((a, r) => a + Number(r.amount), 0);
    if (!rows.length) throw new ApiError(409, 'referral_reward.not_payable', '지급할 추천 보상이 없어요. 목록을 다시 확인해 주세요.');
    if (amountKrw !== input.amountKrw) {
      throw new ApiError(409, 'referral_reward.amount_changed', '그사이 보상 금액이 바뀌었어요. 목록을 다시 확인해 주세요.');
    }
    const ids = rows.map((r) => r.id);
    await tx.query(`update referral_rewards set status = 'paid', paid_at = now(), paid_by = $2, paid_note = $3 where id = any($1::uuid[])`, [
      ids,
      adminId,
      input.note || null,
    ]);
    await audit(tx, {
      actorId: adminId,
      action: 'referral_reward.mark_paid',
      targetType: 'user',
      targetId: input.referrerId,
      detail: { month: input.month, amountKrw, rewardIds: ids, note: input.note || null },
    });
    return { count: ids.length, amountKrw };
  });
}
