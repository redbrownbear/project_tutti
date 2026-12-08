import { randomUUID } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import type { FileStorage } from '../../lib/storage.js';

export const FILE_TYPES = ['audio', 'video', 'image', 'document', 'other'] as const;
export type FileType = (typeof FILE_TYPES)[number];

/** 지금 받는 파일 용도. 증빙 · 프로필 사진은 그 화면을 만들 때 더한다. */
export const UPLOAD_PURPOSES = ['submission', 'voice_feedback', 'feedback_page', 'note_page', 'verification'] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/** 파일 유형별 상한(app_settings `upload_limits`). 값은 정책이 정해지면 운영 설정으로 넣는다(기획서 19장 9번). */
export type UploadLimit = { maxBytes: number; mimeTypes: string[]; extensions: string[] };
export type UploadLimits = Partial<Record<FileType, UploadLimit>>;

// Signed URL 수명. 정책이 아니라 보안 설정이라 코드에 둔다 — 짧을수록 새어 나간 주소의 위험이 작다
export const UPLOAD_URL_TTL_SEC = 15 * 60;
export const DOWNLOAD_URL_TTL_SEC = 5 * 60;
// 올리기 주소를 받고 완료하지 않은 것이 한 시간에 이만큼 넘으면 막는다(남용 방지)
const MAX_PENDING_PER_HOUR = 30;

export type MediaFile = {
  id: string;
  purpose: string;
  fileType: FileType;
  mimeType: string;
  fileSize: number;
  status: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  uploadedAt: string | null;
  expiresAt: string | null;
};

type MediaRow = {
  id: string;
  owner_id: string;
  purpose: string;
  storage_path: string;
  file_type: FileType;
  mime_type: string;
  file_size: string;
  status: string;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  uploaded_at: string | null;
  expires_at: string | null;
};

const MEDIA_COLUMNS = `id, owner_id, purpose, storage_path, file_type, mime_type, file_size::text, status,
  duration_ms, width, height, uploaded_at::text, expires_at::text`;

export function toMedia(r: MediaRow): MediaFile {
  return {
    id: r.id,
    purpose: r.purpose,
    fileType: r.file_type,
    mimeType: r.mime_type,
    fileSize: Number(r.file_size),
    status: r.status,
    durationMs: r.duration_ms,
    width: r.width,
    height: r.height,
    uploadedAt: r.uploaded_at,
    expiresAt: r.expires_at,
  };
}

function requireStorage(storage: FileStorage | undefined): FileStorage {
  if (!storage) throw new ApiError(503, 'storage.unavailable', '파일 저장소가 아직 준비되지 않았어요.');
  return storage;
}

function extensionOf(fileName: string): string | null {
  const m = /\.([a-z0-9]{1,10})$/i.exec(fileName.trim());
  return m?.[1] ? m[1].toLowerCase() : null;
}

/** MIME과 확장자가 모두 그 유형의 허용 목록에 있어야 한다. 음성 피드백은 오디오만. */
function classify(
  limits: UploadLimits,
  purpose: UploadPurpose,
  mimeType: string,
  ext: string,
): { fileType: FileType; limit: UploadLimit } {
  const mime = mimeType.toLowerCase();
  for (const fileType of FILE_TYPES) {
    const limit = limits[fileType];
    if (!limit) continue;
    if (!limit.mimeTypes.map((m) => m.toLowerCase()).includes(mime)) continue;
    if (!limit.extensions.map((e) => e.toLowerCase()).includes(ext)) continue;
    if (purpose === 'voice_feedback' && fileType !== 'audio') break;
    if ((purpose === 'feedback_page' || purpose === 'note_page') && fileType !== 'image') break;
    if (purpose === 'verification' && fileType !== 'image' && fileType !== 'document') break;
    return { fileType, limit };
  }
  throw new ApiError(400, 'upload.unsupported_type', '올릴 수 없는 파일 형식이에요.');
}

async function retentionDays(db: SqlExecutor, purpose: string): Promise<number | null> {
  // 제출 파일은 기획서 5장의 보관 일수, 음성 피드백 보관 기간은 미정(19장 5번) — 정해지기 전에는 만료하지 않는다
  // 필기 피드백 이미지 보관 기간도 미정(시안: 확정 뒤 1년) — 정해지기 전에는 만료하지 않는다
  const key =
    purpose === 'voice_feedback'
      ? 'voice_feedback_retention_days'
      : purpose === 'feedback_page'
        ? 'feedback_page_retention_days'
        : purpose === 'note_page'
          ? 'note_page_retention_days' // 판매 중인 노트는 지우면 안 된다 — 값을 두지 않는다
          : purpose === 'verification'
            ? 'verification_retention_days' // 경력 서류 보관 기간은 미정 — 정해지기 전에는 만료하지 않는다
            : 'file_retention_days';
  const days = await getSetting<number>(db, key);
  return typeof days === 'number' && days > 0 ? days : null;
}

export async function presignUpload(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  ownerId: string,
  input: { purpose: UploadPurpose; fileName: string; mimeType: string; sizeBytes: number },
) {
  const store = requireStorage(storage);
  const limits = await getSetting<UploadLimits>(db, 'upload_limits');
  if (!limits) throw new ApiError(503, 'upload.limits_not_set', '업로드 설정이 아직 없어요. 관리자에게 문의해 주세요.');
  const ext = extensionOf(input.fileName);
  if (!ext) throw new ApiError(400, 'upload.unsupported_type', '파일 확장자가 필요해요.');
  const { fileType, limit } = classify(limits, input.purpose, input.mimeType, ext);
  if (input.sizeBytes > limit.maxBytes) {
    throw new ApiError(400, 'upload.too_large', `파일이 너무 커요(최대 ${Math.floor(limit.maxBytes / 1024 / 1024)}MB).`);
  }
  const pending = (
    await db.query<{ n: number }>(
      `select count(*)::int as n from media_files
        where owner_id = $1 and status = 'pending_upload' and created_at > now() - interval '1 hour'`,
      [ownerId],
    )
  ).rows[0]!.n;
  if (pending >= MAX_PENDING_PER_HOUR) {
    throw new ApiError(429, 'upload.too_many', '잠시 후 다시 올려 주세요.');
  }

  const id = randomUUID();
  const storagePath = `uploads/${ownerId}/${id}.${ext}`;
  const mimeType = input.mimeType.toLowerCase();
  await db.query(
    `insert into media_files (id, owner_id, purpose, storage_path, file_type, mime_type, file_size)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, ownerId, input.purpose, storagePath, fileType, mimeType, input.sizeBytes],
  );
  const { url, headers } = await store.createUploadUrl(storagePath, {
    contentType: mimeType,
    maxBytes: limit.maxBytes,
    expiresInSec: UPLOAD_URL_TTL_SEC,
  });
  return {
    mediaId: id,
    fileType,
    upload: { method: 'PUT', url, headers, expiresInSec: UPLOAD_URL_TTL_SEC },
  };
}

/** 올리기가 끝났다고 알리면 저장소의 실제 객체를 확인하고 보관 기간을 정한다. */
export async function completeUpload(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  ownerId: string,
  input: { mediaId: string; durationMs?: number | undefined; width?: number | undefined; height?: number | undefined },
): Promise<MediaFile> {
  const store = requireStorage(storage);
  const row = (
    await db.query<MediaRow>(`select ${MEDIA_COLUMNS} from media_files where id = $1 and owner_id = $2`, [
      input.mediaId,
      ownerId,
    ])
  ).rows[0];
  if (!row) throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (row.status !== 'pending_upload') {
    if (row.status === 'uploaded') return toMedia(row);
    throw new ApiError(409, 'upload.invalid_state', '이미 처리된 파일이에요.');
  }

  const object = await store.stat(row.storage_path);
  if (!object) throw new ApiError(409, 'upload.missing', '파일이 아직 올라가지 않았어요.');
  const limits = (await getSetting<UploadLimits>(db, 'upload_limits')) ?? {};
  const maxBytes = limits[row.file_type]?.maxBytes ?? Number(row.file_size);
  const typeOk = (object.contentType ?? '').toLowerCase() === row.mime_type;
  if (object.size > maxBytes || object.size === 0 || !typeOk) {
    // 선언과 다른 파일은 지우고 다시 올리게 한다
    await store.delete(row.storage_path);
    await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [row.id]);
    throw new ApiError(400, 'upload.invalid_file', '올린 파일이 신청한 형식 · 크기와 달라요. 다시 올려 주세요.');
  }

  const days = await retentionDays(db, row.purpose);
  const updated = (
    await db.query<MediaRow>(
      `update media_files
          set status = 'uploaded', uploaded_at = now(), file_size = $2,
              expires_at = case when $3::int is null then null else now() + make_interval(days => $3::int) end,
              duration_ms = $4, width = $5, height = $6
        where id = $1
       returning ${MEDIA_COLUMNS}`,
      [row.id, object.size, days, input.durationMs ?? null, input.width ?? null, input.height ?? null],
    )
  ).rows[0]!;
  return toMedia(updated);
}

/**
 * 파일 보기 주소. 올린 사람, 그리고 이 파일이 붙은 주문의 구매자 · 전문가만 받는다.
 * 만료된 파일은 원본이 아직 지워지지 않았어도 410으로 막는다.
 */
export async function mediaAccess(db: SqlExecutor, storage: FileStorage | undefined, userId: string, mediaId: string) {
  const store = requireStorage(storage);
  const row = (
    await db.query<MediaRow & { allowed: boolean; expired: boolean }>(
      `select ${MEDIA_COLUMNS},
              (m.owner_id = $2
               or exists (select 1 from submissions s join orders o on o.id = s.order_id
                           where m.id in (s.media_file_id, s.score_file_id) and $2 in (o.buyer_id, o.expert_id))
               or exists (select 1 from comments c join submissions s on s.id = c.submission_id
                            join orders o on o.id = s.order_id
                           where m.id in (c.voice_file_id, c.attachment_file_id) and c.deleted_at is null
                             -- 수강생은 피드백이 도착한 뒤에만(작성 중인 임시 저장은 선생님만)
                             and (o.expert_id = $2 or (o.buyer_id = $2 and o.delivered_at is not null)))
               -- 추가 질문 답변 이미지: 그 주문의 수강생
               or exists (select 1 from order_questions q join orders o on o.id = q.order_id
                           where q.answer_file_id = m.id and o.buyer_id = $2)
               -- 코멘트 노트 쪽: 판매 중 노트의 맛보기 쪽, 또는 산 사람
               or exists (select 1 from comment_note_pages p join comment_notes n on n.id = p.note_id
                           where p.file_id = m.id
                             and ((n.status = 'on_sale' and p.page_no = any(n.preview_pages))
                                  or exists (select 1 from orders o where o.note_id = n.id and o.buyer_id = $2
                                               and o.status in ('paid', 'completed'))))) as allowed,
              (m.expires_at is not null and m.expires_at <= now()) as expired
         from media_files m where m.id = $1`,
      [mediaId, userId],
    )
  ).rows[0];
  if (!row || !row.allowed) throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (row.status === 'pending_upload') throw new ApiError(409, 'upload.invalid_state', '아직 올리는 중인 파일이에요.');
  if (row.status !== 'uploaded' || row.expired) {
    throw new ApiError(410, 'media.expired', '보관 기간이 지나 더는 볼 수 없는 파일이에요.');
  }
  const url = await store.createDownloadUrl(row.storage_path, { expiresInSec: DOWNLOAD_URL_TTL_SEC });
  return { media: toMedia(row), url, expiresInSec: DOWNLOAD_URL_TTL_SEC };
}
