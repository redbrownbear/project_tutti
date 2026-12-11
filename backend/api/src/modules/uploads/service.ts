import { randomUUID } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import type { FileStorage } from '../../lib/storage.js';

export const FILE_TYPES = ['audio', 'video', 'image', 'document', 'other'] as const;
export type FileType = (typeof FILE_TYPES)[number];

/** 지금 받는 파일 용도. 증빙 · 프로필 사진은 그 화면을 만들 때 더한다. */
export const UPLOAD_PURPOSES = ['submission', 'voice_feedback', 'feedback_page', 'note_page', 'verification', 'lesson_material'] as const;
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
  /** 얼굴 모자이크를 골랐는지. 처리 중이면 status가 processing, 실패하면 process_failed */
  faceBlur: boolean;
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
  face_blur: boolean;
};

const MEDIA_COLUMNS = `id, owner_id, purpose, storage_path, file_type, mime_type, file_size::text, status,
  duration_ms, width, height, uploaded_at::text, expires_at::text, face_blur`;

// 다른 표와 이을 때(별칭 m)
const M_COLUMNS = `m.id, m.owner_id, m.purpose, m.storage_path, m.file_type, m.mime_type, m.file_size::text, m.status,
  m.duration_ms, m.width, m.height, m.uploaded_at::text, m.expires_at::text, m.face_blur`;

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
    faceBlur: r.face_blur,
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
): { fileType: FileType; limit: UploadLimit; mime: string } {
  const mime = mimeType.toLowerCase();
  // 브라우저가 형식을 모르면(heic 등) 빈 값이나 octet-stream을 보낸다 — 그때는 확장자로 판단한다
  const unknownMime = mime === '' || mime === 'application/octet-stream';
  const allowed = allowedTypesFor(purpose);
  for (const fileType of FILE_TYPES) {
    const limit = limits[fileType];
    if (!limit || !allowed.includes(fileType)) continue;
    if (!unknownMime && !limit.mimeTypes.map((m) => m.toLowerCase()).includes(mime)) continue;
    if (!limit.extensions.map((e) => e.toLowerCase()).includes(ext)) continue;
    return { fileType, limit, mime: unknownMime ? (EXT_MIME[ext] ?? mime) : mime };
  }
  const exts = allowed.flatMap((t) => limits[t]?.extensions ?? []);
  throw new ApiError(
    400,
    'upload.unsupported_type',
    exts.length
      ? `올릴 수 없는 파일 형식이에요(.${ext}). 올릴 수 있는 형식: ${[...new Set(exts)].join(', ')}`
      : '올릴 수 없는 파일 형식이에요.',
  );
}

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};

/** 용도별로 받는 파일 유형 */
function allowedTypesFor(purpose: UploadPurpose): FileType[] {
  if (purpose === 'voice_feedback') return ['audio'];
  if (purpose === 'feedback_page' || purpose === 'note_page') return ['image'];
  if (purpose === 'verification') return ['image', 'document'];
  return [...FILE_TYPES];
}

export async function retentionDays(db: SqlExecutor, purpose: string): Promise<number | null> {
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

/** 영상 · 녹음 길이 상한(app_settings `media_max_duration_sec`, 2026-12-10 결정 90분). 설정이 없으면 확인하지 않는다. */
async function checkDuration(db: SqlExecutor, fileType: FileType, durationMs: number | undefined) {
  if (durationMs === undefined || (fileType !== 'video' && fileType !== 'audio')) return;
  const maxSec = await getSetting<number>(db, 'media_max_duration_sec');
  if (typeof maxSec === 'number' && maxSec > 0 && durationMs > maxSec * 1000) {
    throw new ApiError(400, 'upload.too_long', `${Math.floor(maxSec / 60)}분이 넘는 파일은 올릴 수 없어요.`);
  }
}

export async function presignUpload(
  db: SqlExecutor,
  storage: FileStorage | undefined,
  ownerId: string,
  input: {
    purpose: UploadPurpose;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    /** 클라이언트가 읽은 길이. 있으면 올리기 전에 길이 상한을 먼저 확인한다 */
    durationMs?: number | undefined;
    /** 얼굴 자동 모자이크(제출용 영상만, 정책값 face_blur_auto_enabled가 켜져 있을 때만). 올리기가 끝나면 서버가 처리한 뒤에 쓸 수 있다 */
    faceBlur?: boolean | undefined;
  },
) {
  const store = requireStorage(storage);
  const limits = await getSetting<UploadLimits>(db, 'upload_limits');
  if (!limits) throw new ApiError(503, 'upload.limits_not_set', '업로드 설정이 아직 없어요. 관리자에게 문의해 주세요.');
  const ext = extensionOf(input.fileName);
  if (!ext) throw new ApiError(400, 'upload.unsupported_type', '파일 확장자가 필요해요.');
  const { fileType, limit, mime: resolvedMime } = classify(limits, input.purpose, input.mimeType, ext);
  if (input.sizeBytes > limit.maxBytes) {
    throw new ApiError(400, 'upload.too_large', `파일이 너무 커요(최대 ${Math.floor(limit.maxBytes / 1024 / 1024)}MB).`);
  }
  await checkDuration(db, fileType, input.durationMs);
  const faceBlur = input.faceBlur === true;
  if (faceBlur && (fileType !== 'video' || input.purpose !== 'submission')) {
    throw new ApiError(400, 'upload.face_blur_unsupported', '얼굴 모자이크는 제출하는 영상에만 쓸 수 있어요.');
  }
  // 2026-12-10 회의: 자동 모자이크는 하지 않는다(정책값이 켜져 있을 때만). 모르고 얼굴이 그대로 올라가지 않게 조용히 무시하지 않고 막는다
  if (faceBlur && (await getSetting<boolean>(db, 'face_blur_auto_enabled')) !== true) {
    throw new ApiError(
      409,
      'upload.face_blur_off',
      '얼굴 자동 모자이크는 지금 쓰지 않아요. 올리기 전에 편집 앱(예: 캡컷)에서 모자이크해 주세요.',
    );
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
  const mimeType = resolvedMime;
  await db.query(
    `insert into media_files (id, owner_id, purpose, storage_path, file_type, mime_type, file_size, face_blur)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, ownerId, input.purpose, storagePath, fileType, mimeType, input.sizeBytes, faceBlur],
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
    if (row.status === 'uploaded' || row.status === 'processing') return toMedia(row);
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

  try {
    await checkDuration(db, row.file_type, input.durationMs);
  } catch (err) {
    await store.delete(row.storage_path);
    await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [row.id]);
    throw err;
  }

  if (row.face_blur) {
    // 원본은 처리기만 읽는다. 처리가 끝나면 모자이크한 파일로 바뀌고 그때부터 보관 기간을 센다
    const processing = (
      await db.query<MediaRow>(
        `update media_files
            set status = 'processing', file_size = $2, duration_ms = $3, width = $4, height = $5
          where id = $1
         returning ${MEDIA_COLUMNS}`,
        [row.id, object.size, input.durationMs ?? null, input.width ?? null, input.height ?? null],
      )
    ).rows[0]!;
    await db.query(
      `insert into media_jobs (media_id, kind) values ($1, 'face_blur') on conflict (media_id, kind) do nothing`,
      [row.id],
    );
    return toMedia(processing);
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
  // 제출 영상은 서버가 뒤에서 압축해 원본을 바꾼다(2026-12-11 사용자 요청, 정책값이 있을 때만). 그동안에도 그대로 쓸 수 있다
  if (row.file_type === 'video' && row.purpose === 'submission') {
    const maxShort = await getSetting<number>(db, 'video_compress_max_short_px');
    if (typeof maxShort === 'number' && maxShort > 0) {
      await db.query(`insert into media_jobs (media_id, kind) values ($1, 'compress') on conflict (media_id, kind) do nothing`, [row.id]);
    }
  }
  return toMedia(updated);
}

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
                           where m.id in (s.media_file_id, s.score_file_id)
                             and (o.buyer_id = $2 or (o.expert_id = $2 and o.review_started_at is not null)))
               or exists (select 1 from comments c join submissions s on s.id = c.submission_id
                            join orders o on o.id = s.order_id
                           where m.id in (c.voice_file_id, c.attachment_file_id) and c.deleted_at is null
                             -- 수강생은 피드백이 도착한 뒤에만(작성 중인 임시 저장은 선생님만)
                             and (o.expert_id = $2 or (o.buyer_id = $2 and o.delivered_at is not null)))
               -- 레슨 미리 볼 자료: 그 예약의 수강생 · 선생님
               or exists (select 1 from lesson_materials l join orders o on o.id = l.order_id
                           where l.media_file_id = m.id and $2 in (o.buyer_id, o.expert_id))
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
