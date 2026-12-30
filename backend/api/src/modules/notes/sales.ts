// 악보 마켓 판매 쪽 — 판매 중 목록 · 상세 · 구매 · 구매한 노트(수강생). 목록 정렬 · 문구는 market.ts.
import { assertTradeOpen } from '../../lib/trade.js';
import { assertCustomerInfo } from '../me/customer.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { notHiddenSql } from '../experts/publicName.js';
import { getOrderRow } from '../orders/service.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { Order, ServiceSnapshot } from '../orders/service.js';
import { SELECT, getNote, toNote } from './service.js';
import type { CommentNote, NoteKind, NotePage, Row } from './service.js';

/** 판매 중인 노트(선생님 · 분야로 거르기). 판매 중이 아니면 상세도 보이지 않는다. */
export async function listNotesOnSale(
  db: SqlExecutor,
  f: { categoryId?: string | undefined; expertId?: string | undefined; kind?: NoteKind | undefined },
): Promise<CommentNote[]> {
  const params: unknown[] = [];
  const where = [`n.status = 'on_sale'`, `u.status = 'active'`, notHiddenSql('n.expert_id')];
  if (f.kind) {
    params.push(f.kind);
    where.push(`n.kind = $${params.length}`);
  }
  if (f.categoryId) {
    params.push(f.categoryId);
    where.push(`(n.category_id = $${params.length} or c.parent_id = $${params.length})`);
  }
  if (f.expertId) {
    params.push(f.expertId);
    where.push(`n.expert_id = $${params.length}`);
  }
  return (await db.query<Row>(`${SELECT} where ${where.join(' and ')} order by n.created_at desc limit 100`, params)).rows.map(
    toNote,
  );
}

/** 판매 중이고 선생님이 노출 중지되지 않은 노트인지 */
async function onSale(db: SqlExecutor, id: string): Promise<boolean> {
  return (await db.query(`select 1 from comment_notes n where n.id = $1 and n.status = 'on_sale' and ${notHiddenSql('n.expert_id')}`, [id])).rows.length > 0;
}

export async function getNoteOnSale(db: SqlExecutor, id: string): Promise<CommentNote | null> {
  return (await onSale(db, id)) ? getNote(db, id) : null;
}

/** 이 사용자가 노트를 샀는지(결제가 끝난 주문이 있는지). */
async function purchased(db: SqlExecutor, userId: string, noteId: string): Promise<boolean> {
  const r = await db.query(
    `select 1 from orders where note_id = $1 and buyer_id = $2 and status in ('paid', 'completed') limit 1`,
    [noteId, userId],
  );
  return r.rows.length > 0;
}

/**
 * 쪽 목록. 선생님 본인 · 구매자는 모든 쪽의 원본.
 * 그 밖에는(판매 중일 때) 맛보기 쪽 하나만 열리고, 그것도 원본이 아니라 서버가 만든 맛보기 이미지(위쪽 구절만 선명 · 나머지 모자이크)다.
 */
export async function notePagesFor(db: SqlExecutor, userId: string, id: string): Promise<{ note: CommentNote; purchased: boolean; pages: NotePage[] } | null> {
  const note = await getNote(db, id);
  if (!note) return null;
  const isOwner = note.expertId === userId;
  const bought = !isOwner && (await purchased(db, userId, id));
  if (!isOwner && !bought && !(await onSale(db, id))) return null;
  const rows = (
    await db.query<{ page_no: number; file_id: string }>(
      'select page_no, file_id from comment_note_pages where note_id = $1 order by page_no',
      [id],
    )
  ).rows;
  const full = isOwner || bought;
  const previewFileId = full
    ? null
    : ((await db.query<{ preview_file_id: string | null }>('select preview_file_id from comment_notes where id = $1', [id])).rows[0]?.preview_file_id ?? null);
  return {
    note,
    purchased: bought,
    pages: rows.map((r) => {
      const preview = note.previewPages.includes(r.page_no);
      if (full) return { pageNo: r.page_no, preview, locked: false, mediaId: r.file_id };
      const open = preview && previewFileId !== null;
      return { pageNo: r.page_no, preview, locked: !open, mediaId: open ? previewFileId : null };
    }),
  };
}

/**
 * 노트를 산다 → 결제 대기 주문. 결제가 끝나면 바로 모든 쪽이 열린다.
 * 구매 창의 안내(개인 연습용 · 구매 후 환불)에 동의해야 하고, 동의한 시각을 주문에 남긴다.
 */
export async function purchaseNote(db: Db, buyerId: string, id: string, input: { agreed: boolean }): Promise<Order> {
  const orderId = await db.transaction(async (tx) => {
    await assertTradeOpen(tx);
    await assertCustomerInfo(tx, buyerId);
    if (input.agreed !== true) throw new ApiError(400, 'note.agree_required', '구매 안내에 동의해 주세요.');
    const n = (await tx.query<Row>(`${SELECT} where n.id = $1 for update of n`, [id])).rows[0];
    if (!n || !(await onSale(tx, id))) throw new ApiError(404, 'not_found', '판매 중인 노트가 아니에요.');
    if (n.expert_id === buyerId) throw new ApiError(400, 'order.own_service', '내 노트는 살 수 없어요.');
    if (await purchased(tx, buyerId, id)) throw new ApiError(409, 'note.already_purchased', '이미 산 노트예요.');
    const note = toNote(n);
    const pending = (
      await tx.query<{ id: string; amount_krw: string }>(
        `select id, amount_krw::text from orders where note_id = $1 and buyer_id = $2 and status = 'pending_payment' limit 1`,
        [id, buyerId],
      )
    ).rows[0];
    // 결제창을 다시 열 때 주문이 늘지 않게. 그 사이 값이 바뀌었으면 예전 주문은 닫고 지금 값으로 새로
    if (pending && Number(pending.amount_krw) === note.priceKrw) {
      await tx.query('update orders set note_agreed_at = now() where id = $1', [pending.id]);
      return pending.id;
    }
    if (pending) await transitionOrder(tx, pending.id, 'cancelled', { actor: 'system', userId: null, reason: '노트 가격 변경' });
    const snapshot: ServiceSnapshot = {
      serviceId: null,
      noteId: id,
      kind: 'note',
      title: note.title,
      description: note.composer,
      mediaType: 'image',
      priceKrw: note.priceKrw,
      category: note.category,
      expertDisplayName: note.expertDisplayName,
    };
    const row = (
      await tx.query<{ id: string }>(
        `insert into orders (buyer_id, expert_id, note_id, service_snapshot, amount_krw, note_agreed_at)
         values ($1, $2, $3, $4, $5, now()) returning id`,
        [buyerId, note.expertId, id, JSON.stringify(snapshot), note.priceKrw],
      )
    ).rows[0]!;
    await tx.query(
      `insert into order_status_history (order_id, from_status, to_status, actor_id) values ($1, null, 'pending_payment', $2)`,
      [row.id, buyerId],
    );
    return row.id;
  });
  return (await getOrderRow(db, orderId))!;
}

/** 산 노트에 붙는 구매 정보(내가 산 악보 목록 · 상세의 '○월 ○일에 샀어요') */
export type NotePurchaseInfo = { orderId: string; paidAt: string | null; amountKrw: number; /** PDF를 처음 내려받은 시각(없으면 아직 안 받음) */ downloadedAt: string | null };

/** 내가 산 노트(최근에 산 것부터). 판매가 멈춘 노트도 산 사람에게는 남는다. */
export async function listPurchasedNotes(db: SqlExecutor, buyerId: string): Promise<(CommentNote & { purchase: NotePurchaseInfo })[]> {
  const orders = (
    await db.query<{ id: string; note_id: string; paid_at: string | null; amount_krw: number; downloaded_at: string | null }>(
      `select distinct on (note_id) id, note_id, paid_at::text as paid_at, amount_krw::int as amount_krw, note_downloaded_at::text as downloaded_at
         from orders where buyer_id = $1 and note_id is not null and status in ('paid', 'completed')
        order by note_id, paid_at desc nulls last`,
      [buyerId],
    )
  ).rows;
  if (!orders.length) return [];
  const notes = (await db.query<Row>(`${SELECT} where n.id = any($1::uuid[])`, [orders.map((o) => o.note_id)])).rows.map(toNote);
  const byNote = new Map(orders.map((o) => [o.note_id, o]));
  return notes
    .map((n) => {
      const o = byNote.get(n.id)!;
      return { ...n, purchase: { orderId: o.id, paidAt: o.paid_at, amountKrw: o.amount_krw, downloadedAt: o.downloaded_at } };
    })
    .sort((a, b) => (b.purchase.paidAt ?? '').localeCompare(a.purchase.paidAt ?? ''));
}

// 관리자 검수 ------------------------------------------------------------
