/**
 * 선생님 정산 지급 — 페이플 정산지급대행(2026-12-19 토스 대신). 문서: https://docs.payple.kr/v2/hub-payout
 *
 * 정산 계좌: 계좌 실명조회(예금주 확인) → 빌링키(billing_tran_id)를 받아 둔다. 계좌번호 원문은 저장하지 않는다.
 * 지급: 선생님별 지급 대상 정산을 모아 이체 대기(distinct_key = 지급 id, 중복 이체 방지)로 등록하고,
 *       같은 그룹키를 한 번에 실행(ALL)한다. 실행 응답은 접수일 뿐이고 결과는 웹훅 · 건별 조회로 반영한다.
 * 지급 상태: creating(대기 등록 전 · 응답 못 받음) → requested(대기 등록됨, 실행 전) → in_progress(실행 접수) → completed / failed.
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { inTransferBlackout, PaypleHubError, transferStatus } from './payple.js';
import type { HubResult, PaypleHubClient } from './payple.js';
import { mask, requireApprovedExpert } from './accounts.js';
import type { PayoutAccount } from './accounts.js';
import { getPayoutRow, releaseSettlements, toPayout } from './service.js';
import type { Payout, PayoutStatus } from './service.js';

export type PaypleHubDeps = {
  client: PaypleHubClient;
  /** 이체 결과 웹훅 주소(/payouts/payple/webhook). 테스트 서버는 실행 요청마다 보내야 한다(라이브는 파트너관리자에 등록) */
  webhookUrl?: string | undefined;
  /** 지금 시각(테스트용). 이체 실행 불가 시간 판단에 쓴다 */
  now?: (() => Date) | undefined;
};

const blackout = (deps: PaypleHubDeps) => inTransferBlackout(deps.now?.() ?? new Date());

/** 통장에 찍히는 문구(최대 6자) */
const PRINT_CONTENT = '레슨링크정산';
/** 테스트(demo) 서버는 이체 금액이 1,000원으로 고정이다 */
const TEST_AMOUNT = 1000;

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const normName = (v: string) => v.replace(/주식회사|\(주\)|㈜/g, '').replace(/[\s()]/g, '').toLowerCase();
const sameName = (a: string, b: string) => normName(a) === normName(b);

// --- 정산 계좌 ------------------------------------------------------------------------------------

type AccountRow = {
  id: string;
  business_type: PayoutAccount['businessType'];
  bank_code: string;
  account_masked: string;
  holder_name: string;
  company_name: string | null;
  payple_billing_tran_id: string | null;
  updated_at: string;
};

async function activePaypleAccount(db: SqlExecutor, expertId: string): Promise<AccountRow | undefined> {
  return (
    await db.query<AccountRow>(
      `select id, business_type, bank_code, account_masked, holder_name, company_name, payple_billing_tran_id, updated_at::text
         from payout_accounts where expert_id = $1 and is_active and provider = 'payple'`,
      [expertId],
    )
  ).rows[0];
}

function toAccount(r: AccountRow): PayoutAccount {
  const ok = !!r.payple_billing_tran_id;
  return {
    id: r.id,
    provider: 'payple',
    businessType: r.business_type,
    bankCode: r.bank_code,
    accountMasked: r.account_masked,
    holderName: r.holder_name,
    companyName: r.company_name,
    status: ok ? 'VERIFIED' : 'REVERIFY_REQUIRED',
    canReceive: ok,
    updatedAt: r.updated_at,
  };
}

/** 내 정산 계좌(페이플). 예전 토스 계좌는 보여 주지 않는다 — 페이플로 다시 등록해야 받을 수 있다 */
export async function getMyPaypleAccount(db: SqlExecutor, expertId: string): Promise<PayoutAccount | null> {
  const row = await activePaypleAccount(db, expertId);
  return row ? toAccount(row) : null;
}

export type PaypleAccountInput = {
  businessType: PayoutAccount['businessType'];
  bankCode: string;
  accountNumber: string;
  holderName: string;
  /** 개인 · 개인사업자 = 예금주 생년월일 6자리(YYMMDD), 법인 = 사업자등록번호 10자리 */
  holderInfo: string;
  companyName?: string | undefined;
};

/**
 * 정산 계좌를 등록하거나 바꾼다: 페이플 계좌 실명조회로 예금주를 확인하고 빌링키를 받는다.
 * 예금주가 입력한 이름과 다르면 거절한다(테스트 서버는 늘 같은 계좌를 돌려주므로 이름 확인을 건너뛴다).
 */
export async function savePaypleAccount(db: Db, deps: PaypleHubDeps, expertId: string, input: PaypleAccountInput): Promise<PayoutAccount> {
  await requireApprovedExpert(db, expertId);
  const corporate = input.businessType === 'CORPORATE';
  if (corporate ? !/^\d{10}$/.test(input.holderInfo) : !/^\d{6}$/.test(input.holderInfo)) {
    throw new ApiError(400, 'payout.holder_info', corporate ? '사업자등록번호 10자리를 입력해 주세요.' : '예금주 생년월일 6자리(YYMMDD)를 입력해 주세요.');
  }
  const processing = (
    await db.query<{ n: string }>(
      `select count(*)::text as n from payouts where expert_id = $1 and status in ('creating', 'approval_pending', 'requested', 'in_progress')`,
      [expertId],
    )
  ).rows[0]!;
  if (Number(processing.n) > 0) throw new ApiError(409, 'payout.in_progress', '지급이 진행 중이라 지금은 계좌를 바꿀 수 없어요.');

  let r: HubResult;
  try {
    r = await deps.client.inquireAccount({
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      holderInfoType: corporate ? '6' : '0',
      holderInfo: input.holderInfo,
      subId: expertId,
    });
  } catch (err) {
    console.error('payple account inquiry failed', expertId, err);
    throw new ApiError(502, 'payout.unavailable', '지급대행 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
  if (r.result !== 'A0000' || !str(r.billing_tran_id)) {
    throw new ApiError(400, 'payout.account_rejected', `계좌를 확인하지 못했어요: ${str(r.message) || str(r.result)}`);
  }
  const holder = str(r.account_holder_name);
  if (deps.client.env === 'live' && !sameName(holder, input.holderName)) {
    throw new ApiError(400, 'payout.holder_mismatch', '입력한 예금주와 은행의 예금주 이름이 달라요.');
  }

  await db.transaction(async (tx) => {
    await tx.query('update payout_accounts set is_active = false where expert_id = $1 and is_active', [expertId]);
    await tx.query(
      `insert into payout_accounts
         (expert_id, provider, bank_code, account_masked, holder_name, business_type, company_name, business_number,
          payple_billing_tran_id, verified_at)
       values ($1, 'payple', $2, $3, $4, $5, $6, $7, $8, now())`,
      [
        expertId,
        input.bankCode,
        mask(input.accountNumber),
        holder || input.holderName,
        input.businessType,
        input.companyName ?? null,
        corporate ? input.holderInfo : null,
        str(r.billing_tran_id),
      ],
    );
  });
  return toAccount((await activePaypleAccount(db, expertId))!);
}

// --- 지급 -----------------------------------------------------------------------------------------

type PayoutRow = {
  id: string;
  expert_id: string;
  amount_krw: string;
  status: PayoutStatus;
  payple_distinct_key: string | null;
  payple_group_key: string | null;
  billing: string | null;
};

async function loadRow(db: SqlExecutor, id: string, lock = false): Promise<PayoutRow | undefined> {
  return (
    await db.query<PayoutRow>(
      `select p.id, p.expert_id, p.amount_krw::text, p.status, p.payple_distinct_key, p.payple_group_key, a.payple_billing_tran_id as billing
         from payouts p join payout_accounts a on a.id = p.payout_account_id
        where p.id = $1 and p.provider = 'payple' ${lock ? 'for update of p' : ''}`,
      [id],
    )
  ).rows[0];
}

const distinctKeyOf = (payoutId: string) => payoutId.replace(/-/g, '');

/** 지급 실패로 끝내고 정산을 다시 지급 대상으로 돌린다 */
async function failPayout(tx: SqlExecutor, id: string, code: string | null, reason: string) {
  const r = await tx.query(
    `update payouts set status = 'failed', payple_result = coalesce($2, payple_result), failure_reason = $3
      where id = $1 and status not in ('completed', 'failed', 'canceled') returning id`,
    [id, code, reason.slice(0, 500)],
  );
  if (r.rows.length === 0) return;
  await releaseSettlements(tx, id, reason);
}

/**
 * 이체 대기를 등록한다(creating만). distinct_key가 같으면 페이플이 중복 이체를 막으므로, 응답을 못 받았을 때 다시 불러도 된다.
 * 페이플이 거절하면 실패로 끝낸다. 연결 오류면 creating 그대로 두고 오류를 돌려준다.
 */
async function requestOne(db: Db, deps: PaypleHubDeps, id: string): Promise<string | null> {
  const row = await loadRow(db, id);
  if (!row || row.status !== 'creating') return null;
  if (!row.billing) {
    await db.transaction((tx) => failPayout(tx, id, null, '정산 계좌 확인 필요'));
    return '정산 계좌 확인 필요';
  }
  try {
    const r = await deps.client.requestTransfer({
      billingTranId: row.billing,
      amount: deps.client.env === 'test' ? TEST_AMOUNT : Number(row.amount_krw),
      distinctKey: distinctKeyOf(id),
      subId: row.expert_id,
      printContent: PRINT_CONTENT,
    });
    if (r.result !== 'A0000' || !str(r.group_key)) {
      const reason = `${str(r.result)}: ${str(r.message)}`;
      await db.transaction((tx) => failPayout(tx, id, str(r.result) || null, reason));
      return reason;
    }
    await db.query(
      `update payouts set status = 'requested', payple_distinct_key = $2, payple_group_key = $3, payple_result = $4
        where id = $1 and status = 'creating'`,
      [id, str(r.distinct_key) || distinctKeyOf(id), str(r.group_key), str(r.result)],
    );
    return null;
  } catch (err) {
    console.error('payple transfer request failed', id, err);
    return err instanceof Error ? err.message : '지급대행 연결 오류';
  }
}

/** 등록된 대기 건(requested)을 그룹키별로 한 번에 실행한다. 실행 불가 시간(23~01시)에는 하지 않는다 */
async function executeRequested(db: Db, deps: PaypleHubDeps, ids?: string[]): Promise<string[]> {
  const errors: string[] = [];
  if (blackout(deps)) return ['이체 실행 불가 시간(23:00~01:00)이에요. 01시 이후 상태 확인에서 다시 실행돼요.'];
  const groups = (
    await db.query<{ group_key: string; ids: string[] }>(
      `select payple_group_key as group_key, array_agg(id::text) as ids from payouts
        where provider = 'payple' and status = 'requested' and payple_group_key is not null
          ${ids ? 'and id = any($1::uuid[])' : ''}
        group by payple_group_key`,
      ids ? [ids] : [],
    )
  ).rows;
  for (const g of groups) {
    try {
      const r = await deps.client.executeTransfer({
        groupKey: g.group_key,
        billingTranId: 'ALL',
        type: 'NOW',
        webhookUrl: deps.client.env === 'test' ? deps.webhookUrl : undefined,
      });
      if (r.result !== 'A0000') {
        errors.push(`${str(r.result)}: ${str(r.message)}`);
        continue;
      }
      await db.query(
        `update payouts set status = 'in_progress', payple_result = $2 where payple_group_key = $1 and status = 'requested' and provider = 'payple'`,
        [g.group_key, str(r.result)],
      );
    } catch (err) {
      console.error('payple execute failed', g.group_key, err);
      errors.push(err instanceof Error ? err.message : '지급대행 연결 오류');
    }
  }
  return errors;
}

/**
 * 지급 대상 정산을 선생님별로 모아 지급을 만들고, 이체 대기 등록 → 그룹 실행까지 한다.
 * 페이플 계좌(빌링키)가 있는 선생님만. 페이플은 예약 지급이 없어서 바로 지급만 된다.
 */
export async function createPayplePayouts(db: Db, deps: PaypleHubDeps, adminId: string) {
  if (blackout(deps)) throw new ApiError(409, 'payout.blackout', '매일 23:00~01:00에는 이체할 수 없어요. 01시 이후에 다시 해 주세요.');
  const created: string[] = [];
  const skipped: { expertId: string; expertName: string | null; amountKrw: number; reason: string }[] = [];
  await db.transaction(async (tx) => {
    const groups = (
      await tx.query<{ expert_id: string; expert_name: string | null; ids: string[]; total: string; account_id: string | null; billing: string | null }>(
        `select s.expert_id, u.display_name as expert_name, array_agg(s.id::text order by s.id) as ids, sum(s.net_krw)::text as total,
                a.id as account_id, a.payple_billing_tran_id as billing
           from settlements s
           left join users u on u.id = s.expert_id
           left join payout_accounts a on a.expert_id = s.expert_id and a.is_active and a.provider = 'payple'
          where s.status = 'payable' and not s.is_test
          group by s.expert_id, u.display_name, a.id, a.payple_billing_tran_id`,
      )
    ).rows;
    for (const g of groups) {
      const total = Number(g.total);
      const reason = !g.account_id ? '정산 계좌 없음' : !g.billing ? '정산 계좌 다시 확인 필요' : total <= 0 ? '지급할 금액 없음' : null;
      if (reason) {
        skipped.push({ expertId: g.expert_id, expertName: g.expert_name, amountKrw: total, reason });
        continue;
      }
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
          `insert into payouts (expert_id, payout_account_id, provider, amount_krw, schedule_type, settlement_ids, requested_by)
           values ($1, $2, 'payple', $3, 'EXPRESS', $4, $5) returning id`,
          [g.expert_id, g.account_id, amount, locked.map((r) => r.id), adminId],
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
        [adminId, JSON.stringify({ payoutIds: created, provider: 'payple' })],
      );
    }
  });

  const errors: { payoutId: string | null; error: string }[] = [];
  for (const id of created) {
    const error = await requestOne(db, deps, id);
    if (error) errors.push({ payoutId: id, error });
  }
  if (created.length) for (const error of await executeRequested(db, deps, created)) errors.push({ payoutId: null, error });
  const payouts = (await Promise.all(created.map((id) => getPayoutRow(db, id)))).filter((r) => !!r).map((r) => toPayout(r!));
  return { payouts, skipped, errors };
}

/** 페이플 이체 결과(웹훅 · 건별 조회)를 반영한다. 확정 전 코드는 바꾸지 않는다. 이미 끝난 지급은 그대로 */
async function applyTransferResult(db: Db, r: HubResult): Promise<void> {
  const key = str(r.distinct_key);
  if (!key) return;
  const next = transferStatus(str(r.result));
  await db.transaction(async (tx) => {
    const row = (
      await tx.query<{ id: string; status: PayoutStatus; payout_account_id: string }>(
        `select id, status, payout_account_id from payouts where payple_distinct_key = $1 and provider = 'payple' for update`,
        [key],
      )
    ).rows[0];
    if (!row || ['completed', 'failed', 'canceled'].includes(row.status)) return;
    await tx.query(`update payouts set payple_result = $2, payple_api_tran_id = coalesce($3, payple_api_tran_id) where id = $1`, [
      row.id,
      str(r.result),
      str(r.api_tran_id) || null,
    ]);
    if (next === 'completed') {
      await tx.query(`update payouts set status = 'completed', failure_reason = null where id = $1`, [row.id]);
      await tx.query(
        `update settlements set status = 'paid', paid_at = now(), paid_note = '페이플 지급대행' where payout_id = $1 and status = 'processing'`,
        [row.id],
      );
    } else if (next === 'failed') {
      // A0009: 이 빌링키는 더 못 쓴다 → 선생님이 계좌를 다시 확인해야 한다
      if (str(r.result) === 'A0009') {
        await tx.query(`update payout_accounts set payple_billing_tran_id = null, verified_at = null where id = $1`, [row.payout_account_id]);
      }
      await failPayout(tx, row.id, str(r.result), `${str(r.result)}: ${str(r.message)}`);
    } else if (row.status === 'requested') {
      await tx.query(`update payouts set status = 'in_progress' where id = $1`, [row.id]);
    }
  });
}

/** 관리자 '상태 확인' · 예약 작업: 등록 전이면 다시 등록, 실행 전이면 실행, 실행 뒤면 건별 결과를 물어 반영한다 */
export async function syncPayplePayout(db: Db, deps: PaypleHubDeps, id: string): Promise<{ payout: Payout; error: string | null }> {
  const row = await loadRow(db, id);
  if (!row) throw new ApiError(404, 'not_found', '지급이 없어요.');
  let error: string | null = null;
  if (row.status === 'creating') {
    error = await requestOne(db, deps, id);
    if (!error) error = (await executeRequested(db, deps, [id]))[0] ?? null;
  } else if (row.status === 'requested') {
    error = (await executeRequested(db, deps, [id]))[0] ?? null;
  } else if (row.status === 'in_progress' && row.payple_distinct_key) {
    if (blackout(deps)) {
      error = '23:00~01:00에는 건별 조회가 안 돼요.';
    } else {
      try {
        await applyTransferResult(db, await deps.client.getTransfer(row.payple_distinct_key));
      } catch (err) {
        error = err instanceof PaypleHubError ? err.message : err instanceof Error ? err.message : '조회 실패';
      }
    }
  }
  return { payout: toPayout((await getPayoutRow(db, id))!), error };
}

/** 예약 작업: 끝나지 않은 페이플 지급을 다시 확인한다(웹훅을 놓쳤거나 실행이 안 된 경우) */
export async function syncOpenPayplePayouts(db: Db, deps: PaypleHubDeps): Promise<{ checked: number; errors: number }> {
  const { rows } = await db.query<{ id: string }>(
    `select id from payouts
      where provider = 'payple'
        and ((status in ('requested', 'in_progress') and coalesce(checked_at, updated_at) < now() - interval '30 minutes')
          or (status = 'creating' and coalesce(checked_at, updated_at) < now() - interval '10 minutes'))
      order by coalesce(checked_at, updated_at) limit 50`,
  );
  let errors = 0;
  for (const { id } of rows) {
    await db.query(`update payouts set checked_at = now() where id = $1`, [id]);
    const { error } = await syncPayplePayout(db, deps, id);
    if (error) errors++;
  }
  return { checked: rows.length, errors };
}

/**
 * 이체 결과 웹훅. 서명이 없으므로 본문은 distinct_key를 찾는 데만 쓰고, 건별 실행결과 조회로 다시 확인한 값만 반영한다.
 * 처리 중 → 최종 결과로 여러 번 오므로 같은 내용(결과 코드까지 같은 것)만 한 번으로 친다.
 */
export async function handlePaypleHubWebhook(db: Db, deps: PaypleHubDeps, body: Record<string, unknown>): Promise<void> {
  const key = str(body.distinct_key);
  const eventId = `${key}|${str(body.result)}|${str(body.api_tran_id)}`;
  const inserted = (
    await db.query<{ id: string }>(
      `insert into payment_events (provider, event_id, event_type, payload) values ('payple_payout', $1, 'transfer', $2)
       on conflict (provider, event_id) do nothing returning id`,
      [eventId, JSON.stringify(body)],
    )
  ).rows[0];
  if (!inserted) {
    const prev = (
      await db.query<{ processed_at: string | null }>(
        `select processed_at::text from payment_events where provider = 'payple_payout' and event_id = $1`,
        [eventId],
      )
    ).rows[0];
    if (prev?.processed_at) return;
  }
  const finish = (error: string | null) =>
    db.query(
      `update payment_events set processed_at = case when $2::text is null then now() else null end, process_error = $2
        where provider = 'payple_payout' and event_id = $1`,
      [eventId, error],
    );
  if (!key) return void (await finish(null));
  try {
    // 23~01시에는 건별 조회가 안 된다 → 예약 작업이 01시 이후에 다시 확인한다
    if (!blackout(deps)) await applyTransferResult(db, await deps.client.getTransfer(key));
    await finish(blackout(deps) ? '실행 불가 시간 — 나중에 확인' : null);
  } catch (err) {
    await finish(err instanceof Error ? err.message.slice(0, 500) : 'error');
    throw err;
  }
}
