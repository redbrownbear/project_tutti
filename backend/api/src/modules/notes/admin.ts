// 악보 마켓 관리자 — 심사 목록 · 승인/반려 · 심사용 페이지 보기.
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import type { FileStorage } from '../../lib/storage.js';
import { notify } from '../notifications/notify.js';
import { DOWNLOAD_URL_TTL_SEC } from '../uploads/service.js';
import { SELECT, getNote, makeNotePreview, toNote } from './service.js';
import type { CommentNote, NoteStatus, Row } from './service.js';

export type AdminNote = CommentNote & { salesCount: number; salesKrw: number };
/** 팔린 것으로 세는 주문: 결제됐고 환불 · 취소되지 않음 */
const SOLD = `paid_at is not null and status not in ('cancelled', 'refund_requested', 'refunded')`;

/** 상태별 악보와 팔린 수 · 금액 */
export async function listNotesForAdmin(db: SqlExecutor, status: NoteStatus): Promise<AdminNote[]> {
  const notes = (await db.query<Row>(`${SELECT} where n.status = $1 order by n.updated_at limit 200`, [status])).rows.map(toNote);
  const sales = new Map(
    (
      await db.query<{ id: string; n: number; krw: string }>(
        `select note_id::text as id, count(*)::int as n, sum(amount_krw)::text as krw from orders where note_id = any($1::uuid[]) and ${SOLD} group by note_id`,
        [notes.map((n) => n.id)],
      )
    ).rows.map((r) => [r.id, r]),
  );
  return notes.map((n) => ({ ...n, salesCount: sales.get(n.id)?.n ?? 0, salesKrw: Number(sales.get(n.id)?.krw ?? 0) }));
}

/** 악보마켓 위 숫자 네 칸 · 탭 개수 */
export async function noteTotals(db: SqlExecutor) {
  const by = (await db.query<{ status: NoteStatus; n: number }>('select status, count(*)::int as n from comment_notes group by status')).rows;
  const s = (await db.query<{ n: number; krw: string }>(`select count(*)::int as n, coalesce(sum(amount_krw), 0)::text as krw from orders where note_id is not null and ${SOLD}`)).rows[0]!;
  return { byStatus: Object.fromEntries(by.map((r) => [r.status, r.n])), salesCount: s.n, salesKrw: Number(s.krw) };
}

/** 관리자 검수: 승인(판매 시작) · 반려(사유) · 판매 중지(사유) · 판매 다시 시작. 감사 로그를 남긴다. */
export async function reviewNote(
  db: Db,
  storage: FileStorage | undefined,
  adminId: string,
  id: string,
  action: 'approve' | 'reject' | 'suspend' | 'resume',
  note?: string,
): Promise<CommentNote> {
  await db.transaction(async (tx) => {
    const cur = (await tx.query<{ status: NoteStatus; expert_id: string; title: string }>('select status, expert_id, title from comment_notes where id = $1 for update', [id])).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '노트가 없어요.');
    const allowed: Record<typeof action, NoteStatus[]> = {
      approve: ['pending'],
      reject: ['pending'],
      suspend: ['on_sale', 'paused'],
      resume: ['suspended'],
    };
    if (!allowed[action].includes(cur.status)) throw new ApiError(409, 'note.invalid_state', '지금 상태에서는 할 수 없어요.');
    const to: NoteStatus = action === 'approve' || action === 'resume' ? 'on_sale' : action === 'reject' ? 'rejected' : 'suspended';
    // 자격이 해제된 선생님의 악보는 다시 팔지 않는다
    if (action === 'resume' && !(await tx.query(`select 1 from expert_profiles where user_id = $1 and status = 'approved'`, [cur.expert_id])).rows.length) {
      throw new ApiError(409, 'expert.not_approved', '승인된 선생님의 악보만 다시 판매할 수 있어요.');
    }
    // 맛보기 이미지를 만들기 전에 판매 신청한 노트는 승인할 때 만든다(맛보기 없이 판매되지 않게)
    if (action === 'approve') {
      const has = (await tx.query<{ preview_file_id: string | null }>('select preview_file_id from comment_notes where id = $1', [id])).rows[0]!;
      if (!has.preview_file_id) {
        const preview = await makeNotePreview(tx, storage, id);
        await tx.query('update comment_notes set preview_file_id = $2, preview_pages = $3 where id = $1', [id, preview.fileId, [preview.pageNo]]);
      }
    }
    await tx.query(
      `update comment_notes set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() where id = $1`,
      [id, to, note ?? null, adminId],
    );
    await audit(tx, { actorId: adminId, action: `note.${action}`, targetType: 'comment_note', targetId: id, detail: { note: note ?? null } });
    // 올린 선생님에게 검수 결과를 알린다(반려 · 중단은 사유를 함께)
    await notify(tx, cur.expert_id, {
      kind: 'notice',
      title: { approve: '악보가 검수를 통과해 판매를 시작했어요', reject: '악보가 반려됐어요. 사유를 확인하고 다시 신청해 주세요', suspend: '운영팀이 악보 판매를 중단했어요', resume: '악보 판매를 다시 시작했어요' }[action],
      body: action === 'approve' || !note ? cur.title : `${cur.title} · ${note}`,
      link: `#/pro/notes/${id}`,
    });
  });
  return (await getNote(db, id))!;
}

/** 관리자 검수용: 모든 쪽을 잠금 없이 보기 주소와 함께 돌려준다(검수 화면 전용). 사기 전 사람에게 보이는 맛보기 이미지도 같이. */
export async function adminNotePages(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  id: string,
): Promise<{ note: CommentNote; pages: { pageNo: number; preview: boolean; url: string | null }[]; previewUrl: string | null } | null> {
  const note = await getNote(db, id);
  if (!note) return null;
  const rows = (
    await db.query<{ page_no: number; storage_path: string; status: string }>(
      `select p.page_no, m.storage_path, m.status from comment_note_pages p join media_files m on m.id = p.file_id
        where p.note_id = $1 order by p.page_no`,
      [id],
    )
  ).rows;
  const pages = await Promise.all(
    rows.map(async (r) => ({
      pageNo: r.page_no,
      preview: note.previewPages.includes(r.page_no),
      url: storage && r.status === 'uploaded' ? await storage.createDownloadUrl(r.storage_path, { expiresInSec: DOWNLOAD_URL_TTL_SEC }) : null,
    })),
  );
  const pv = (
    await db.query<{ storage_path: string }>(
      `select m.storage_path from comment_notes n join media_files m on m.id = n.preview_file_id where n.id = $1 and m.status = 'uploaded'`,
      [id],
    )
  ).rows[0];
  const previewUrl = storage && pv ? await storage.createDownloadUrl(pv.storage_path, { expiresInSec: DOWNLOAD_URL_TTL_SEC }) : null;
  return { note, pages, previewUrl };
}

export type NotePurchase = { orderId: string; buyerName: string | null; amountKrw: number; paidAt: string | null; status: string; agreedAt: string | null };

/** 악보마켓 상세 '최근 구매'(어드민 v8): 결제된 구매 최근 50건 */
export async function recentNotePurchases(db: SqlExecutor, noteId: string): Promise<NotePurchase[]> {
  const { rows } = await db.query<{ id: string; buyer_name: string | null; amount_krw: number; paid_at: string | null; status: string; agreed_at: string | null }>(
    `select o.id, u.display_name as buyer_name, o.amount_krw::int as amount_krw, o.paid_at::text as paid_at, o.status,
            o.note_agreed_at::text as agreed_at
       from orders o join users u on u.id = o.buyer_id
      where o.note_id = $1 and o.paid_at is not null
      order by o.paid_at desc limit 50`,
    [noteId],
  );
  return rows.map((r) => ({ orderId: r.id, buyerName: r.buyer_name, amountKrw: r.amount_krw, paidAt: r.paid_at, status: r.status, agreedAt: r.agreed_at }));
}
