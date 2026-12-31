// 파일 보기 · 내려받기 주소(권한 · 만료 · 내려받기 횟수)와 내 파일 처리 상태. 올리기는 service.ts.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { SENT_COMMENTS } from '../../lib/sql.js';
import type { FileStorage } from '../../lib/storage.js';
import { notHiddenSql } from '../experts/publicName.js';
import { DOWNLOAD_URL_TTL_SEC, MEDIA_COLUMNS, M_COLUMNS, requireStorage, toMedia } from './service.js';
import type { MediaRow } from './service.js';

/**
 * 파일 보기 주소. 올린 사람, 그리고 이 파일이 붙은 주문의 구매자 · 전문가만 받는다.
 * 만료된 파일은 원본이 아직 지워지지 않았어도 410으로 막는다.
 */
export async function mediaAccess(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  userId: string,
  mediaId: string,
  opts: { download?: boolean } = {},
) {
  const store = requireStorage(storage);
  const row = (
    await db.query<MediaRow & { allowed: boolean; expired: boolean }>(
      `select ${MEDIA_COLUMNS},
              (m.owner_id = $2
               or exists (select 1 from submissions s join orders o on o.id = s.order_id
                           -- 선생님은 수락한 주문의 자료만(수락 전에는 영상 · 악보를 못 본다)
                           where (s.media_file_id = m.id or s.score_file_id = m.id)
                             and (o.buyer_id = $2 or (o.expert_id = $2 and o.review_started_at is not null)))
               or exists (select 1 from comments c join submissions s on s.id = c.submission_id
                            join orders o on o.id = s.order_id
                           where (c.voice_file_id = m.id or c.attachment_file_id = m.id) and c.deleted_at is null
                             and o.expert_id = $2)
               -- 수강생은 피드백이 도착한 뒤에만(작성 중인 임시 저장 · 보완하며 고치는 중인 것은 선생님만)
               or exists (select 1 from ${SENT_COMMENTS} c join submissions s on s.id = c.submission_id
                            join orders o on o.id = s.order_id
                           where (c.voice_file_id = m.id or c.attachment_file_id = m.id)
                             and o.buyer_id = $2 and o.delivered_at is not null)
               -- 레슨 미리 볼 자료: 그 예약의 수강생 · 선생님
               or exists (select 1 from lesson_materials l join orders o on o.id = l.order_id
                           where l.media_file_id = m.id and $2 in (o.buyer_id, o.expert_id))
               -- 추가 질문 답변 이미지: 그 주문의 수강생
               or exists (select 1 from order_questions q join orders o on o.id = q.order_id
                           where q.answer_file_id = m.id and o.buyer_id = $2)
               -- 코멘트 노트 쪽 원본: 산 사람만(올린 선생님은 위의 owner). 사기 전에는 원본을 내보내지 않는다
               or exists (select 1 from comment_note_pages p join orders o on o.note_id = p.note_id
                           where p.file_id = m.id and o.buyer_id = $2 and o.status in ('paid', 'completed'))
               -- 맛보기 이미지(서버가 만든 모자이크본): 판매 중이면 로그인한 누구나
               or exists (select 1 from comment_notes n
                           where n.preview_file_id = m.id and n.status = 'on_sale' and ${notHiddenSql('n.expert_id')})) as allowed,
              (m.expires_at is not null and m.expires_at <= now()) as expired
         from media_files m where m.id = $1`,
      [mediaId, userId],
    )
  ).rows[0];
  if (!row || !row.allowed) throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (row.status === 'pending_upload') throw new ApiError(409, 'upload.invalid_state', '아직 올리는 중인 파일이에요.');
  if (row.status === 'processing') throw new ApiError(409, 'media.processing', '얼굴을 가리는 중이에요. 끝나면 볼 수 있어요.');
  if (row.status === 'process_failed') throw new ApiError(409, 'media.process_failed', '얼굴 가리기에 실패한 파일이에요.');
  if (row.status !== 'uploaded' || row.expired) {
    throw new ApiError(410, 'media.expired', '보관 기간이 지나 더는 볼 수 없는 파일이에요.');
  }
  // 내려받기(2026-12-10 결정: 선생님은 긴 영상을 내려받아 본다)
  const ext = /\.([a-z0-9]+)$/i.exec(row.storage_path)?.[1] ?? 'bin';
  const limit = await downloadLimit(db);
  if (opts.download && limit !== null) {
    const used = await downloadsUsed(db, row.id, userId);
    if (used >= limit) throw downloadLimitError(limit);
  }
  const url = await store.createDownloadUrl(row.storage_path, {
    expiresInSec: DOWNLOAD_URL_TTL_SEC,
    downloadName: opts.download ? `lessonlink-${row.id.slice(0, 8)}.${ext}` : undefined,
  });
  let downloads: DownloadCount;
  if (!opts.download) {
    downloads = { limit, remaining: limit === null ? null : Math.max(0, limit - (await downloadsUsed(db, row.id, userId))) };
  } else {
    // 주소를 만든 뒤에 센다. 동시에 여러 번 눌러도 상한을 넘지 않게 조건부로 한 번에 올린다
    const counted = (
      await db.query<{ count: number }>(
        `insert into media_downloads (media_id, user_id, count) values ($1, $2, 1)
         on conflict (media_id, user_id) do update set count = media_downloads.count + 1, last_at = now()
           where $3::int is null or media_downloads.count < $3::int
         returning count`,
        [row.id, userId, limit],
      )
    ).rows[0];
    if (!counted) throw downloadLimitError(limit ?? 0);
    downloads = { limit, remaining: limit === null ? null : Math.max(0, limit - counted.count) };
  }
  return { media: toMedia(row), url, expiresInSec: DOWNLOAD_URL_TTL_SEC, downloads };
}

/**
 * 원본 내려받기 횟수(2026-12-10 회의: 약 5번). 파일 · 사람마다 센다. 화면 안 재생은 세지 않는다.
 * limit · remaining이 null이면 제한이 없다(정책값 media_download_limit가 없거나 0 이하).
 */
export type DownloadCount = { limit: number | null; remaining: number | null };

async function downloadLimit(db: SqlExecutor): Promise<number | null> {
  const v = await getSetting<number>(db, 'media_download_limit');
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

async function downloadsUsed(db: SqlExecutor, mediaId: string, userId: string): Promise<number> {
  const r = await db.query<{ count: number }>(`select count from media_downloads where media_id = $1 and user_id = $2`, [mediaId, userId]);
  return r.rows[0]?.count ?? 0;
}

const downloadLimitError = (limit: number) =>
  new ApiError(409, 'media.download_limit', `원본은 ${limit}번까지 내려받을 수 있어요. 화면에서 재생해서 볼 수는 있어요.`);

/** 올린 사람이 자기 파일 상태(처리 중 · 진행률)를 본다. 얼굴 모자이크가 끝났는지 확인할 때 쓴다. */
export async function ownMediaStatus(db: SqlExecutor, ownerId: string, mediaId: string) {
  const row = (
    await db.query<MediaRow & { progress: number | null; job_error: string | null }>(
      `select ${M_COLUMNS}, j.progress, j.last_error as job_error
         from media_files m left join media_jobs j on j.media_id = m.id and j.kind = 'face_blur'
        where m.id = $1 and m.owner_id = $2`,
      [mediaId, ownerId],
    )
  ).rows[0];
  if (!row) throw new ApiError(404, 'not_found', '파일이 없어요.');
  return { media: toMedia(row), progress: row.status === 'processing' ? (row.progress ?? 0) : null };
}

/** 아직 어디에도 내지 않은 내 제출용 영상(얼굴 모자이크 처리 중이거나 끝난 것). 제출 화면을 다시 열었을 때 이어 쓴다. */
export async function listPendingSubmissionMedia(db: SqlExecutor, ownerId: string) {
  const { rows } = await db.query<MediaRow & { progress: number | null }>(
    `select ${M_COLUMNS}, j.progress
       from media_files m left join media_jobs j on j.media_id = m.id and j.kind = 'face_blur'
      where m.owner_id = $1 and m.purpose = 'submission' and m.face_blur
        and m.status in ('processing', 'process_failed', 'uploaded')
        and m.created_at > now() - interval '7 days'
        and not exists (select 1 from submissions s where s.media_file_id = m.id)
      order by m.created_at desc limit 10`,
    [ownerId],
  );
  return rows.map((r) => ({ media: toMedia(r), progress: r.status === 'processing' ? (r.progress ?? 0) : null }));
}
