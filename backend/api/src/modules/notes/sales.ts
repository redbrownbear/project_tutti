// 악보 마켓 판매 쪽 — 판매 중 목록 · 상세 · 구매 · 구매한 노트(수강생). 목록 정렬 · 문구는 market.ts.
import { assertTradeOpen } from '../../lib/trade.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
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
  const where = [`n.status = 'on_sale'`, `u.status = 'active'`];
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

export async function getNoteOnSale(db: SqlExecutor, id: string): Promise<CommentNote | null> {
  const n = await getNote(db, id);
  return n && n.status === 'on_sale' ? n : null;
}

/** 이 사용자가 노트를 샀는지(결제가 끝난 주문이 있는지). */
async function purchased(db: SqlExecutor, userId: string, noteId: string): Promise<boolean> {
  const r = await db.query(
    `select 1 from orders where note_id = $1 and buyer_id = $2 and status in ('paid', 'completed') limit 1`,
    [noteId, userId],
  );
  return r.rows.length > 0;
}

/** 쪽 목록. 선생님 본인 · 구매자는 전부, 그 밖에는 판매 중일 때 맛보기 쪽만 열림. */
export async function notePagesFor(db: SqlExecutor, userId: string, id: string): Promise<{ note: CommentNote; purchased: boolean; pages: NotePage[] } | null> {
  const note = await getNote(db, id);
  if (!note) return null;
  const isOwner = note.expertId === userId;
  if (!isOwner && note.status !== 'on_sale' && !(await purchased(db, userId, id))) return null;
  const bought = !isOwner && (await purchased(db, userId, id));
  const rows = (
    await db.query<{ page_no: number; file_id: string }>(
      'select page_no, file_id from comment_note_pages where note_id = $1 order by page_no',
      [id],
    )
  ).rows;
  return {
    note,
    purchased: bought,
    pages: rows.map((r) => {
      const preview = note.previewPages.includes(r.page_no);
      const open = isOwner || bought || preview;
      return { pageNo: r.page_no, preview, locked: !open, mediaId: open ? r.file_id : null };
    }),
  };
}

/** 노트를 산다 → 결제 대기 주문. 결제가 끝나면 바로 모든 쪽이 열린다. */
export async function purchaseNote(db: Db, buyerId: string, id: string): Promise<Order> {
  const orderId = await db.transaction(async (tx) => {
    await assertTradeOpen(tx);
    const n = (await tx.query<Row>(`${SELECT} where n.id = $1 for update of n`, [id])).rows[0];
    if (!n || n.status !== 'on_sale') throw new ApiError(404, 'not_found', '판매 중인 노트가 아니에요.');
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
    if (pending && Number(pending.amount_krw) === note.priceKrw) return pending.id;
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
        `insert into orders (buyer_id, expert_id, note_id, service_snapshot, amount_krw) values ($1, $2, $3, $4, $5) returning id`,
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

/** 내가 산 노트. */
export async function listPurchasedNotes(db: SqlExecutor, buyerId: string): Promise<CommentNote[]> {
  return (
    await db.query<Row>(
      `${SELECT} where n.id in (select note_id from orders where buyer_id = $1 and note_id is not null and status in ('paid', 'completed'))
        order by n.title`,
      [buyerId],
    )
  ).rows.map(toNote);
}

// 관리자 검수 ------------------------------------------------------------
