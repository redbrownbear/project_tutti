import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import type { FileStorage } from '../../lib/storage.js';
import { DOWNLOAD_URL_TTL_SEC } from '../uploads/service.js';
import { getOrderRow } from '../orders/service.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { Order, ServiceSnapshot } from '../orders/service.js';

export type NoteStatus = 'draft' | 'pending' | 'on_sale' | 'paused' | 'rejected' | 'suspended';
/** 악보 종류: 코멘트를 적은 악보 · 편곡 악보 · 작곡 악보(웹 v4 #13) */
export type NoteKind = 'annotated' | 'arrangement' | 'composition';
export const NOTE_KINDS = ['annotated', 'arrangement', 'composition'] as const;
/**
 * 저작권 확인 문구(종류별). 동의하면 이 문구의 근거를 저장한다.
 * 작곡: 직접 만든 곡 / 그 밖: 원곡 저작권자의 허락을 받았거나 저작권이 끝난 곡
 */
const COPYRIGHT_BASIS: Record<NoteKind, 'own_work' | 'licensed_or_expired'> = {
  annotated: 'licensed_or_expired',
  arrangement: 'licensed_or_expired',
  composition: 'own_work',
};

export type CommentNote = {
  id: string;
  expertId: string;
  expertDisplayName: string | null;
  category: { id: string; slug: string; name: string };
  title: string;
  composer: string | null;
  description: string | null;
  priceKrw: number;
  previewPages: number[];
  pageCount: number;
  kind: NoteKind;
  copyrightConfirmed: boolean;
  copyrightBasis: 'own_work' | 'licensed_or_expired' | null;
  status: NoteStatus;
  reviewNote: string | null;
  /** 악보마켓 카드 문구(선생님이 정함) */
  tagline: string | null;
  includes: string[];
  createdAt: string;
};

/** 쪽: 볼 수 있으면 mediaId(보기 주소는 /media/:id/access), 아니면 잠김 — 화면은 모자이크로 그린다 */
export type NotePage = { pageNo: number; locked: boolean; mediaId: string | null; preview: boolean };

type Row = {
  id: string;
  expert_id: string;
  display_name: string | null;
  category_id: string;
  category_slug: string;
  category_name: string;
  title: string;
  composer: string | null;
  description: string | null;
  price_krw: string | number;
  preview_pages: number[];
  page_count: number;
  kind: NoteKind;
  copyright_confirmed: boolean;
  copyright_basis: 'own_work' | 'licensed_or_expired' | null;
  status: NoteStatus;
  review_note: string | null;
  tagline: string | null;
  includes: string[] | null;
  created_at: string;
};

const SELECT = `
  select n.id, n.expert_id, (case when ep.anon_status = 'approved' then left(btrim(u.display_name), 1) || 'OO' else u.display_name end) as display_name, n.category_id, c.slug as category_slug, c.name as category_name,
         n.title, n.composer, n.description, n.price_krw, n.preview_pages,
         (select count(*)::int from comment_note_pages p where p.note_id = n.id) as page_count,
         n.kind, n.copyright_confirmed, n.copyright_basis, n.status, n.review_note, n.tagline, n.includes, n.created_at::text
    from comment_notes n
    join users u on u.id = n.expert_id
    left join expert_profiles ep on ep.user_id = n.expert_id
    join categories c on c.id = n.category_id`;

function toNote(r: Row): CommentNote {
  return {
    id: r.id,
    expertId: r.expert_id,
    expertDisplayName: r.display_name,
    category: { id: r.category_id, slug: r.category_slug, name: r.category_name },
    title: r.title,
    composer: r.composer,
    description: r.description,
    priceKrw: Number(r.price_krw),
    previewPages: r.preview_pages ?? [],
    pageCount: r.page_count,
    kind: r.kind,
    copyrightConfirmed: r.copyright_confirmed,
    copyrightBasis: r.copyright_basis,
    status: r.status,
    reviewNote: r.review_note,
    tagline: r.tagline,
    includes: r.includes ?? [],
    createdAt: r.created_at,
  };
}

async function getNote(db: SqlExecutor, id: string): Promise<CommentNote | null> {
  const row = (await db.query<Row>(`${SELECT} where n.id = $1`, [id])).rows[0];
  return row ? toNote(row) : null;
}

export type NoteInput = {
  categoryId?: string | undefined;
  title?: string | undefined;
  composer?: string | null | undefined;
  description?: string | null | undefined;
  priceKrw?: number | undefined;
  previewPages?: number[] | undefined;
  copyrightConfirmed?: boolean | undefined;
  kind?: NoteKind | undefined;
};

async function checkPrice(db: SqlExecutor, price: number) {
  // 노트 범위가 없으면 상품 공통 범위(service_price_range)를 쓴다(QA H-2: 1천만 원 노트)
  const range =
    (await getSetting<{ min: number; max: number }>(db, 'note_price_range')) ??
    (await getSetting<{ min: number; max: number }>(db, 'service_price_range'));
  if (!(price > 0)) throw new ApiError(400, 'validation', '노트 가격은 0원보다 커야 해요.');
  if (range && (price < range.min || price > range.max)) {
    throw new ApiError(400, 'validation', `노트 가격은 ${range.min.toLocaleString()}~${range.max.toLocaleString()}원이에요.`);
  }
  // 가격 단위(정책값 note_price_unit_krw, 시안 1천 원). 없으면 단위 검사 안 함
  const unit = await getSetting<number>(db, 'note_price_unit_krw');
  if (typeof unit === 'number' && unit > 0 && price % unit !== 0) {
    throw new ApiError(400, 'validation', `악보 가격은 ${unit.toLocaleString()}원 단위로 적어 주세요.`);
  }
}

/** 선생님이 노트를 만든다(임시 저장). 승인된 선생님, 내 전문 분야(열린 분야)에만. */
export async function createNote(
  db: Db,
  expertId: string,
  input: NoteInput & { categoryId: string; title: string; priceKrw: number },
): Promise<CommentNote> {
  const id = await db.transaction(async (tx) => {
    const profile = (await tx.query<{ status: string }>('select status from expert_profiles where user_id = $1', [expertId]))
      .rows[0];
    if (profile?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 노트를 올릴 수 있어요.');
    const cat = await tx.query(
      `select 1 from expert_categories ec join categories c on c.id = ec.category_id
        where ec.expert_id = $1 and c.id = $2 and c.is_active and c.is_open`,
      [expertId, input.categoryId],
    );
    if (!cat.rows.length) throw new ApiError(400, 'validation', '내 전문 분야에만 노트를 올릴 수 있어요.');
    await checkPrice(tx, input.priceKrw);
    return (
      await tx.query<{ id: string }>(
        `insert into comment_notes (expert_id, category_id, title, composer, description, price_krw, preview_pages, copyright_confirmed, kind, copyright_basis)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
        [
          expertId,
          input.categoryId,
          input.title,
          input.composer ?? null,
          input.description ?? null,
          input.priceKrw,
          input.previewPages ?? [],
          input.copyrightConfirmed ?? false,
          input.kind ?? 'annotated',
          input.copyrightConfirmed ? COPYRIGHT_BASIS[input.kind ?? 'annotated'] : null,
        ],
      )
    ).rows[0]!.id;
  });
  return (await getNote(db, id))!;
}

/** 내 노트를 잠그고 가져온다. 고칠 수 있는 상태(임시 저장 · 반려)인지도 본다. */
async function lockOwn(tx: SqlExecutor, expertId: string, id: string, editable = true) {
  const n = (
    await tx.query<{ expert_id: string; status: NoteStatus }>('select expert_id, status from comment_notes where id = $1 for update', [
      id,
    ])
  ).rows[0];
  if (!n || n.expert_id !== expertId) throw new ApiError(404, 'not_found', '노트가 없어요.');
  if (editable && n.status !== 'draft' && n.status !== 'rejected') {
    throw new ApiError(409, 'note.not_editable', '임시 저장이나 반려된 노트만 고칠 수 있어요.');
  }
  return n;
}

export async function updateNote(db: Db, expertId: string, id: string, input: NoteInput): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    await lockOwn(tx, expertId, id);
    if (input.priceKrw !== undefined) await checkPrice(tx, input.priceKrw);
    if (input.kind !== undefined) {
      // 종류가 바뀌면 저작권 확인 문구도 달라지므로 다시 동의받는다
      const cur = (await tx.query<{ kind: NoteKind }>('select kind from comment_notes where id = $1', [id])).rows[0]!;
      if (cur.kind !== input.kind) {
        await tx.query('update comment_notes set kind = $2, copyright_confirmed = false, copyright_basis = null where id = $1', [id, input.kind]);
      }
    }
    await tx.query(
      `update comment_notes set
          title = coalesce($2, title),
          composer = case when $3 then $4 else composer end,
          description = case when $5 then $6 else description end,
          price_krw = coalesce($7, price_krw),
          preview_pages = coalesce($8, preview_pages),
          copyright_confirmed = coalesce($9, copyright_confirmed),
          copyright_basis = case when $9 is null then copyright_basis
                                 when $9 then case kind when 'composition' then 'own_work' else 'licensed_or_expired' end
                                 else null end
        where id = $1`,
      [
        id,
        input.title ?? null,
        input.composer !== undefined,
        input.composer ?? null,
        input.description !== undefined,
        input.description ?? null,
        input.priceKrw ?? null,
        input.previewPages ?? null,
        input.copyrightConfirmed ?? null,
      ],
    );
  });
  return (await getNote(db, id))!;
}

/** 쪽 이미지를 넣거나 바꾼다. 내가 올린 note_page 이미지, 다른 노트에 안 쓴 것. */
export async function setNotePage(db: Db, expertId: string, id: string, pageNo: number, fileId: string): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    await lockOwn(tx, expertId, id);
    const m = (
      await tx.query<{ purpose: string; file_type: string; status: string; used: boolean }>(
        `select purpose, file_type, status,
                exists (select 1 from comment_note_pages p where p.file_id = m.id
                          and not (p.note_id = $3 and p.page_no = $4)) as used
           from media_files m where id = $1 and owner_id = $2`,
        [fileId, expertId, id, pageNo],
      )
    ).rows[0];
    if (!m || m.purpose !== 'note_page' || m.file_type !== 'image') throw new ApiError(404, 'not_found', '노트 이미지가 없어요.');
    if (m.status !== 'uploaded') throw new ApiError(409, 'note.page_not_ready', '올리기가 끝난 이미지만 넣을 수 있어요.');
    if (m.used) throw new ApiError(409, 'note.page_used', '이미 다른 쪽에 넣은 이미지예요.');
    await tx.query(
      `insert into comment_note_pages (note_id, page_no, file_id) values ($1, $2, $3)
       on conflict (note_id, page_no) do update set file_id = excluded.file_id`,
      [id, pageNo, fileId],
    );
  });
  return (await getNote(db, id))!;
}

export async function deleteNotePage(db: Db, expertId: string, id: string, pageNo: number): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    await lockOwn(tx, expertId, id);
    await tx.query('delete from comment_note_pages where note_id = $1 and page_no = $2', [id, pageNo]);
  });
  return (await getNote(db, id))!;
}

/** 검수 요청. 저작권 확인 · 쪽 1개 이상 · 맛보기 쪽은 있는 쪽 중에서 · 가격 범위. */
export async function submitNote(db: Db, expertId: string, id: string): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    await lockOwn(tx, expertId, id);
    const n = (await getNote(tx, id))!;
    if (!n.copyrightConfirmed) throw new ApiError(400, 'note.copyright_required', '저작권 확인에 동의해 주세요.');
    if (n.pageCount === 0) throw new ApiError(400, 'note.no_pages', '쪽 이미지를 한 장 이상 올려 주세요.');
    const pages = (await tx.query<{ page_no: number }>('select page_no from comment_note_pages where note_id = $1', [id])).rows.map(
      (r) => r.page_no,
    );
    if (n.previewPages.some((p) => !pages.includes(p))) {
      throw new ApiError(400, 'note.preview_invalid', '맛보기 쪽은 올린 쪽 중에서 골라 주세요.');
    }
    if (n.previewPages.length >= pages.length) {
      throw new ApiError(400, 'note.preview_invalid', '맛보기는 전체 쪽보다 적어야 해요.');
    }
    await checkPrice(tx, n.priceKrw);
    await tx.query(`update comment_notes set status = 'pending', review_note = null where id = $1`, [id]);
  });
  return (await getNote(db, id))!;
}

/** 선생님이 판매를 잠시 멈추거나 다시 연다. */
export async function setNoteSelling(db: Db, expertId: string, id: string, selling: boolean): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    const n = await lockOwn(tx, expertId, id, false);
    const [from, to] = selling ? ['paused', 'on_sale'] : ['on_sale', 'paused'];
    if (n.status !== from) throw new ApiError(409, 'note.invalid_state', selling ? '멈춘 노트만 다시 열 수 있어요.' : '판매 중인 노트만 멈출 수 있어요.');
    await tx.query('update comment_notes set status = $2 where id = $1', [id, to]);
  });
  return (await getNote(db, id))!;
}

export async function listMyNotes(db: SqlExecutor, expertId: string): Promise<CommentNote[]> {
  return (await db.query<Row>(`${SELECT} where n.expert_id = $1 order by n.created_at desc`, [expertId])).rows.map(toNote);
}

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

export async function listNotesForAdmin(db: SqlExecutor, status: NoteStatus): Promise<CommentNote[]> {
  return (await db.query<Row>(`${SELECT} where n.status = $1 order by n.updated_at limit 200`, [status])).rows.map(toNote);
}

/** 관리자 검수: 승인(판매 시작) · 반려(사유) · 판매 중지(사유). 감사 로그를 남긴다. */
export async function reviewNote(
  db: Db,
  adminId: string,
  id: string,
  action: 'approve' | 'reject' | 'suspend',
  note?: string,
): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    const cur = (await tx.query<{ status: NoteStatus }>('select status from comment_notes where id = $1 for update', [id])).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '노트가 없어요.');
    const allowed: Record<typeof action, NoteStatus[]> = {
      approve: ['pending'],
      reject: ['pending'],
      suspend: ['on_sale', 'paused'],
    };
    if (!allowed[action].includes(cur.status)) throw new ApiError(409, 'note.invalid_state', '지금 상태에서는 할 수 없어요.');
    const to: NoteStatus = action === 'approve' ? 'on_sale' : action === 'reject' ? 'rejected' : 'suspended';
    await tx.query(
      `update comment_notes set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() where id = $1`,
      [id, to, note ?? null, adminId],
    );
    await tx.query(
      `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, 'comment_note', $3, $4)`,
      [adminId, `note.${action}`, id, JSON.stringify({ note: note ?? null })],
    );
  });
  return (await getNote(db, id))!;
}

/** 관리자 검수용: 모든 쪽을 잠금 없이 보기 주소와 함께 돌려준다(검수 화면 전용). */
export async function adminNotePages(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  id: string,
): Promise<{ note: CommentNote; pages: { pageNo: number; preview: boolean; url: string | null }[] } | null> {
  const note = await getNote(db, id);
  if (!note) return null;
  const rows = (
    await db.query<{ page_no: number; storage_path: string; status: string }>(
      `select p.page_no, m.storage_path, m.status from comment_note_pages p join media_files m on m.id = p.file_id
        where p.note_id = $1 order by p.page_no`,
      [id],
    )
  ).rows;
  const pages = [];
  for (const r of rows) {
    const url =
      storage && r.status === 'uploaded'
        ? await storage.createDownloadUrl(r.storage_path, { expiresInSec: DOWNLOAD_URL_TTL_SEC })
        : null;
    pages.push({ pageNo: r.page_no, preview: note.previewPages.includes(r.page_no), url });
  }
  return { note, pages };
}
