// 코멘트 노트(악보 마켓) — 선생님이 만들고 고치고 판매 신청하는 쪽. 판매 · 구매는 sales.ts, 심사는 admin.ts, 목록 정렬은 market.ts.
import { randomUUID } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { buildNotePreview } from '../../lib/images.js';
import { getSetting } from '../../lib/settings.js';
import type { FileStorage } from '../../lib/storage.js';
import { requireStorage } from '../uploads/service.js';
import { publicNameSql } from '../experts/publicName.js';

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
  /** 맛보기로 쓰는 쪽(첫 쪽 하나). 그 쪽도 위쪽 구절만 선명하고 나머지는 모자이크다 */
  previewPages: number[];
  /** 맛보기 구절: 1~N마디(4 · 6 · 8) */
  previewBars: PreviewBars;
  /** 맛보기 이미지가 만들어졌는지(판매 신청 때 만든다) */
  hasPreview: boolean;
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

export const PREVIEW_BARS = [4, 6, 8] as const;
export type PreviewBars = (typeof PREVIEW_BARS)[number];

/** 쪽: 볼 수 있으면 mediaId(보기 주소는 /media/:id/access), 아니면 잠김 — 화면은 모자이크로 그린다 */
export type NotePage = { pageNo: number; locked: boolean; mediaId: string | null; preview: boolean };

export type Row = {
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
  preview_bars: PreviewBars;
  preview_file_id: string | null;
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

export const SELECT = `
  select n.id, n.expert_id, ${publicNameSql('ep')} as display_name, n.category_id, c.slug as category_slug, c.name as category_name,
         n.title, n.composer, n.description, n.price_krw, n.preview_pages, n.preview_bars, n.preview_file_id,
         (select count(*)::int from comment_note_pages p where p.note_id = n.id) as page_count,
         n.kind, n.copyright_confirmed, n.copyright_basis, n.status, n.review_note, n.tagline, n.includes, n.created_at::text
    from comment_notes n
    join users u on u.id = n.expert_id
    left join expert_profiles ep on ep.user_id = n.expert_id
    join categories c on c.id = n.category_id`;

export function toNote(r: Row): CommentNote {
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
    previewBars: r.preview_bars,
    hasPreview: r.preview_file_id !== null,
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

export async function getNote(db: SqlExecutor, id: string): Promise<CommentNote | null> {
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
  previewBars?: PreviewBars | undefined;
  copyrightConfirmed?: boolean | undefined;
  kind?: NoteKind | undefined;
};

/** 올리기 화면 안내용 가격 정책(범위 · 단위). 검사는 checkPrice가 저장할 때 다시 한다 */
export async function notePricePolicy(db: SqlExecutor): Promise<{ priceRange: { min: number; max: number } | null; priceUnitKrw: number | null }> {
  const range =
    (await getSetting<{ min: number; max: number }>(db, 'note_price_range')) ??
    (await getSetting<{ min: number; max: number }>(db, 'service_price_range'));
  const unit = await getSetting<number>(db, 'note_price_unit_krw');
  return { priceRange: range ?? null, priceUnitKrw: typeof unit === 'number' && unit > 0 ? unit : null };
}

async function checkPrice(db: SqlExecutor, price: number) {
  // 노트 범위가 없으면 상품 공통 범위(service_price_range)를 쓴다(QA H-2: 1천만 원 노트)
  const range =
    (await getSetting<{ min: number; max: number }>(db, 'note_price_range')) ??
    (await getSetting<{ min: number; max: number }>(db, 'service_price_range'));
  if (!(price > 0)) throw new ApiError(400, 'validation', '악보 가격은 0원보다 커야 해요.');
  if (range && (price < range.min || price > range.max)) {
    throw new ApiError(400, 'validation', `악보 가격은 ${range.min.toLocaleString()}~${range.max.toLocaleString()}원이에요.`);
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
        `insert into comment_notes (expert_id, category_id, title, composer, description, price_krw, preview_pages, copyright_confirmed, kind, copyright_basis, preview_bars)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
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
          input.previewBars ?? 8,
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

/**
 * 노트를 고친다. 임시 저장 · 반려 상태에서는 전부, 판매 중 · 판매 멈춤에서는 가격만(새 주문부터 적용 — 주문은 결제 때 값을 따로 적어 둔다).
 * 곡 · 쪽 · 맛보기를 바꾸려면 검수를 다시 받아야 하므로 판매 중에는 받지 않는다.
 */
export async function updateNote(db: Db, expertId: string, id: string, input: NoteInput): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    const cur = await lockOwn(tx, expertId, id, false);
    const editable = cur.status === 'draft' || cur.status === 'rejected';
    const selling = cur.status === 'on_sale' || cur.status === 'paused';
    const priceOnly = Object.entries(input).every(([k, v]) => v === undefined || k === 'priceKrw');
    if (!editable && !(selling && priceOnly)) {
      throw new ApiError(
        409,
        'note.not_editable',
        selling ? '판매 중인 악보는 가격만 바꿀 수 있어요.' : '임시 저장이나 반려된 노트만 고칠 수 있어요.',
      );
    }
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
          preview_bars = coalesce($10, preview_bars),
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
        input.previewBars ?? null,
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

/** 구절(1~N마디)별로 첫 쪽을 위에서 얼마나 선명하게 둘지. 정책값 note_preview_clear_ratio, 없으면 시안 값 */
async function clearRatio(db: SqlExecutor, bars: PreviewBars): Promise<number> {
  const table = await getSetting<Record<string, number>>(db, 'note_preview_clear_ratio');
  const v = table?.[String(bars)];
  return typeof v === 'number' && v > 0 && v < 1 ? v : { 4: 0.3, 6: 0.36, 8: 0.42 }[bars];
}

/**
 * 맛보기 이미지를 만들어 저장소에 넣고 파일 id를 돌려준다. 첫 쪽의 위쪽(고른 구절)만 선명하고 나머지는 모자이크.
 * 사기 전 화면에는 이 이미지만 나간다 — 원본 쪽은 구매자 · 올린 선생님 · 관리자만 본다.
 */
export async function makeNotePreview(db: SqlExecutor, storage: FileStorage | undefined, id: string): Promise<{ fileId: string; pageNo: number }> {
  const store = requireStorage(storage);
  const first = (
    await db.query<{ page_no: number; storage_path: string; owner_id: string; preview_bars: PreviewBars }>(
      `select p.page_no, m.storage_path, m.owner_id, n.preview_bars
         from comment_note_pages p join media_files m on m.id = p.file_id join comment_notes n on n.id = p.note_id
        where p.note_id = $1 order by p.page_no limit 1`,
      [id],
    )
  ).rows[0];
  if (!first) throw new ApiError(400, 'note.no_pages', '쪽 이미지를 한 장 이상 올려 주세요.');
  let made;
  try {
    made = await buildNotePreview(await store.read(first.storage_path), await clearRatio(db, first.preview_bars));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'note.preview_failed', '첫 쪽으로 맛보기를 만들지 못했어요. 첫 쪽 이미지를 다시 올려 주세요.');
  }
  const fileId = randomUUID();
  const path = `notes/${id}/preview-${fileId}.jpg`;
  await store.write(path, made.data, 'image/jpeg');
  await db.query(
    `insert into media_files (id, owner_id, purpose, storage_path, file_type, mime_type, file_size, status, uploaded_at, width, height)
     values ($1, $2, 'note_preview', $3, 'image', 'image/jpeg', $4, 'uploaded', now(), $5, $6)`,
    [fileId, first.owner_id, path, made.data.length, made.width, made.height],
  );
  return { fileId, pageNo: first.page_no };
}

/** 예전 맛보기 이미지를 지운다(다시 만들었을 때). 저장소에서 못 지워도 기록은 지움으로 남긴다 */
export async function dropNotePreview(db: SqlExecutor, storage: FileStorage | undefined, fileId: string | null) {
  if (!fileId) return;
  const row = (await db.query<{ storage_path: string }>(`select storage_path from media_files where id = $1 and purpose = 'note_preview'`, [fileId])).rows[0];
  if (!row) return;
  await storage?.delete(row.storage_path).catch(() => {});
  await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [fileId]);
}

/** 검수 요청. 저작권 확인 · 쪽 1개 이상 · 가격 범위를 보고, 첫 쪽으로 맛보기 이미지를 만든다. */
export async function submitNote(db: Db, storage: FileStorage | undefined, expertId: string, id: string): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    await lockOwn(tx, expertId, id);
    const n = (await getNote(tx, id))!;
    if (!n.copyrightConfirmed) throw new ApiError(400, 'note.copyright_required', '저작권 확인에 동의해 주세요.');
    if (n.pageCount === 0) throw new ApiError(400, 'note.no_pages', '쪽 이미지를 한 장 이상 올려 주세요.');
    await checkPrice(tx, n.priceKrw);
    const old = (await tx.query<{ preview_file_id: string | null }>('select preview_file_id from comment_notes where id = $1', [id])).rows[0]!.preview_file_id;
    const preview = await makeNotePreview(tx, storage, id);
    // 쪽이 바뀌었을 수 있으니 묶어 둔 PDF는 비운다(다음에 받을 때 다시 만든다)
    await tx.query(`update media_files set status = 'deleted', deleted_at = now() where id = (select pdf_file_id from comment_notes where id = $1)`, [id]);
    await tx.query(`update comment_notes set status = 'pending', review_note = null, preview_file_id = $2, preview_pages = $3, pdf_file_id = null where id = $1`, [
      id,
      preview.fileId,
      [preview.pageNo],
    ]);
    await dropNotePreview(tx, storage, old);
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

/** 내 노트(상품 관리 › 악보마켓). 판매 건수(결제된 구매)를 같이 준다. */
export async function listMyNotes(db: SqlExecutor, expertId: string): Promise<(CommentNote & { salesCount: number })[]> {
  const notes = (await db.query<Row>(`${SELECT} where n.expert_id = $1 order by n.created_at desc`, [expertId])).rows.map(toNote);
  const sold = new Map(
    (
      await db.query<{ note_id: string; n: number }>(
        `select note_id, count(*)::int as n from orders
          where expert_id = $1 and note_id is not null and status in ('paid', 'completed') group by note_id`,
        [expertId],
      )
    ).rows.map((r) => [r.note_id, r.n]),
  );
  return notes.map((n) => ({ ...n, salesCount: sold.get(n.id) ?? 0 }));
}
