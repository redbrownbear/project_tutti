import { randomUUID } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { inspectImage } from '../../lib/images.js';
import { getSetting } from '../../lib/settings.js';
import { faceBlurAuto } from '../../lib/faceBlur.js';
import type { FileStorage } from '../../lib/storage.js';

export const FILE_TYPES = ['audio', 'video', 'image', 'document', 'other'] as const;
export type FileType = (typeof FILE_TYPES)[number];

/** 지금 받는 파일 용도. 증빙 · 프로필 사진은 그 화면을 만들 때 더한다. */
export const UPLOAD_PURPOSES = ['submission', 'voice_feedback', 'feedback_page', 'note_page', 'verification', 'lesson_material', 'profile'] as const;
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

export type MediaRow = {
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

export const MEDIA_COLUMNS = `id, owner_id, purpose, storage_path, file_type, mime_type, file_size::text, status,
  duration_ms, width, height, uploaded_at::text, expires_at::text, face_blur`;

// 다른 표와 이을 때(별칭 m)
export const M_COLUMNS = `m.id, m.owner_id, m.purpose, m.storage_path, m.file_type, m.mime_type, m.file_size::text, m.status,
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

export function requireStorage(storage: FileStorage | undefined): FileStorage {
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
/**
 * 올리기 화면이 파일 고르기 창에 쓸 형식(유형별 MIME · 확장자). 받는 형식은 설정값 `upload_limits`라서 화면에 적어 두지 않고 여기서 알려 준다.
 * 설정이 아직 없으면 빈 값(화면은 종류만으로 거른다).
 */
export async function uploadTypes(db: SqlExecutor): Promise<Partial<Record<FileType, Pick<UploadLimit, 'mimeTypes' | 'extensions'>>>> {
  const limits = (await getSetting<UploadLimits>(db, 'upload_limits')) ?? {};
  const out: Partial<Record<FileType, Pick<UploadLimit, 'mimeTypes' | 'extensions'>>> = {};
  for (const t of FILE_TYPES) {
    const l = limits[t];
    if (l) out[t] = { mimeTypes: l.mimeTypes, extensions: l.extensions };
  }
  return out;
}

function allowedTypesFor(purpose: UploadPurpose): FileType[] {
  if (purpose === 'voice_feedback') return ['audio'];
  if (purpose === 'feedback_page' || purpose === 'note_page') return ['image'];
  if (purpose === 'verification') return ['image', 'document'];
  if (purpose === 'profile') return ['image'];
  return [...FILE_TYPES];
}

export async function retentionDays(db: SqlExecutor, purpose: string): Promise<number | null> {
  // 프로필 사진은 선생님이 바꾸거나 탈퇴할 때까지 둔다
  // 서버가 만든 악보 맛보기 이미지 · 묶은 PDF는 노트와 함께 둔다
  if (purpose === 'profile' || purpose === 'note_preview' || purpose === 'note_pdf') return null;
  // 제출 파일은 기획서 5장의 보관 일수, 음성 피드백 보관 기간은 미정(19장 5번) — 정해지기 전에는 만료하지 않는다
  // 필기 피드백 이미지 보관 기간도 미정(시안: 확정 뒤 1년) — 정해지기 전에는 만료하지 않는다
  const key =
    purpose === 'voice_feedback'
      ? 'voice_feedback_retention_days'
      : purpose === 'feedback_page'
        ? 'feedback_page_retention_days'
        : purpose === 'note_page'
          ? 'note_page_retention_days' // 판매 중인 노트는 지우면 안 된다 — 값을 두지 않는다(맛보기 이미지 note_preview도 같다)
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
    pageCount?: number | undefined;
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
  // 자동 모자이크는 켜져 있을 때만 받는다(정책값 face_blur_auto_enabled · DEV는 환경 값). 모르고 얼굴이 그대로 올라가지 않게 조용히 무시하지 않고 막는다
  if (faceBlur && !(await faceBlurAuto(db))) {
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
    `insert into media_files (id, owner_id, purpose, storage_path, file_type, mime_type, file_size, face_blur, file_name, page_count)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, ownerId, input.purpose, storagePath, fileType, mimeType, input.sizeBytes, faceBlur, input.fileName.trim(), input.pageCount ?? null],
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

  // 악보마켓 쪽은 내용까지 본다: 이름 · 형식 표시만 이미지인 파일을 거르고, 서버가 맛보기를 만들 수 있는 형식만 받는다
  let size: { width: number; height: number } | null = null;
  if (row.purpose === 'note_page') {
    size = await inspectImage(await store.read(row.storage_path));
    if (!size) {
      await store.delete(row.storage_path);
      await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [row.id]);
      throw new ApiError(400, 'upload.not_image', '이미지로 읽을 수 없는 파일이에요. JPG · PNG 이미지로 올려 주세요.');
    }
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
      [row.id, object.size, days, input.durationMs ?? null, size?.width ?? input.width ?? null, size?.height ?? input.height ?? null],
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
