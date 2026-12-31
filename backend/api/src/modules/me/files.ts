// 마이 페이지 — 내 파일(목록 · 삭제).
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import type { FileStorage } from '../../lib/storage.js';
import type { OrderStatus } from '../orders/orderStates.js';

// ── 내 파일 ──────────────────────────────────────────────

export type MyFile = {
  id: string;
  /** 올릴 때의 파일 이름. 예전에 올린 것은 null */
  fileName: string | null;
  fileType: string;
  mimeType: string;
  fileSize: number;
  status: string;
  uploadedAt: string | null;
  expiresAt: string | null;
  order: { id: string; title: string; status: OrderStatus } | null;
  /** 진행 중인 주문에 낸 파일은 지울 수 없다 */
  deletable: boolean;
};

/** 낸 파일을 지워도 되는 주문(결제 전이거나 끝난 주문) */
const done = (s: OrderStatus | null) => s === null || ['pending_payment', 'completed', 'cancelled', 'refunded'].includes(s);

/** 내가 제출용으로 올린 파일(연주 · 악보). 지운 것 · 올리다 만 것은 빼고 최신 먼저. */
export async function listMyFiles(db: SqlExecutor, userId: string): Promise<MyFile[]> {
  const { rows } = await db.query<{
    id: string;
    file_name: string | null;
    file_type: string;
    mime_type: string;
    file_size: string;
    status: string;
    uploaded_at: string | null;
    expires_at: string | null;
    order_id: string | null;
    title: string | null;
    order_status: OrderStatus | null;
  }>(
    `select m.id, m.file_name, m.file_type, m.mime_type, m.file_size::text, m.status, m.uploaded_at::text, m.expires_at::text,
            o.id as order_id, o.service_snapshot->>'title' as title, o.status as order_status
       from media_files m
       left join lateral (
         select s.order_id from submissions s where s.media_file_id = m.id or s.score_file_id = m.id
          order by s.created_at desc limit 1) s on true
       left join orders o on o.id = s.order_id
      where m.owner_id = $1 and m.purpose = 'submission' and m.status in ('uploaded', 'expired')
      order by m.created_at desc limit 200`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    fileType: r.file_type,
    mimeType: r.mime_type,
    fileSize: Number(r.file_size),
    status: r.status,
    uploadedAt: r.uploaded_at,
    expiresAt: r.expires_at,
    order: r.order_id ? { id: r.order_id, title: r.title ?? '', status: r.order_status! } : null,
    deletable: done(r.order_status),
  }));
}

/** 내 파일을 지운다. 진행 중인 주문의 파일은 막는다. 저장소에서 못 지우면 delete_failed로 두고 정리 작업이 다시 한다. */
export async function deleteMyFile(db: Db, storage: FileStorage | undefined, userId: string, fileId: string) {
  const f = (await listMyFiles(db, userId)).find((x) => x.id === fileId);
  if (!f) throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (!f.deletable) throw new ApiError(409, 'media.in_use', '진행 중인 주문에 낸 파일이라 지금은 지울 수 없어요.');
  // 결제 전 신청에 낸 파일도 지울 수 있다. 지우는 사이에 결제되지 않게 주문을 잠그고 다시 본 뒤 만료로 바꾼다(결제 직전 확인이 막는다)
  const path = await db.transaction(async (tx) => {
    if (f.order) {
      const o = (await tx.query<{ status: OrderStatus }>('select status from orders where id = $1 for update', [f.order.id])).rows[0];
      if (o && !done(o.status)) throw new ApiError(409, 'media.in_use', '진행 중인 주문에 낸 파일이라 지금은 지울 수 없어요.');
    }
    return (
      await tx.query<{ storage_path: string }>(`update media_files set status = 'expired' where id = $1 returning storage_path`, [fileId])
    ).rows[0]!.storage_path;
  });
  try {
    if (!storage) throw new Error('storage unavailable');
    await storage.delete(path);
    await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [fileId]);
    return { status: 'deleted' as const };
  } catch (err) {
    await db.query(
      `update media_files set status = 'delete_failed', delete_attempts = delete_attempts + 1, last_delete_error = $2 where id = $1`,
      [fileId, err instanceof Error ? err.message.slice(0, 500) : 'error'],
    );
    return { status: 'delete_failed' as const };
  }
}
