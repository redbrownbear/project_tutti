// 학생 → 선생님 코멘트 보완 요청(웹 v4 #20 #26). 선생님 → 학생 자료 보완(revision_requested)과는 따로다.
// 기간 · 답 기한 · 횟수는 정책값(comment_fix_request_days · comment_fix_reply_days · comment_fix_request_max).
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting, getSettings } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { dropFixSnapshot, restoreFixSnapshot, saveFixSnapshot } from './fixSnapshot.js';

export const FIX_REASONS = ['position', 'answer', 'marking', 'other'] as const;
export type FixReason = (typeof FIX_REASONS)[number];
export type FixStatus = 'waiting' | 'resent' | 'replied' | 'escalated' | 'closed';

/** 사유 문구(알림 · 운영팀 신고에 쓴다). 화면 문구와 같다 */
export const FIX_REASON_LABEL: Record<FixReason, string> = {
  position: '코멘트 위치가 안 맞아요',
  answer: '질문 답이 빠졌어요',
  marking: '악보 표시가 잘 안 보여요',
  other: '기타',
};

export type FixRequest = {
  id: string;
  orderId: string;
  reasonCode: FixReason;
  body: string | null;
  /** 학생이 가리킨 코멘트 노트 쪽(선택) */
  pageNo: number | null;
  status: FixStatus;
  respondBy: string | null;
  replyBody: string | null;
  resolvedAt: string | null;
  escalatedAt: string | null;
  escalatedBy: 'buyer' | 'system' | null;
  closedNote: string | null;
  createdAt: string;
};

type Row = {
  id: string;
  order_id: string;
  reason_code: FixReason;
  body: string | null;
  page_no: number | null;
  status: FixStatus;
  respond_by: string | null;
  reply_body: string | null;
  resolved_at: string | null;
  escalated_at: string | null;
  escalated_by: 'buyer' | 'system' | null;
  closed_note: string | null;
  created_at: string;
};

const cols = (p = '') =>
  `${p}id, ${p}order_id, ${p}reason_code, ${p}body, ${p}page_no, ${p}status, ${p}respond_by::text, ${p}reply_body, ${p}resolved_at::text,
   ${p}escalated_at::text, ${p}escalated_by, ${p}closed_note, ${p}created_at::text`;
const COLS = cols();

function toFix(r: Row): FixRequest {
  return {
    id: r.id,
    orderId: r.order_id,
    reasonCode: r.reason_code,
    body: r.body,
    pageNo: r.page_no,
    status: r.status,
    respondBy: r.respond_by,
    replyBody: r.reply_body,
    resolvedAt: r.resolved_at,
    escalatedAt: r.escalated_at,
    escalatedBy: r.escalated_by,
    closedNote: r.closed_note,
    createdAt: r.created_at,
  };
}

/** 주문의 가장 최근 보완 요청 */
export async function latestFixRequest(db: SqlExecutor, orderId: string): Promise<FixRequest | null> {
  const r = (
    await db.query<Row>(`select ${COLS} from comment_fix_requests where order_id = $1 order by created_at desc, id desc limit 1`, [
      orderId,
    ])
  ).rows[0];
  return r ? toFix(r) : null;
}

/**
 * 수강생이 지금 보완 요청을 새로 낼 수 있으면 그 마감 시각, 아니면 null.
 * 조건: 코멘트 도착(확정 전) · 도착 후 정책 기간 안 · 기다리는/운영팀 확인 중인 요청 없음 · 횟수 남음(정책값 없으면 제한 없음).
 */
export async function fixRequestOpenUntil(db: SqlExecutor, orderId: string): Promise<string | null> {
  const { comment_fix_request_days: days, comment_fix_request_max: max } = await getSettings(db, [
    'comment_fix_request_days',
    'comment_fix_request_max',
  ]);
  if (typeof days !== 'number' || days <= 0) return null;
  const r = (
    await db.query<{ until: string; ok: boolean }>(
      `select (o.delivered_at + make_interval(secs => $2))::text as until,
              (o.status = 'feedback_completed' and o.delivered_at + make_interval(secs => $2) > now()
               and not exists (select 1 from comment_fix_requests f where f.order_id = o.id and f.status in ('waiting', 'escalated'))
               and ($3::int is null or (select count(*) from comment_fix_requests f where f.order_id = o.id) < $3::int)) as ok
         from orders o where o.id = $1 and o.delivered_at is not null`,
      [orderId, Math.round(days * 86400), typeof max === 'number' ? Math.floor(max) : null],
    )
  ).rows[0];
  return r?.ok ? r.until : null;
}

async function lockOrder(tx: SqlExecutor, orderId: string) {
  return (
    await tx.query<{ buyer_id: string; expert_id: string; status: string; title: string | null }>(
      `select buyer_id, expert_id, status, service_snapshot->>'title' as title from orders where id = $1 for update`,
      [orderId],
    )
  ).rows[0];
}

/** 수강생이 보완을 요청한다. 기타는 글이 필요하다. 선생님에게 알림. */
export async function createFixRequest(
  db: Db,
  buyerId: string,
  orderId: string,
  input: { reasonCode: FixReason; body?: string | undefined; pageNo?: number | undefined },
): Promise<FixRequest> {
  const body = input.body?.trim() || null;
  if (input.reasonCode === 'other' && !body) throw new ApiError(400, 'validation', '기타를 고르면 내용을 적어 주세요.');
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!o || o.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (!(await fixRequestOpenUntil(tx, orderId))) {
      throw new ApiError(409, 'fix_request.not_allowed', '지금은 보완을 요청할 수 없어요.');
    }
    const hours = await getSetting<number>(tx, 'comment_fix_reply_days');
    const respondBy = typeof hours === 'number' && hours > 0 ? `now() + make_interval(secs => ${Math.round(hours * 86400)})` : 'null';
    const fix = await tx.query<{ id: string }>(
      `insert into comment_fix_requests (order_id, buyer_id, expert_id, reason_code, body, page_no, respond_by)
       values ($1, $2, $3, $4, $5, $6, ${respondBy}) returning id`,
      [orderId, buyerId, o.expert_id, input.reasonCode, body, input.pageNo ?? null],
    );
    // 선생님이 고치는 동안 학생은 지금까지 받은 코멘트를 그대로 본다
    await saveFixSnapshot(tx, orderId, fix.rows[0]!.id);
    await notify(tx, o.expert_id, {
      kind: 'order',
      event: 'fix_requested',
      title: `수강생이 코멘트 보완을 요청했어요 · ${FIX_REASON_LABEL[input.reasonCode]}`,
      body: o.title,
      link: `#/orders/${orderId}`,
    });
  });
  return (await latestFixRequest(db, orderId))!;
}

async function lockWaiting(tx: SqlExecutor, orderId: string, expertId: string) {
  const o = await lockOrder(tx, orderId);
  if (!o || o.expert_id !== expertId) throw new ApiError(404, 'not_found', '주문이 없어요.');
  const f = (
    await tx.query<{ id: string; late: boolean }>(
      `select id, coalesce(respond_by <= now(), false) as late from comment_fix_requests where order_id = $1 and status = 'waiting' for update`,
      [orderId],
    )
  ).rows[0];
  if (!f) throw new ApiError(409, 'fix_request.not_waiting', '답할 보완 요청이 없어요.');
  // 예약 작업이 돌기 전이라도 기한이 지났으면 운영팀 몫이다
  if (f.late) throw new ApiError(409, 'fix_request.expired', '답 기한이 지나 운영팀이 확인하고 있어요.');
  return { order: o, fixId: f.id };
}

/** 보낼 코멘트가 하나도 없으면 막는다(처음 보낼 때 · 고쳐서 다시 보낼 때) */
export async function assertHasComments(tx: SqlExecutor, orderId: string): Promise<void> {
  const { rows } = await tx.query(
    `select 1 from comments c join submissions s on s.id = c.submission_id where s.order_id = $1 and c.deleted_at is null limit 1`,
    [orderId],
  );
  if (!rows.length) throw new ApiError(409, 'review.no_comments', '코멘트를 하나 이상 남긴 뒤 보낼 수 있어요.');
}

/** 선생님: 코멘트를 고친 뒤 다시 보낸다(고치는 것은 요청이 열려 있는 동안 코멘트 API로). */
export async function resendFixRequest(db: Db, expertId: string, orderId: string): Promise<FixRequest> {
  await db.transaction(async (tx) => {
    const { order, fixId } = await lockWaiting(tx, orderId, expertId);
    await assertHasComments(tx, orderId);
    await dropFixSnapshot(tx, orderId);
    await tx.query(`update comment_fix_requests set status = 'resent', resolved_at = now() where id = $1`, [fixId]);
    await notify(tx, order.buyer_id, { kind: 'order', event: 'fix_answered', title: '선생님이 코멘트를 고쳐 다시 보냈어요', body: order.title, link: `#/orders/${orderId}` });
  });
  return (await latestFixRequest(db, orderId))!;
}

/** 선생님: 고치지 않고 답장한다(글 필수). 고치다 만 내용은 버린다. */
export async function replyFixRequest(db: Db, expertId: string, orderId: string, reply: string): Promise<FixRequest> {
  await db.transaction(async (tx) => {
    const { order, fixId } = await lockWaiting(tx, orderId, expertId);
    await restoreFixSnapshot(tx, orderId);
    await tx.query(`update comment_fix_requests set status = 'replied', reply_body = $2, resolved_at = now() where id = $1`, [fixId, reply]);
    await notify(tx, order.buyer_id, { kind: 'order', event: 'fix_answered', title: '선생님이 보완 요청에 답했어요', body: order.title, link: `#/orders/${orderId}` });
  });
  return (await latestFixRequest(db, orderId))!;
}

/** 운영팀으로 넘긴다: 신고 한 줄을 만들고 요청을 escalated로. 자동 확정은 운영팀이 끝낼 때까지 멈춘다. */
async function escalate(tx: SqlExecutor, fixId: string, by: 'buyer' | 'system', note: string | null) {
  const f = (
    await tx.query<{ order_id: string; buyer_id: string; expert_id: string; reason_code: FixReason; body: string | null; reply_body: string | null }>(
      'select order_id, buyer_id, expert_id, reason_code, body, reply_body from comment_fix_requests where id = $1',
      [fixId],
    )
  ).rows[0]!;
  await restoreFixSnapshot(tx, f.order_id);
  const reason = by === 'system' ? '코멘트 보완 요청 · 선생님 답 기한 지남' : '코멘트 보완 요청 · 학생 이견';
  const detail = [
    `사유: ${FIX_REASON_LABEL[f.reason_code]}`,
    f.body ? `학생 글: ${f.body}` : null,
    f.reply_body ? `선생님 답: ${f.reply_body}` : null,
    note ? `학생 이견: ${note}` : null,
  ]
    .filter(Boolean)
    .join('\n');
  const report = (
    await tx.query<{ id: string }>(
      // 학생이 먼저 문제를 신고해 처리 전이면 그 신고에 내용을 덧붙인다(처리 전인 신고는 주문마다 하나)
      `insert into reports (reporter_id, target_type, target_id, reason, detail) values ($1, 'order', $2, $3, $4)
       on conflict (reporter_id, target_type, target_id) where status in ('open', 'reviewing')
       do update set detail = concat_ws(E'\\n', reports.detail, excluded.reason, excluded.detail) returning id`,
      [f.buyer_id, f.order_id, reason, detail],
    )
  ).rows[0]!;
  await tx.query(
    `update comment_fix_requests set status = 'escalated', escalated_at = now(), escalated_by = $2, escalation_note = $3, report_id = $4
      where id = $1`,
    [fixId, by, note, report.id],
  );
  const link = `#/orders/${f.order_id}`;
  await notify(tx, f.buyer_id, { kind: 'order', title: '보완 요청을 운영팀이 확인하고 있어요', link });
  await notify(tx, f.expert_id, { kind: 'order', title: '보완 요청이 운영팀으로 넘어갔어요', link });
}

/** 수강생: 선생님 답 · 다시 보낸 코멘트에 동의하지 않으면 운영팀에 넘긴다. 답 기한이 지났는데 아직 기다리는 중이어도 된다. */
export async function escalateFixRequest(db: Db, buyerId: string, orderId: string, note?: string): Promise<FixRequest> {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!o || o.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (o.status !== 'feedback_completed') throw new ApiError(409, 'fix_request.not_allowed', '확정 전인 주문만 운영팀에 넘길 수 있어요.');
    const f = (
      await tx.query<{ id: string; ok: boolean }>(
        `select id, (status in ('resent', 'replied') or (status = 'waiting' and respond_by <= now())) as ok
           from comment_fix_requests where order_id = $1 order by created_at desc, id desc limit 1 for update`,
        [orderId],
      )
    ).rows[0];
    if (!f?.ok) throw new ApiError(409, 'fix_request.not_allowed', '선생님 답을 받은 뒤에 운영팀에 넘길 수 있어요.');
    await escalate(tx, f.id, 'buyer', note?.trim() || null);
  });
  return (await latestFixRequest(db, orderId))!;
}

/** 예약 작업: 답 기한이 지난 요청을 운영팀으로 넘긴다. 여러 번 · 동시에 불려도 한 번만. */
export async function escalateOverdueFixRequests(db: Db): Promise<number> {
  const due = await db.query<{ id: string }>(
    `select id from comment_fix_requests where status = 'waiting' and respond_by <= now() order by respond_by limit 50`,
  );
  let n = 0;
  for (const { id } of due.rows) {
    const done = await db.transaction(async (tx) => {
      const still = (
        await tx.query<{ ok: boolean }>(
          `select (status = 'waiting' and respond_by <= now()) as ok from comment_fix_requests where id = $1 for update`,
          [id],
        )
      ).rows[0]?.ok;
      if (!still) return false;
      await escalate(tx, id, 'system', null);
      return true;
    });
    if (done) n++;
  }
  return n;
}

// ── 관리자 ─────────────────────────────────────────────

export type AdminFixRequest = FixRequest & {
  orderTitle: string | null;
  /** 학생이 적은 곡 제목(옛 주문은 null) */
  pieceTitle: string | null;
  orderStatus: string;
  buyer: { id: string; displayName: string | null };
  expert: { id: string; displayName: string | null };
  reportId: string | null;
};

export async function listFixRequestsForAdmin(db: SqlExecutor, status?: FixStatus): Promise<AdminFixRequest[]> {
  const { rows } = await db.query<Row & { order_title: string | null; piece_title: string | null; order_status: string; buyer_name: string | null; expert_name: string | null; buyer_id: string; expert_id: string; report_id: string | null }>(
    `select ${cols('f.')}, f.buyer_id, f.expert_id, f.report_id,
            o.service_snapshot->>'title' as order_title, o.status as order_status,
            (select s.piece_title from submissions s where s.order_id = o.id order by s.seq desc limit 1) as piece_title,
            b.display_name as buyer_name, e.display_name as expert_name
       from comment_fix_requests f join orders o on o.id = f.order_id
       join users b on b.id = f.buyer_id join users e on e.id = f.expert_id
      ${status ? 'where f.status = $1' : ''}
      order by f.created_at desc, f.id desc limit 200`,
    status ? [status] : [],
  );
  return rows.map((r) => ({
    ...toFix(r),
    orderTitle: r.order_title,
    pieceTitle: r.piece_title,
    orderStatus: r.order_status,
    buyer: { id: r.buyer_id, displayName: r.buyer_name },
    expert: { id: r.expert_id, displayName: r.expert_name },
    reportId: r.report_id,
  }));
}

/** 관리자가 처리를 마친다(어느 상태든 closed로). 연결된 신고도 해결로. 자동 확정은 이때부터 다시 센다. */
export async function closeFixRequest(db: Db, adminId: string, id: string, note: string): Promise<void> {
  await db.transaction(async (tx) => {
    const f = (
      await tx.query<{ status: FixStatus; report_id: string | null; order_id: string }>('select status, report_id, order_id from comment_fix_requests where id = $1 for update', [id])
    ).rows[0];
    if (!f) throw new ApiError(404, 'not_found', '보완 요청이 없어요.');
    if (f.status === 'closed') throw new ApiError(409, 'fix_request.closed', '이미 처리를 마친 요청이에요.');
    await restoreFixSnapshot(tx, f.order_id);
    await tx.query(
      `update comment_fix_requests set status = 'closed', closed_by = $2, closed_note = $3, resolved_at = now() where id = $1`,
      [id, adminId, note],
    );
    if (f.report_id) {
      // 운영팀으로 넘어온 분쟁이 같이 닫힌다: 신고 화면에서 닫을 때처럼 학생에게 결과를 알린다
      const r = (
        await tx.query<{ reporter_id: string; target_id: string }>(
          `update reports set status = 'resolved', resolved_by = $2, resolved_at = now(), resolution_note = $3, resolution_action = '조치 완료'
            where id = $1 and status in ('open', 'reviewing') returning reporter_id, target_id`,
          [f.report_id, adminId, note],
        )
      ).rows[0];
      if (r) await notify(tx, r.reporter_id, { kind: 'notice', title: '알려 주신 주문 문제를 확인했어요', body: note, link: `#/orders/${r.target_id}` });
    }
    await audit(tx, { actorId: adminId, action: 'fix_request.close', targetType: 'comment_fix_request', targetId: id, detail: { note, before: f.status } });
  });
}
