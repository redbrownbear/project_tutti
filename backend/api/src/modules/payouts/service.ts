/**
 * 선생님 정산 지급 — 토스페이먼츠 지급대행.
 * 플랫폼은 돈을 직접 보내지 않는다. 선생님 계좌를 토스 셀러로 등록하고, 지급 대상 정산을 선생님별로 모아 토스에 지급을 요청한다.
 * 지급 결과(완료 · 실패)는 웹훅이나 관리자 '상태 확인'으로 토스에 다시 물어서 반영한다.
 */
import { randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { TossError } from '../payments/toss.js';
import type { BusinessType, SellerInput, SellerStatus, TossPayout, TossPayoutClient, TossPayoutStatus, TossSeller } from './toss.js';
import { verifyWebhookSignature, jweDecrypt } from './toss.js';

export type PayoutDeps = { client: TossPayoutClient; securityKey: string };

/** 통장에 찍히는 적요(최대 7자) */
const TRANSACTION_DESCRIPTION = '레슨링크정산';
/** 지급을 요청할 수 있는 셀러 상태 */
const PAYABLE_SELLER: SellerStatus[] = ['PARTIALLY_APPROVED', 'APPROVED'];

// --- 정산 계좌(셀러) ------------------------------------------------------------------------------

export type PayoutAccount = {
  id: string;
  businessType: BusinessType;
  bankCode: string;
  accountMasked: string;
  holderName: string;
  companyName: string | null;
  status: SellerStatus | null;
  /** 지급 받을 수 있는 상태인지(본인인증까지 끝남) */
  canReceive: boolean;
  updatedAt: string;
};

type AccountRow = {
  id: string;
  business_type: BusinessType;
  bank_code: string;
  account_masked: string;
  holder_name: string;
  company_name: string | null;
  toss_seller_id: string | null;
  toss_status: SellerStatus | null;
  updated_at: string;
};

const ACCOUNT_COLS =
  'id, business_type, bank_code, account_masked, holder_name, company_name, toss_seller_id, toss_status, updated_at::text';

function toAccount(r: AccountRow): PayoutAccount {
  return {
    id: r.id,
    businessType: r.business_type,
    bankCode: r.bank_code,
    accountMasked: r.account_masked,
    holderName: r.holder_name,
    companyName: r.company_name,
    status: r.toss_status,
    canReceive: r.toss_status !== null && PAYABLE_SELLER.includes(r.toss_status),
    updatedAt: r.updated_at,
  };
}

export type PayoutAccountInput = {
  businessType: BusinessType;
  bankCode: string;
  accountNumber: string;
  holderName: string;
  email: string;
  phone: string;
  company?: { name: string; representativeName: string; businessRegistrationNumber: string } | undefined;
};

function mask(accountNumber: string): string {
  return `****${accountNumber.slice(-4)}`;
}

function newRefSellerId(): string {
  // 영문 · 숫자 12자(토스 7~20자)
  return `ll${randomBytes(8).toString('hex').slice(0, 10)}`;
}

async function activeAccount(db: SqlExecutor, expertId: string): Promise<AccountRow | undefined> {
  return (
    await db.query<AccountRow>(`select ${ACCOUNT_COLS} from payout_accounts where expert_id = $1 and is_active`, [expertId])
  ).rows[0];
}

async function requireApprovedExpert(db: SqlExecutor, userId: string): Promise<void> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (st?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 정산 계좌를 등록할 수 있어요.');
}

/** 내 정산 계좌. 본인인증 · 심사 중이면 토스에 상태를 다시 물어 본다. */
export async function getMyPayoutAccount(
  db: Db,
  deps: PayoutDeps | undefined,
  expertId: string,
): Promise<PayoutAccount | null> {
  let row = await activeAccount(db, expertId);
  if (!row) return null;
  if (deps && row.toss_seller_id && row.toss_status !== 'APPROVED') {
    try {
      await applySeller(db, await deps.client.getSeller(row.toss_seller_id));
      row = (await activeAccount(db, expertId)) ?? row;
    } catch (err) {
      console.error('seller refresh failed', expertId, err);
    }
  }
  return toAccount(row);
}

/**
 * 정산 계좌를 등록하거나 바꾼다. 처음이면 토스에 셀러를 만들고, 이미 있으면 같은 셀러의 정보를 고친다.
 * 개인 · 개인사업자는 토스가 휴대폰으로 본인인증 문자를 보낸다(인증 전에는 지급 불가).
 * 계좌번호 원문은 저장하지 않는다.
 */
export async function savePayoutAccount(
  db: Db,
  deps: PayoutDeps,
  expertId: string,
  input: PayoutAccountInput,
): Promise<PayoutAccount> {
  await requireApprovedExpert(db, expertId);
  const isCompany = input.businessType !== 'INDIVIDUAL';
  if (isCompany && !input.company) throw new ApiError(400, 'payout.company_required', '사업자 정보를 입력해 주세요.');
  const processing = (
    await db.query<{ n: string }>(`select count(*)::text as n from payouts where expert_id = $1 and status in ('creating', 'approval_pending', 'requested', 'in_progress')`, [expertId])
  ).rows[0]!;
  if (Number(processing.n) > 0) throw new ApiError(409, 'payout.in_progress', '지급이 진행 중이라 지금은 계좌를 바꿀 수 없어요.');

  const cur = await activeAccount(db, expertId);
  const sellerBody: SellerInput = {
    businessType: input.businessType,
    account: { bankCode: input.bankCode, accountNumber: input.accountNumber, holderName: input.holderName },
    ...(isCompany
      ? { company: { ...input.company!, email: input.email, phone: input.phone }, individual: null }
      : { individual: { name: input.holderName, email: input.email, phone: input.phone }, company: null }),
  };

  let seller: TossSeller;
  let refSellerId: string;
  try {
    if (cur?.toss_seller_id) {
      seller = await deps.client.updateSeller(cur.toss_seller_id, sellerBody);
      refSellerId = seller.refSellerId;
    } else {
      refSellerId = newRefSellerId();
      seller = await deps.client.registerSeller({ refSellerId, ...sellerBody, metadata: { expertId } });
    }
  } catch (err) {
    if (err instanceof TossError && err.httpStatus < 500) {
      throw new ApiError(400, 'payout.seller_rejected', `계좌 등록이 거절됐어요: ${err.message}`);
    }
    throw new ApiError(502, 'payout.unavailable', '지급대행 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }

  await db.transaction(async (tx) => {
    await tx.query('update payout_accounts set is_active = false where expert_id = $1 and is_active', [expertId]);
    await tx.query(
      `insert into payout_accounts
         (expert_id, bank_code, account_masked, holder_name, business_type, company_name, business_number,
          ref_seller_id, toss_seller_id, toss_status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        expertId,
        input.bankCode,
        mask(input.accountNumber),
        input.holderName,
        input.businessType,
        input.company?.name ?? null,
        input.company?.businessRegistrationNumber ?? null,
        cur?.toss_seller_id ? null : refSellerId,
        seller.id,
        seller.status,
      ],
    );
  });
  return toAccount((await activeAccount(db, expertId))!);
}

/** 토스 셀러 상태를 반영한다(웹훅 · 조회) */
export async function applySeller(db: SqlExecutor, seller: TossSeller): Promise<void> {
  await db.query(`update payout_accounts set toss_status = $2 where toss_seller_id = $1 and is_active`, [seller.id, seller.status]);
}

// --- 지급 -----------------------------------------------------------------------------------------

export type PayoutStatus = 'creating' | 'approval_pending' | 'requested' | 'in_progress' | 'completed' | 'failed' | 'canceled';
const FINAL: PayoutStatus[] = ['completed', 'failed', 'canceled'];

export type Payout = {
  id: string;
  expertId: string;
  expertName: string | null;
  amountKrw: number;
  scheduleType: 'EXPRESS' | 'SCHEDULED';
  payoutDate: string | null;
  status: PayoutStatus;
  tossStatus: string | null;
  failureReason: string | null;
  settlementCount: number;
  createdAt: string;
  updatedAt: string;
};

type PayoutRow = {
  id: string;
  expert_id: string;
  expert_name: string | null;
  amount_krw: string | number;
  schedule_type: 'EXPRESS' | 'SCHEDULED';
  payout_date: string | null;
  status: PayoutStatus;
  toss_status: string | null;
  failure_reason: string | null;
  settlement_count: number;
  toss_payout_id: string | null;
  toss_seller_id: string | null;
  created_at: string;
  updated_at: string;
};

const PAYOUT_SELECT = `
  select p.id, p.expert_id, u.display_name as expert_name, p.amount_krw, p.schedule_type, p.payout_date::text,
         p.status, p.toss_status, p.failure_reason, coalesce(array_length(p.settlement_ids, 1), 0) as settlement_count, p.toss_payout_id, a.toss_seller_id,
         p.created_at::text, p.updated_at::text
    from payouts p
    join payout_accounts a on a.id = p.payout_account_id
    left join users u on u.id = p.expert_id`;

function toPayout(r: PayoutRow): Payout {
  return {
    id: r.id,
    expertId: r.expert_id,
    expertName: r.expert_name,
    amountKrw: Number(r.amount_krw),
    scheduleType: r.schedule_type,
    payoutDate: r.payout_date,
    status: r.status,
    tossStatus: r.toss_status,
    failureReason: r.failure_reason,
    settlementCount: Number(r.settlement_count),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapTossStatus(s: TossPayoutStatus): PayoutStatus {
  switch (s) {
    case 'APPROVAL_PENDING':
      return 'approval_pending';
    case 'REQUESTED':
      return 'requested';
    case 'IN_PROGRESS':
      return 'in_progress';
    case 'COMPLETED':
      return 'completed';
    case 'FAILED':
    case 'REJECTED':
      return 'failed';
    default:
      return 'canceled'; // CANCELED · DELETED · APPROVAL_REJECTED · APPROVAL_EXPIRED
  }
}

async function getPayoutRow(db: SqlExecutor, id: string): Promise<PayoutRow | undefined> {
  return (await db.query<PayoutRow>(`${PAYOUT_SELECT} where p.id = $1`, [id])).rows[0];
}

export async function listPayoutsForAdmin(db: SqlExecutor, status?: PayoutStatus): Promise<Payout[]> {
  const { rows } = await db.query<PayoutRow>(
    `${PAYOUT_SELECT} ${status ? 'where p.status = $1' : ''} order by p.created_at desc, p.id desc limit 200`,
    status ? [status] : [],
  );
  return rows.map(toPayout);
}

/**
 * 지급 결과를 반영한다. 완료면 묶인 정산을 지급 완료로, 실패 · 취소면 다시 지급 대상으로 돌린다(사유를 남긴다).
 * 이미 끝난 지급은 바꾸지 않는다.
 */
export async function applyTossPayout(db: Db, p: TossPayout): Promise<void> {
  const next = mapTossStatus(p.status);
  await db.transaction(async (tx) => {
    const row = (
      await tx.query<{ id: string; status: PayoutStatus }>(
        `select id, status from payouts where toss_payout_id = $1 or id::text = $2 for update`,
        [p.id, p.refPayoutId ?? ''],
      )
    ).rows[0];
    if (!row || FINAL.includes(row.status)) return;
    const reason = FINAL.includes(next) && next !== 'completed'
      ? `${p.status}${p.error?.message ? `: ${p.error.message}` : ''}`.slice(0, 500)
      : null;
    await tx.query(
      `update payouts set status = $2, toss_status = $3, toss_payout_id = coalesce(toss_payout_id, $4), failure_reason = $5 where id = $1`,
      [row.id, next, p.status, p.id, reason],
    );
    if (next === 'completed') {
      await tx.query(
        `update settlements set status = 'paid', paid_at = now(), paid_note = '토스 지급대행'
          where payout_id = $1 and status = 'processing'`,
        [row.id],
      );
    } else if (next === 'failed' || next === 'canceled') {
      await releaseSettlements(tx, row.id, reason ?? next);
    }
  });
}

async function releaseSettlements(tx: SqlExecutor, payoutId: string, reason: string) {
  await tx.query(
    `update settlements set status = 'payable', payout_id = null, failure_reason = $2
      where payout_id = $1 and status = 'processing'`,
    [payoutId, `지급 실패 — ${reason}`.slice(0, 500)],
  );
  // 지급 중에 환불된 주문의 정산은 다시 지급하지 않는다
  await tx.query(
    `update settlements s set status = 'cancelled' from orders o
      where o.id = s.order_id and s.status = 'payable' and o.status in ('refund_requested', 'refunded')
        and s.id = any((select settlement_ids from payouts where id = $1)::uuid[])`,
    [payoutId],
  );
}

/**
 * 토스에 지급을 요청한다(상태가 creating인 지급만). 멱등키는 지급 id라서 응답을 못 받았을 때 다시 불러도 두 번 나가지 않는다.
 * 토스가 요청을 거절하면 실패로 끝내고 정산을 돌려놓는다. 연결 오류면 creating 그대로 두고 오류를 돌려준다.
 */
async function sendPayout(db: Db, deps: PayoutDeps, id: string): Promise<string | null> {
  const row = await getPayoutRow(db, id);
  if (!row || row.status !== 'creating') return null;
  try {
    const [result] = await deps.client.requestPayouts(
      [
        {
          refPayoutId: row.id,
          destination: row.toss_seller_id!,
          scheduleType: row.schedule_type,
          ...(row.schedule_type === 'SCHEDULED' ? { payoutDate: row.payout_date! } : {}),
          amount: { currency: 'KRW', value: Number(row.amount_krw) },
          transactionDescription: TRANSACTION_DESCRIPTION,
          metadata: { expertId: row.expert_id },
        },
      ],
      `payout-${row.id}`,
    );
    if (!result) throw new TossError(502, 'EMPTY_RESPONSE', '지급대행 응답이 비어 있어요.');
    await applyTossPayout(db, { ...result, refPayoutId: result.refPayoutId ?? row.id });
    return null;
  } catch (err) {
    if (err instanceof TossError && err.httpStatus >= 400 && err.httpStatus < 500) {
      const reason = `${err.code}: ${err.message}`.slice(0, 500);
      await db.transaction(async (tx) => {
        await tx.query(`update payouts set status = 'failed', failure_reason = $2 where id = $1 and status = 'creating'`, [id, reason]);
        await releaseSettlements(tx, id, reason);
      });
      return reason;
    }
    console.error('payout request failed', id, err);
    return err instanceof Error ? err.message : '지급대행 연결 오류';
  }
}

export type CreatePayoutsInput = { scheduleType: 'EXPRESS' | 'SCHEDULED'; payoutDate?: string | undefined };

/**
 * 지급 대상 정산을 선생님별로 모아 지급을 만든다. 지급 받을 수 있는 정산 계좌(본인인증 끝)가 있는 선생님만.
 * 만든 뒤 바로 토스에 요청한다(권한 분리 상점은 토스 상점관리자에서 승인해야 실제로 나간다).
 */
export async function createPayouts(db: Db, deps: PayoutDeps, adminId: string, input: CreatePayoutsInput) {
  const created: string[] = [];
  const skipped: { expertId: string; expertName: string | null; amountKrw: number; reason: string }[] = [];
  // 본인인증 웹훅을 놓쳤을 수 있으니, 지급 대상이 있는데 아직 확인 전인 셀러는 토스에 다시 물어 본다
  const unverified = (
    await db.query<{ toss_seller_id: string }>(
      `select distinct a.toss_seller_id from payout_accounts a join settlements s on s.expert_id = a.expert_id
        where a.is_active and a.toss_seller_id is not null and s.status = 'payable'
          and (a.toss_status is null or a.toss_status not in ('PARTIALLY_APPROVED', 'APPROVED'))`,
    )
  ).rows;
  for (const { toss_seller_id } of unverified) {
    try {
      await applySeller(db, await deps.client.getSeller(toss_seller_id));
    } catch (err) {
      console.error('seller refresh failed', toss_seller_id, err);
    }
  }
  await db.transaction(async (tx) => {
    const groups = (
      await tx.query<{ expert_id: string; expert_name: string | null; ids: string[]; total: string; account_id: string | null; toss_status: SellerStatus | null; toss_seller_id: string | null }>(
        `select s.expert_id, u.display_name as expert_name, array_agg(s.id::text order by s.id) as ids, sum(s.net_krw)::text as total,
                a.id as account_id, a.toss_status, a.toss_seller_id
           from settlements s
           left join users u on u.id = s.expert_id
           left join payout_accounts a on a.expert_id = s.expert_id and a.is_active
          where s.status = 'payable' and not s.is_test
          group by s.expert_id, u.display_name, a.id, a.toss_status, a.toss_seller_id`,
      )
    ).rows;
    for (const g of groups) {
      const total = Number(g.total);
      const reason = !g.account_id || !g.toss_seller_id
        ? '정산 계좌 없음'
        : !g.toss_status || !PAYABLE_SELLER.includes(g.toss_status)
          ? `계좌 확인 전(${g.toss_status ?? '상태 없음'})`
          : total <= 0
            ? '지급할 금액 없음'
            : null;
      if (reason) {
        skipped.push({ expertId: g.expert_id, expertName: g.expert_name, amountKrw: total, reason });
        continue;
      }
      // 같은 정산이 동시에 두 지급에 묶이지 않게 잠그고 다시 확인한다
      const locked = (
        await tx.query<{ id: string; net_krw: string }>(
          `select id, net_krw::text from settlements where id = any($1::uuid[]) and status = 'payable' and not is_test for update`,
          [g.ids],
        )
      ).rows;
      if (locked.length === 0) continue;
      const amount = locked.reduce((s, r) => s + Number(r.net_krw), 0);
      const pid = (
        await tx.query<{ id: string }>(
          `insert into payouts (expert_id, payout_account_id, amount_krw, schedule_type, payout_date, settlement_ids, requested_by)
           values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [g.expert_id, g.account_id, amount, input.scheduleType, input.payoutDate ?? null, locked.map((r) => r.id), adminId],
        )
      ).rows[0]!.id;
      await tx.query(`update settlements set status = 'processing', payout_id = $2, failure_reason = null where id = any($1::uuid[])`, [
        locked.map((r) => r.id),
        pid,
      ]);
      created.push(pid);
    }
    if (created.length > 0) {
      await tx.query(
        `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, 'payout.create', 'payout', null, $2)`,
        [adminId, JSON.stringify({ payoutIds: created, ...input })],
      );
    }
  });

  const errors: { payoutId: string; error: string }[] = [];
  for (const id of created) {
    const error = await sendPayout(db, deps, id);
    if (error) errors.push({ payoutId: id, error });
  }
  const payouts = (await Promise.all(created.map((id) => getPayoutRow(db, id)))).filter((r): r is PayoutRow => !!r).map(toPayout);
  return { payouts, skipped, errors };
}

/** 관리자 '상태 확인': 요청 전(creating)이면 같은 멱등키로 다시 보내고, 아니면 토스에 지금 상태를 물어 반영한다. */
export async function syncPayout(db: Db, deps: PayoutDeps, id: string): Promise<{ payout: Payout; error: string | null }> {
  const row = await getPayoutRow(db, id);
  if (!row) throw new ApiError(404, 'not_found', '지급이 없어요.');
  let error: string | null = null;
  if (row.status === 'creating') {
    error = await sendPayout(db, deps, id);
  } else if (!FINAL.includes(row.status) && row.toss_payout_id) {
    try {
      await applyTossPayout(db, await deps.client.getPayout(row.toss_payout_id));
    } catch (err) {
      error = err instanceof Error ? err.message : '조회 실패';
    }
  }
  return { payout: toPayout((await getPayoutRow(db, id))!), error };
}

/**
 * 예약 작업: 끝나지 않은 지급을 토스에 다시 물어 반영한다. 승인 반려 · 만료처럼 웹훅이 오지 않는 상태가 있어서 필요하다.
 * 요청을 못 보낸(creating) 지급은 10분 뒤부터 같은 멱등키로 다시 보낸다.
 */
export async function syncOpenPayouts(db: Db, deps: PayoutDeps): Promise<{ checked: number; errors: number }> {
  const { rows } = await db.query<{ id: string }>(
    `select id from payouts
      where (status in ('approval_pending', 'requested', 'in_progress')
             and coalesce(checked_at, updated_at) < now() - interval '30 minutes')
         or (status = 'creating' and coalesce(checked_at, updated_at) < now() - interval '10 minutes')
      order by coalesce(checked_at, updated_at) limit 50`,
  );
  let errors = 0;
  for (const { id } of rows) {
    await db.query(`update payouts set checked_at = now() where id = $1`, [id]);
    const { error } = await syncPayout(db, deps, id);
    if (error) errors++;
  }
  return { checked: rows.length, errors };
}

// --- 웹훅 -----------------------------------------------------------------------------------------

/**
 * 지급대행 웹훅(payout.changed · seller.changed). 서명을 확인하고, 같은 알림(eventId)은 한 번만 처리한다.
 * 본문의 상태는 쓰지 않고 토스에 다시 물어본 값만 반영한다.
 */
export async function handlePayoutWebhook(
  db: Db,
  deps: PayoutDeps,
  rawBody: string,
  headers: { signature?: string | undefined; transmissionTime?: string | undefined },
): Promise<void> {
  if (!verifyWebhookSignature(rawBody, headers.signature, headers.transmissionTime, deps.securityKey)) {
    throw new ApiError(403, 'webhook.bad_signature', '서명이 올바르지 않아요.');
  }
  let body: { eventType?: string; eventId?: string; entityBody?: { id?: string } };
  try {
    const t = rawBody.trim();
    body = JSON.parse(t.startsWith('{') ? t : jweDecrypt(t, deps.securityKey));
  } catch {
    throw new ApiError(400, 'webhook.bad_body', '본문을 읽지 못했어요.');
  }
  const eventType = body.eventType ?? 'UNKNOWN';
  const entityId = body.entityBody?.id;
  const eventId = body.eventId ?? `${eventType}|${entityId}|${headers.transmissionTime}`;

  const inserted = (
    await db.query<{ id: string }>(
      `insert into payment_events (provider, event_id, event_type, payload) values ('toss_payout', $1, $2, $3)
       on conflict (provider, event_id) do nothing returning id`,
      [eventId, eventType, JSON.stringify(body)],
    )
  ).rows[0];
  if (!inserted) {
    const prev = (
      await db.query<{ processed_at: string | null }>(
        `select processed_at::text from payment_events where provider = 'toss_payout' and event_id = $1`,
        [eventId],
      )
    ).rows[0];
    if (prev?.processed_at) return;
  }
  const finish = (error: string | null) =>
    db.query(
      `update payment_events set processed_at = case when $2::text is null then now() else null end, process_error = $2
        where provider = 'toss_payout' and event_id = $1`,
      [eventId, error],
    );
  try {
    if (eventType === 'payout.changed' && entityId) {
      await applyTossPayout(db, await deps.client.getPayout(entityId));
    } else if (eventType === 'seller.changed' && entityId) {
      await applySeller(db, await deps.client.getSeller(entityId));
    }
    await finish(null);
  } catch (err) {
    await finish(err instanceof Error ? err.message.slice(0, 500) : 'error');
    throw err;
  }
}
