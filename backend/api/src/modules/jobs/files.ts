import type { Db } from '../../lib/db/types.js';
import type { FileStorage } from '../../lib/storage.js';

const BATCH = 100;
/** 이만큼 실패하면 자동 재시도를 멈춘다 — 관리자 화면(파일 삭제 실패)에서 본다 */
export const MAX_DELETE_ATTEMPTS = 5;

export type FileJobResult = { expired: number; deleted: number; deleteFailed: number };

/**
 * 파일 만료 · 실제 삭제(기획서 5장).
 *  1. 보관 기한(expires_at)이 지난 파일을 만료로 표시 — API 접근은 expires_at만으로 이미 막혀 있다
 *  2. 만료 · 삭제 실패 파일의 원본을 저장소에서 지우고 삭제 완료 · 삭제 시각을 남긴다. 실패하면 횟수를 올려 다음에 다시
 * 여러 번 · 동시에 불려도 안전하다(지운 걸 또 지워도 저장소는 오류를 내지 않는다).
 */
export async function runFileJobs(db: Db, storage: FileStorage): Promise<FileJobResult> {
  const expired = await db.query<{ id: string }>(
    `update media_files set status = 'expired'
      where status = 'uploaded' and expires_at is not null and expires_at <= now()
     returning id`,
  );
  const result: FileJobResult = { expired: expired.rows.length, deleted: 0, deleteFailed: 0 };

  const targets = (
    await db.query<{ id: string; storage_path: string }>(
      `select id, storage_path from media_files
        where status in ('expired', 'delete_failed') and delete_attempts < $1
        order by updated_at limit ${BATCH}`,
      [MAX_DELETE_ATTEMPTS],
    )
  ).rows;
  for (const f of targets) {
    try {
      await storage.delete(f.storage_path);
      await db.query(
        `update media_files set status = 'deleted', deleted_at = now(), last_delete_error = null
          where id = $1 and status in ('expired', 'delete_failed')`,
        [f.id],
      );
      result.deleted++;
    } catch (err) {
      await db.query(
        `update media_files set status = 'delete_failed', delete_attempts = delete_attempts + 1, last_delete_error = $2 where id = $1`,
        [f.id, err instanceof Error ? err.message.slice(0, 500) : 'error'],
      );
      result.deleteFailed++;
    }
  }
  return result;
}
