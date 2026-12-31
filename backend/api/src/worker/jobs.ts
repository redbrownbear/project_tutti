import type { Db } from '../lib/db/types.js';
import { getSetting } from '../lib/settings.js';
import { orderKindSql } from '../lib/sql.js';
import { notify } from '../modules/notifications/notify.js';
import { retentionDays } from '../modules/uploads/service.js';
import { repriceForLength } from '../modules/submissions/service.js';
import type { ServiceSnapshot } from '../modules/orders/service.js';

/** 처리기가 바깥에서 받는 것. 실제로는 GCS + ffmpeg/YuNet, 테스트는 가짜. */
export type WorkerDeps = {
  db: Db;
  /** 원본을 ffmpeg가 읽을 주소(긴 수명의 Signed URL) */
  inputUrl(storagePath: string): Promise<string>;
  /** 처리한 파일을 저장소에 올린다 */
  upload(localFile: string, storagePath: string, contentType: string): Promise<number>;
  delete(storagePath: string): Promise<void>;
  blur(
    input: string,
    output: string,
    onProgress: (ratio: number) => void,
  ): Promise<{ width: number; height: number; durationMs: number | null }>;
  /** 영상 압축(짧은 변 maxShort 안으로) */
  compress(
    input: string,
    output: string,
    maxShort: number,
    onProgress: (ratio: number) => void,
  ): Promise<{ width: number; height: number; durationMs: number | null }>;
  tmpFile(): string;
  removeTmp(file: string): Promise<void>;
};

const MAX_ATTEMPTS = 3;
// 이보다 오래 running이면 처리기가 죽은 것으로 보고 다시 가져간다(90분 영상도 넉넉히)
const STALE_HOURS = 6;

type JobRow = {
  id: string;
  kind: 'face_blur' | 'compress';
  media_id: string;
  attempts: number;
  owner_id: string;
  storage_path: string;
  purpose: string;
  file_size: string | number;
};

/** 대기 중인 작업 하나를 가져가 처리한다. 가져갈 것이 없으면 false. */
export async function processNextJob(deps: WorkerDeps): Promise<boolean> {
  const { db } = deps;
  const job = await db.transaction(async (tx) => {
    const row = (
      await tx.query<JobRow>(
        `select j.id, j.kind, j.media_id, j.attempts, m.owner_id, m.storage_path, m.purpose, m.file_size
           from media_jobs j join media_files m on m.id = j.media_id
          where (j.status = 'queued' or (j.status = 'running' and j.started_at < now() - make_interval(hours => $1)))
            and ((j.kind = 'face_blur' and m.status = 'processing') or (j.kind = 'compress' and m.status = 'uploaded'))
          order by j.created_at
          limit 1
          for update of j skip locked`,
        [STALE_HOURS],
      )
    ).rows[0];
    if (!row) return null;
    await tx.query(
      `update media_jobs set status = 'running', started_at = now(), attempts = attempts + 1, progress = 0 where id = $1`,
      [row.id],
    );
    return { ...row, attempts: row.attempts + 1 };
  });
  if (!job) return false;
  if (job.kind === 'compress') {
    await compressJob(deps, job);
    return true;
  }

  const out = deps.tmpFile();
  try {
    let last = 0;
    const result = await deps.blur(await deps.inputUrl(job.storage_path), out, (ratio) => {
      if (ratio - last < 0.02) return;
      last = ratio;
      void db.query(`update media_jobs set progress = $2 where id = $1`, [job.id, ratio]).catch(() => {});
    });
    const maxSec = await getSetting<number>(db, 'media_max_duration_sec');
    if (typeof maxSec === 'number' && result.durationMs !== null && result.durationMs > maxSec * 1000) {
      await fail(deps, job, `${Math.floor(maxSec / 60)}분이 넘는 영상이에요.`, true);
      return true;
    }
    const newPath = job.storage_path.replace(/\.[a-z0-9]+$/i, '') + '-face.mp4';
    const size = await deps.upload(out, newPath, 'video/mp4');
    const days = await retentionDays(db, job.purpose);
    await db.transaction(async (tx) => {
      await tx.query(
        `update media_files
            set status = 'uploaded', uploaded_at = now(), storage_path = $2, mime_type = 'video/mp4', file_size = $3,
                width = $4, height = $5, duration_ms = coalesce($6, duration_ms),
                expires_at = case when $7::int is null then null else now() + make_interval(days => $7::int) end,
                updated_at = now()
          where id = $1`,
        [job.media_id, newPath, size, result.width, result.height, result.durationMs, days],
      );
      await tx.query(`update media_jobs set status = 'done', progress = 1, finished_at = now(), last_error = null where id = $1`, [job.id]);
      await notify(tx, job.owner_id, {
        kind: 'notice',
        title: '얼굴 가리기가 끝났어요',
        body: '확인하고 제출해 주세요.',
        link: '#/orders',
      });
    });
    // 얼굴이 보이는 원본은 바로 지운다. 실패하면 다음 파일 정리 작업이 이어받도록 남기지 않고 다시 시도만 한다
    await deps.delete(job.storage_path).catch((err) => console.error('original delete failed', job.storage_path, err));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('face blur failed', job.media_id, message);
    await fail(deps, job, message.slice(0, 1000), job.attempts >= MAX_ATTEMPTS);
  } finally {
    await deps.removeTmp(out).catch(() => {});
  }
  return true;
}

/**
 * 압축: 더 작아졌을 때만 원본을 바꾸고 원본은 지운다. 실패해도 원본을 그대로 쓰면 되므로 학생에게 알리지 않는다.
 * 처리하는 동안에도 파일은 그대로 쓸 수 있다(제출 · 재생).
 */
async function compressJob(deps: WorkerDeps, job: JobRow) {
  const { db } = deps;
  const out = deps.tmpFile();
  try {
    const maxShort = await getSetting<number>(db, 'video_compress_max_short_px');
    if (typeof maxShort !== 'number' || maxShort <= 0) {
      await db.query(`update media_jobs set status = 'done', finished_at = now(), last_error = '정책값 없음(압축 안 함)' where id = $1`, [job.id]);
      return;
    }
    let last = 0;
    const result = await deps.compress(await deps.inputUrl(job.storage_path), out, maxShort, (ratio) => {
      if (ratio - last < 0.02) return;
      last = ratio;
      void db.query(`update media_jobs set progress = $2 where id = $1`, [job.id, ratio]).catch(() => {});
    });
    await syncMeasuredDuration(db, job.media_id, result.durationMs);
    const newPath = job.storage_path.replace(/\.[a-z0-9]+$/i, '') + '-c.mp4';
    const size = await deps.upload(out, newPath, 'video/mp4');
    if (size >= Number(job.file_size)) {
      // 더 작아지지 않았다: 원본을 그대로 쓴다
      await deps.delete(newPath).catch(() => {});
      await db.query(`update media_jobs set status = 'done', progress = 1, finished_at = now(), last_error = '원본이 더 작음' where id = $1`, [job.id]);
      return;
    }
    const swapped = await db.transaction(async (tx) => {
      // 그사이 파일이 지워졌거나 바뀌었으면 손대지 않는다
      const r = await tx.query(
        `update media_files
            set storage_path = $2, mime_type = 'video/mp4', file_size = $3, width = $4, height = $5,
                duration_ms = coalesce($6, duration_ms), updated_at = now()
          where id = $1 and status = 'uploaded' and storage_path = $7
         returning id`,
        [job.media_id, newPath, size, result.width, result.height, result.durationMs, job.storage_path],
      );
      await tx.query(`update media_jobs set status = 'done', progress = 1, finished_at = now(), last_error = null where id = $1`, [job.id]);
      return r.rows.length > 0;
    });
    await deps.delete(swapped ? job.storage_path : newPath).catch((err) => console.error('compress cleanup failed', err));
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
    console.error('compress failed', job.media_id, message);
    const final = job.attempts >= MAX_ATTEMPTS;
    await db.query(`update media_jobs set status = $3, last_error = $2, finished_at = case when $3 = 'failed' then now() end where id = $1`, [
      job.id,
      message,
      final ? 'failed' : 'queued',
    ]);
  } finally {
    await deps.removeTmp(out).catch(() => {});
  }
}

async function fail(deps: WorkerDeps, job: JobRow, message: string, final: boolean) {
  const { db } = deps;
  if (!final) {
    await db.query(`update media_jobs set status = 'queued', last_error = $2 where id = $1`, [job.id, message]);
    return;
  }
  await db.transaction(async (tx) => {
    await tx.query(`update media_jobs set status = 'failed', last_error = $2, finished_at = now() where id = $1`, [job.id, message]);
    await tx.query(`update media_files set status = 'process_failed', updated_at = now() where id = $1`, [job.media_id]);
    await notify(tx, job.owner_id, {
      kind: 'notice',
      title: '얼굴 가리기를 하지 못했어요',
      body: '영상을 다시 올려 주세요. 얼굴 가리기 없이 올릴 수도 있어요.',
      link: '#/orders',
    });
  });
  // 처리하지 못한 원본은 남겨 둘 이유가 없다
  await deps.delete(job.storage_path).catch(() => {});
}

/** 대기 작업이 없을 때까지 처리한다. */
export async function drainJobs(deps: WorkerDeps, maxJobs = 20): Promise<number> {
  let n = 0;
  while (n < maxJobs && (await processNextJob(deps))) n++;
  return n;
}

/**
 * 서버가 잰 실제 길이로 바꾼다(QA H-5: 결제 금액을 브라우저가 보낸 길이로 정하던 것).
 * 아직 결제 전인 코멘트 주문에 낸 파일이면 금액도 실제 길이로 다시 정한다.
 */
export async function syncMeasuredDuration(db: Db, mediaId: string, measuredMs: number | null) {
  if (measuredMs === null || !(measuredMs > 0)) return;
  await db.transaction(async (tx) => {
    const r = await tx.query(
      `update media_files set duration_ms = $2 where id = $1 and (duration_ms is null or abs(duration_ms - $2) > 2000) returning id`,
      [mediaId, measuredMs],
    );
    if (!r.rows.length) return;
    const order = (
      await tx.query<{ id: string; snapshot: ServiceSnapshot }>(
        `select o.id, o.service_snapshot as snapshot from submissions s join orders o on o.id = s.order_id
          where s.media_file_id = $1 and o.status = 'pending_payment'
            and ${orderKindSql('o.')} = 'crit'
          for update of o`,
        [mediaId],
      )
    ).rows[0];
    if (order) await repriceForLength(tx, order.id, order.snapshot, measuredMs / 1000);
  });
}
