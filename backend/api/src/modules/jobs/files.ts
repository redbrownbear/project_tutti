import type { Db } from '../../lib/db/types.js';
import type { FileStorage } from '../../lib/storage.js';
import { getSetting } from '../../lib/settings.js';

const BATCH = 100;
/** 저장소에 한꺼번에 보내는 삭제 요청 수 */
const DELETE_AT_ONCE = 10;
/** 이만큼 실패하면 자동 재시도를 멈춘다 — 관리자 화면(파일 삭제 실패)에서 본다 */
export const MAX_DELETE_ATTEMPTS = 5;

export type FileJobResult = { expired: number; deleted: number; deleteFailed: number };

/**
 * 제출 파일의 보관 기한을 주문 진행에 맞춘다(2026-12-29).
 * 파일은 올릴 때 '올린 날 + 보관 일수'로 기한이 잡히는데, 수락 기한 3일 + 작성 기한 5일(+ 마감 미루기 · 자료 다시 요청)이 그보다 길어
 * 선생님이 코멘트를 쓰기 전에 영상이 지워질 수 있었다. 처리방침도 "주문 완료 후 보관 기간이 지나면 삭제"다.
 *  - 끝난 주문(완료 · 취소 · 환불)의 파일: 기한이 비어 있으면 '주문이 끝난 날 + 보관 일수'로 잡는다.
 *  - 결제 뒤 진행 중인 주문의 파일: 기한을 비워 둔다(끝날 때까지 지우지 않는다). 결제 전 주문은 그대로 '올린 날 + 보관 일수'.
 * 탈퇴로 바로 만료시킨 파일(기한이 이미 있는 끝난 주문)은 건드리지 않는다. 여러 번 돌아도 결과가 같다.
 *
 * 지난 파일 전체가 아니라 손댈 후보(기한이 빈 제출 파일 · 진행 중 주문의 파일)에서만 출발한다 — 파일이 쌓여도 한 번 도는 일이 늘지 않게.
 */
async function alignSubmissionRetention(db: Db): Promise<void> {
  const days = await getSetting<number>(db, 'file_retention_days');
  if (typeof days === 'number' && days > 0) {
    await db.query(
      `update media_files m set expires_at = e.end_at + make_interval(days => $1::int)
         from (select f.id, max(coalesce(o.completed_at, o.refunded_at, o.cancelled_at, o.updated_at)) as end_at
                 from media_files f
                 join submissions s on s.media_file_id = f.id or s.score_file_id = f.id
                 join orders o on o.id = s.order_id
                where f.purpose = 'submission' and f.status = 'uploaded' and f.expires_at is null
                group by f.id
               having bool_and(o.status in ('completed', 'cancelled', 'refunded'))) e
        where m.id = e.id and m.status = 'uploaded' and m.expires_at is null`,
      [Math.floor(days)],
    );
  }
  await db.query(
    `update media_files m set expires_at = null
      where m.status = 'uploaded' and m.expires_at is not null
        and not exists (select 1 from users u where u.id = m.owner_id and u.status = 'deleted')
        and m.id in (select f.id from orders o join submissions s on s.order_id = o.id
                       cross join lateral (values (s.media_file_id), (s.score_file_id)) f(id)
                      where o.status in ('submitted', 'in_review', 'revision_requested', 'feedback_completed', 'refund_requested') and f.id is not null)`,
  );
}

type Target = { id: string; storage_path: string };

/** 원본을 지우고 결과를 묶어서 적는다. 주소(id)별 실패 이유는 관리자 화면에서 본다 */
async function deleteOriginals(db: Db, storage: FileStorage, files: Target[]): Promise<{ deleted: number; failed: number }> {
  const results = await Promise.allSettled(files.map((f) => storage.delete(f.storage_path)));
  const deleted: string[] = [];
  const failed: string[] = [];
  const errors: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') return deleted.push(files[i]!.id);
    failed.push(files[i]!.id);
    errors.push(r.reason instanceof Error ? r.reason.message.slice(0, 500) : 'error');
  });
  if (deleted.length) {
    await db.query(
      `update media_files set status = 'deleted', deleted_at = now(), last_delete_error = null
        where id = any($1::uuid[]) and status in ('expired', 'delete_failed')`,
      [deleted],
    );
  }
  if (failed.length) {
    await db.query(
      `update media_files m set status = 'delete_failed', delete_attempts = m.delete_attempts + 1, last_delete_error = f.error
         from unnest($1::uuid[], $2::text[]) as f(id, error) where m.id = f.id`,
      [failed, errors],
    );
  }
  return { deleted: deleted.length, failed: failed.length };
}

/**
 * 파일 만료 · 실제 삭제(기획서 5장).
 *  0. 제출 파일의 기한을 주문 진행에 맞춘다(위).
 *  1. 보관 기한(expires_at)이 지난 파일을 만료로 표시 — API 접근은 expires_at만으로 이미 막혀 있다
 *  2. 만료 · 삭제 실패 파일의 원본을 저장소에서 지우고 삭제 완료 · 삭제 시각을 남긴다. 실패하면 횟수를 올려 다음에 다시
 * 여러 번 · 동시에 불려도 안전하다(지운 걸 또 지워도 저장소는 오류를 내지 않는다).
 */
export async function runFileJobs(db: Db, storage: FileStorage): Promise<FileJobResult> {
  await alignSubmissionRetention(db);
  const expired = await db.query<{ n: number }>(
    `with gone as (
       update media_files set status = 'expired'
        where status = 'uploaded' and expires_at is not null and expires_at <= now()
       returning 1)
     select count(*)::int as n from gone`,
  );
  const result: FileJobResult = { expired: expired.rows[0]!.n, deleted: 0, deleteFailed: 0 };

  const targets = (
    await db.query<Target>(
      `select id, storage_path from media_files
        where status in ('expired', 'delete_failed') and delete_attempts < $1
        order by updated_at limit ${BATCH}`,
      [MAX_DELETE_ATTEMPTS],
    )
  ).rows;
  for (let i = 0; i < targets.length; i += DELETE_AT_ONCE) {
    const r = await deleteOriginals(db, storage, targets.slice(i, i + DELETE_AT_ONCE));
    result.deleted += r.deleted;
    result.deleteFailed += r.failed;
  }
  return result;
}
