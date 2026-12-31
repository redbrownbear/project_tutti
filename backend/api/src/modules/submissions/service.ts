import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { materialFixStaleSql, transitionOrder } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import type { FileType } from '../uploads/service.js';
import { critPricing, lengthPrice, totalWithLength } from '../orders/critPricing.js';
import type { ServiceSnapshot } from '../orders/service.js';
import { youtubeIdOf, youtubeLengthSec } from '../../lib/youtube.js';
import { getSetting } from '../../lib/settings.js';
import { cleanRequestInfo, requestInfoNote } from './requestInfo.js';
import type { RequestInfo } from './requestInfo.js';
import { imslpFileUrl, imslpPageUrl, resolveImslpScore } from '../../lib/imslp.js';
import type { ImslpScore } from '../../lib/imslp.js';
import { orderKindSql } from '../../lib/sql.js';

export type SubmissionMedia = {
  id: string;
  fileType: FileType;
  mimeType: string;
  fileSize: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  status: string;
  expiresAt: string | null;
  /** 보관 기간이 지나 원본을 더는 볼 수 없으면 true. 피드백 기록은 남는다. */
  expired: boolean;
  /** 악보 쪽수. 모르면 null */
  pageCount?: number | null;
  /** 올릴 때의 파일 이름. 올린 학생에게만 준다(실명이 들어 있을 수 있다) */
  fileName?: string | null;
};

/** 신청 목적: 음대 입시 · 예중/예고 입시 · 콩쿠르 · 연주회/오디션 · 취미 · 기타 */
export const SUBMISSION_PURPOSES = ['univ_exam', 'arts_school_exam', 'competition', 'recital', 'hobby', 'other'] as const;
export type SubmissionPurpose = (typeof SUBMISSION_PURPOSES)[number];

export type Submission = {
  id: string;
  orderId: string;
  seq: number;
  note: string | null;
  createdAt: string;
  /** 익명 신청: 선생님 화면에 이름 · 사진을 보이지 않는다 */
  anonymous: boolean;
  faceConfirmedAt: string | null;
  piece: { composer: string | null; title: string | null; movement: string | null; purpose: SubmissionPurpose | null };
  wantScores: boolean;
  /** 신청 정보(목표별 칸 · 질문들). 예전 제출물 · 앱에서 낸 것은 null — 화면은 note를 보여 준다 */
  request: RequestInfo | null;
  /** 자료를 다시 올리며 선생님께 남긴 말 */
  resubmitNote: string | null;
  /** 파일 대신 IMSLP에서 고른 악보(주소는 사람이 눌러서 받는다). score와 함께 있지 않다 */
  scoreImslp: (ImslpScore & { url: string; pageUrl: string }) | null;
  /** 다시 올릴 때 바꾸지 않아 앞 제출물 파일을 이어 쓴 것 */
  carried: { media: boolean; score: boolean };
  /**
   * 연주(영상 · 녹음) — 주문한 서비스의 형식. 유튜브 링크로 낸 것이면 id가 null이고 youtube가 채워진다
   * (화면이 형식 · 길이를 그대로 쓰도록 fileType 'video'로 둔다).
   */
  media: Omit<SubmissionMedia, 'id'> & { id: string | null; /** 서버가 얼굴을 자동 모자이크한 영상이면 true(익명 신청과는 따로다) */ faceBlur: boolean };
  /** 유튜브 링크로 낸 연주. 선생님은 앱 · 웹 안에서 재생한다 */
  youtube: { id: string; url: string } | null;
  /** 악보(PDF · 사진). 선생님이 이 위에 필기한다. 없으면 null */
  score: SubmissionMedia | null;
  order: { status: OrderStatus; myRole: 'buyer' | 'expert' };
};

type SubmissionRow = {
  id: string;
  order_id: string;
  seq: number;
  note: string | null;
  created_at: string;
  anonymous: boolean;
  face_confirmed_at: string | null;
  composer: string | null;
  piece_title: string | null;
  movement: string | null;
  purpose: SubmissionPurpose | null;
  want_scores: boolean;
  request_info: RequestInfo | null;
  resubmit_note: string | null;
  media_carried: boolean;
  score_carried: boolean;
  score_imslp: ImslpScore | null;
  media_id: string | null;
  youtube_id: string | null;
  file_type: FileType | null;
  mime_type: string | null;
  file_size: string | null;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  media_status: string | null;
  expires_at: string | null;
  expired: boolean;
  face_blur: boolean | null;
  file_name: string | null;
  score_file_name: string | null;
  score: SubmissionMedia | null;
  order_status: OrderStatus;
  buyer_id: string;
  expert_id: string;
};

const SELECT = `
  select s.id, s.order_id, s.seq, s.note, s.created_at::text, s.youtube_id,
         s.anonymous, s.face_confirmed_at::text, s.composer, s.piece_title, s.movement, s.purpose, s.want_scores,
         s.request_info, s.resubmit_note, s.media_carried, s.score_carried, s.score_imslp,
         m.id as media_id, m.file_type, m.mime_type, m.file_size::text, m.duration_ms, m.width, m.height,
         m.status as media_status, m.expires_at::text, m.face_blur, m.file_name, sc.file_name as score_file_name,
         (m.id is not null and (m.status <> 'uploaded' or (m.expires_at is not null and m.expires_at <= now()))) as expired,
         case when sc.id is null then null else json_build_object(
           'id', sc.id, 'fileType', sc.file_type, 'mimeType', sc.mime_type, 'fileSize', sc.file_size,
           'durationMs', sc.duration_ms, 'width', sc.width, 'height', sc.height, 'status', sc.status,
           'expiresAt', sc.expires_at::text, 'pageCount', sc.page_count,
           'expired', (sc.status <> 'uploaded' or (sc.expires_at is not null and sc.expires_at <= now()))
         ) end as score,
         o.status as order_status, o.buyer_id, o.expert_id
    from submissions s
    left join media_files m on m.id = s.media_file_id
    left join media_files sc on sc.id = s.score_file_id
    join orders o on o.id = s.order_id`;

function toSubmission(r: SubmissionRow, userId: string): Submission {
  const mine = r.buyer_id === userId;
  return {
    id: r.id,
    orderId: r.order_id,
    seq: r.seq,
    note: r.note,
    anonymous: r.anonymous,
    faceConfirmedAt: r.face_confirmed_at,
    piece: { composer: r.composer, title: r.piece_title, movement: r.movement, purpose: r.purpose },
    wantScores: r.want_scores,
    request: r.request_info,
    resubmitNote: r.resubmit_note,
    carried: { media: r.media_carried, score: r.score_carried },
    scoreImslp: r.score_imslp && { ...r.score_imslp, url: imslpFileUrl(r.score_imslp.id), pageUrl: imslpPageUrl(r.score_imslp.page) },
    createdAt: r.created_at,
    media: {
      id: r.media_id,
      fileType: r.file_type ?? 'video',
      mimeType: r.mime_type ?? 'video/youtube',
      fileSize: Number(r.file_size ?? 0),
      durationMs: r.duration_ms,
      width: r.width,
      height: r.height,
      status: r.media_status ?? 'uploaded',
      expiresAt: r.expires_at,
      expired: r.expired,
      faceBlur: r.face_blur === true,
      ...(mine ? { fileName: r.file_name } : {}),
    },
    youtube: r.youtube_id ? { id: r.youtube_id, url: `https://www.youtube.com/watch?v=${r.youtube_id}` } : null,
    score: r.score ? { ...r.score, fileSize: Number(r.score.fileSize), ...(mine ? { fileName: r.score_file_name } : {}) } : null,
    order: { status: r.order_status, myRole: r.buyer_id === userId ? 'buyer' : 'expert' },
  };
}

/** 구매자 · 그 주문의 전문가만 본다. 다른 사람에게는 없는 것처럼(404). */
export async function getSubmissionFor(db: SqlExecutor, userId: string, id: string): Promise<Submission | null> {
  const row = (
    await db.query<SubmissionRow>(`${SELECT} where s.id = $1 and (o.buyer_id = $2 or (o.expert_id = $2 and o.review_started_at is not null))`, [id, userId])
  ).rows[0];
  return row ? toSubmission(row, userId) : null;
}

export async function listSubmissionsFor(db: SqlExecutor, userId: string, orderId: string): Promise<Submission[] | null> {
  const order = (
    await db.query<{ ok: boolean; visible: boolean }>(`select $2 in (buyer_id, expert_id) as ok, (buyer_id = $2 or review_started_at is not null) as visible from orders where id = $1`, [
      orderId,
      userId,
    ])
  ).rows[0];
  if (!order?.ok) return null;
  // 선생님은 주문을 수락(review_started_at)한 뒤에만 자료를 본다(2026-12-11 요청). 수락은 결제 뒤에만 된다.
  if (!order.visible) return [];
  const { rows } = await db.query<SubmissionRow>(`${SELECT} where s.order_id = $1 order by s.seq`, [orderId]);
  return rows.map((r) => toSubmission(r, userId));
}

type SubmissionInput = {
  mediaId?: string | undefined;
  youtubeUrl?: string | undefined;
  youtubeDurationSec?: number | undefined;
  scoreMediaId?: string | undefined;
  note?: string | undefined;
  anonymous?: boolean | undefined;
  faceConfirmed?: boolean | undefined;
  composer?: string | undefined;
  pieceTitle?: string | undefined;
  movement?: string | undefined;
  purpose?: SubmissionPurpose | undefined;
  wantScores?: boolean | undefined;
  request?: RequestInfo | undefined;
  resubmitNote?: string | undefined;
  scoreImslp?: { page: string; fileId: number } | undefined;
};

/** 바깥 사이트에서 확인한 것: 유튜브 영상(실제 길이 — 못 읽으면 null)과 IMSLP 악보 */
type OutsideSource = { youtube: { id: string; lengthSec: number | null } | null; imslp: ImslpScore | null };

/**
 * 구매자가 결과물을 낸다. 연주 파일(필수) + 악보 파일(선택: PDF · 사진).
 * 파일은 본인이 올린 제출용 파일이어야 하고, 유형은 주문한 서비스와 같아야 한다.
 * 주문은 상태 전이표를 거쳐 submitted가 된다(제출 대기, 또는 선생님이 보완을 요청했을 때만).
 * 코멘트는 결제 전에도 낼 수 있다(영상 길이로 금액을 정한 뒤 결제) — 이때는 상태를 바꾸지 않고 금액만 다시 계산하며,
 * 결제 전에 다시 내면 앞의 것을 바꾼다. 결제가 끝나면 바로 접수된다.
 * 선생님이 자료를 다시 요청했을 때는 바꿀 파일만 낼 수 있다(연주만 · 악보만). 안 보낸 칸과 파일은 바로 앞 제출물에서 이어받는다
 * — 익명도 이어받아야 다시 올리면서 이름이 드러나지 않는다.
 */
export async function createSubmission(db: Db, buyerId: string, orderId: string, input: SubmissionInput): Promise<Submission> {
  const outside = await readOutsideSource(input);
  const id = await db.transaction(async (tx) => {
    const order = (
      await tx.query<{ buyer_id: string; status: OrderStatus; media_type: string; review_started_at: string | null; kind: string; snapshot: ServiceSnapshot }>(
        `select buyer_id, status, service_snapshot->>'mediaType' as media_type, review_started_at::text,
                ${orderKindSql()} as kind, service_snapshot as snapshot
           from orders where id = $1 for update`,
        [orderId],
      )
    ).rows[0];
    if (!order || order.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    const beforePay = order.status === 'pending_payment' && order.kind === 'crit';
    if (!beforePay && order.status !== 'waiting_submission' && order.status !== 'revision_requested') {
      throw new ApiError(409, 'order.invalid_transition', '지금 주문 상태에서는 제출할 수 없어요.');
    }

    if (order.status === 'revision_requested') await assertMaterialInTime(tx, orderId);
    const prev = order.status === 'revision_requested' ? await latestForCarry(tx, orderId) : null;
    if (!hasNewSource(input)) {
      if (!prev || !hasNewScore(input)) {
        throw new ApiError(400, 'submission.source_required', prev ? '다시 올릴 파일을 골라 주세요.' : '파일이나 유튜브 링크 중 하나를 내 주세요.');
      }
      if (!prev.media_ok) throw new ApiError(409, 'submission.media_not_ready', '먼저 낸 연주의 보관 기간이 지났어요. 연주도 다시 올려 주세요.');
    }
    if (input.resubmitNote && !prev) throw new ApiError(400, 'validation', '남길 말은 자료를 다시 올릴 때만 보낼 수 있어요.');
    const durationSec = await checkPerformance(tx, buyerId, order.media_type, input, outside.youtube);
    await checkScoreFile(tx, buyerId, input);

    if (beforePay) {
      // 결제 전에 다시 내면 앞의 것을 바꾸고, 길이로 금액을 다시 정한다
      await tx.query('delete from submissions where order_id = $1', [orderId]);
      await repriceForLength(tx, orderId, order.snapshot, durationSec);
    }
    const submissionId = await insertSubmission(tx, buyerId, orderId, input, outside, prev);
    if (beforePay) return submissionId;
    // 보완 요청 뒤 다시 낸 것이면 멈췄던 단계(작성 중이었으면 작성 중)로 돌아가고 마감이 이어진다
    const next = order.status === 'revision_requested' && order.review_started_at ? 'in_review' : 'submitted';
    await transitionOrder(tx, orderId, next, { actor: 'buyer', userId: buyerId });
    return submissionId;
  });
  return (await getSubmissionFor(db, buyerId, id))!;
}

/** 다시 올릴 기한이 지났으면 받지 않는다(곧 예약 작업이 코멘트 없이 마무리한다). 기한 정책이 없으면 막지 않는다 */
async function assertMaterialInTime(tx: SqlExecutor, orderId: string): Promise<void> {
  const days = await getSetting<number>(tx, 'material_fix_reply_days');
  if (typeof days !== 'number' || days <= 0) return;
  const { rows } = await tx.query(`select 1 from orders where id = $2 and ${materialFixStaleSql('$1')}`, [Math.round(days * 86400), orderId]);
  if (rows.length) throw new ApiError(409, 'order.material_deadline_passed', '자료를 다시 올릴 기한이 지났어요.');
}

const hasNewSource = (input: SubmissionInput) => input.mediaId !== undefined || input.youtubeUrl !== undefined;
const hasNewScore = (input: SubmissionInput) => input.scoreMediaId !== undefined || !!input.scoreImslp;

/**
 * 낸 칸끼리 앞뒤가 맞는지 보고, 바깥 사이트(유튜브 · IMSLP)를 읽어 온다.
 * 바깥이 느리면 몇 초씩 걸리므로 주문을 잠그기(= DB 연결을 잡기) 전에 끝낸다.
 */
async function readOutsideSource(input: SubmissionInput): Promise<OutsideSource> {
  if (input.mediaId !== undefined && input.youtubeUrl !== undefined) {
    throw new ApiError(400, 'submission.source_required', '파일이나 유튜브 링크 중 하나를 내 주세요.');
  }
  if (input.scoreMediaId !== undefined && input.scoreImslp) {
    throw new ApiError(400, 'validation', '악보는 파일이나 IMSLP 중 하나만 낼 수 있어요.');
  }
  if (input.youtubeDurationSec !== undefined && input.youtubeUrl === undefined) {
    throw new ApiError(400, 'validation', '영상 길이는 유튜브 링크와 함께만 낼 수 있어요.');
  }
  const youtubeId = input.youtubeUrl !== undefined ? youtubeIdOf(input.youtubeUrl) : null;
  if (input.youtubeUrl !== undefined && !youtubeId) {
    throw new ApiError(400, 'submission.youtube_invalid', '유튜브 영상 주소가 아니에요.');
  }
  const [imslp, lengthSec] = await Promise.all([
    input.scoreImslp ? resolveImslpScore(input.scoreImslp.page, input.scoreImslp.fileId) : null,
    youtubeId ? youtubeLengthSec(youtubeId) : null,
  ]);
  return { youtube: youtubeId ? { id: youtubeId, lengthSec } : null, imslp };
}

/** 새로 낸 연주(파일 · 유튜브)가 이 주문에 낼 수 있는 것인지 보고 길이(초)를 돌려준다. 새로 낸 것이 없거나 길이를 모르면 null */
async function checkPerformance(
  tx: SqlExecutor,
  buyerId: string,
  mediaType: string,
  input: SubmissionInput,
  youtube: OutsideSource['youtube'],
): Promise<number | null> {
  if (input.mediaId !== undefined) {
    const media = await usableFile(tx, buyerId, input.mediaId);
    // 12.27 시안: 익명(이름)과 얼굴 모자이크는 따로다. 서버가 얼굴을 가린 영상은 학생이 끝까지 보고 확인해야 낼 수 있다
    // (자동으로 가려서 놓친 장면이 있을 수 있다). 모자이크를 맡기지 않은 영상 · 유튜브 링크는 확인을 받지 않는다
    if (media.face_blur && input.faceConfirmed !== true) {
      throw new ApiError(400, 'submission.face_confirm_required', '모자이크한 영상을 끝까지 보고 얼굴이 가려졌는지 확인해 주세요.');
    }
    // 영상 코멘트는 녹음 파일로도 낼 수 있다(웹 v17). 손과 자세가 안 보인다는 안내는 화면이 한다
    if (media.file_type !== mediaType && !(mediaType === 'video' && media.file_type === 'audio')) {
      throw new ApiError(400, 'submission.media_type_mismatch', '이 서비스에 맞는 형식의 파일이 아니에요.');
    }
    return media.duration_ms === null ? null : media.duration_ms / 1000;
  }
  if (!youtube) return null;
  // 적은 길이를 믿지 않는다: 유튜브에서 실제 길이를 읽었으면 그 값을 쓴다(QA H-5). 못 읽었으면 적은 값
  const durationSec = youtube.lengthSec ?? input.youtubeDurationSec ?? null;
  if (durationSec !== null) {
    // 파일과 같은 길이 상한(QA H-4)
    const maxSec = await getSetting<number>(tx, 'media_max_duration_sec');
    if (typeof maxSec === 'number' && maxSec > 0 && durationSec > maxSec) {
      throw new ApiError(400, 'upload.too_long', `${Math.floor(maxSec / 60)}분이 넘는 영상은 낼 수 없어요.`);
    }
  }
  if (mediaType !== 'video') {
    throw new ApiError(400, 'submission.media_type_mismatch', '유튜브 링크는 영상 코멘트에만 낼 수 있어요.');
  }
  return durationSec;
}

/** 새로 낸 악보 파일이 쓸 수 있는 것인지 */
async function checkScoreFile(tx: SqlExecutor, buyerId: string, input: SubmissionInput): Promise<void> {
  if (input.scoreMediaId === undefined) return;
  if (input.scoreMediaId === input.mediaId) {
    throw new ApiError(400, 'submission.score_same_file', '연주 파일과 악보 파일은 달라야 해요.');
  }
  const score = await usableFile(tx, buyerId, input.scoreMediaId);
  if (score.file_type !== 'image' && score.file_type !== 'document') {
    throw new ApiError(400, 'submission.score_type_mismatch', '악보는 PDF나 사진만 낼 수 있어요.');
  }
}

/** 제출물 한 건을 남긴다. 다시 올리는 경우 안 보낸 칸 · 파일은 바로 앞 제출물(prev)에서 이어받는다 */
async function insertSubmission(
  tx: SqlExecutor,
  buyerId: string,
  orderId: string,
  input: SubmissionInput,
  outside: OutsideSource,
  prev: CarrySource | null,
): Promise<string> {
  const newSource = hasNewSource(input);
  const newScore = hasNewScore(input);
  const request = cleanRequestInfo(input.request);
  // 바꾸지 않은 악보는 이어 쓴다(보관 기간이 지난 것은 이어 쓰지 않는다)
  const carryScore = !newScore && prev?.score_ok ? prev.score_file_id : null;
  const carryImslp = !newScore ? (prev?.score_imslp ?? null) : null;
  const scoreImslp = outside.imslp ?? carryImslp;
  const { rows } = await tx.query<{ id: string }>(
    `insert into submissions (order_id, submitter_id, media_file_id, youtube_id, score_file_id, seq, note,
                              anonymous, face_confirmed_at, composer, piece_title, movement, purpose, want_scores,
                              request_info, resubmit_note, media_carried, score_carried, score_imslp)
     values ($1, $2, $3, $4, $5, (select coalesce(max(seq), 0) + 1 from submissions where order_id = $1), $6, $7,
             case when $8 then now() else $18::timestamptz end, $9, $10, $11, $12, $13,
             $14, $15, $16, $17, $19) returning id`,
    [
      orderId,
      buyerId,
      newSource ? (input.mediaId ?? null) : prev!.media_file_id,
      newSource ? (outside.youtube?.id ?? null) : prev!.youtube_id,
      input.scoreMediaId ?? carryScore,
      input.note || (request ? requestInfoNote(request) : null) || prev?.note || null,
      input.anonymous ?? prev?.anonymous ?? false,
      input.faceConfirmed === true,
      input.composer || prev?.composer || null,
      input.pieceTitle ?? prev?.piece_title ?? null,
      input.movement || prev?.movement || null,
      input.purpose ?? prev?.purpose ?? null,
      input.wantScores ?? prev?.want_scores ?? true,
      request ? JSON.stringify(request) : prev?.request_info ? JSON.stringify(prev.request_info) : null,
      input.resubmitNote || null,
      !newSource,
      carryScore !== null || carryImslp !== null,
      newSource ? null : prev!.face_confirmed_at,
      scoreImslp && JSON.stringify(scoreImslp),
    ],
  );
  return rows[0]!.id;
}

/**
 * 결제 전 코멘트: 영상 길이로 결제 금액을 다시 정한다(길이 가격 정책이 없으면 기본가 그대로).
 * 이미 열어 둔 결제창(ready)은 금액이 바뀔 수 있어 닫는다 — 다시 결제하기를 누르면 새 금액으로 열린다.
 */
export async function repriceForLength(tx: SqlExecutor, orderId: string, snap: ServiceSnapshot, durationSec: number | null) {
  // 채팅 결제 요청 금액은 선생님이 길이로 정했다 — 다시 매기지 않는다
  if (snap.chatBill) return;
  const pricing = await critPricing(tx, snap.perMinuteKrw);
  if (pricing && (durationSec === null || !(durationSec > 0))) {
    throw new ApiError(400, 'submission.duration_required', '영상 길이를 읽지 못했어요. mp4로 바꿔 올리거나 유튜브 링크로 내 주세요.');
  }
  const length = pricing && durationSec !== null ? lengthPrice(pricing, durationSec) : null;
  const pct = snap.discount?.pct ?? null;
  const t = totalWithLength(snap.priceKrw, length, pct);
  const next: ServiceSnapshot = { ...snap };
  if (length) next.length = length;
  else delete next.length;
  if (snap.discount) next.discount = { ...snap.discount, krw: t.discountKrw };
  await tx.query('update orders set amount_krw = $2, discount_krw = $3, service_snapshot = $4 where id = $1', [
    orderId,
    t.amountKrw,
    t.discountKrw,
    JSON.stringify(next),
  ]);
  await tx.query(`update payments set status = 'failed' where order_id = $1 and status = 'ready'`, [orderId]);
}

type CarrySource = {
  media_file_id: string | null;
  youtube_id: string | null;
  score_file_id: string | null;
  score_imslp: ImslpScore | null;
  note: string | null;
  anonymous: boolean;
  face_confirmed_at: string | null;
  composer: string | null;
  piece_title: string | null;
  movement: string | null;
  purpose: SubmissionPurpose | null;
  want_scores: boolean;
  request_info: RequestInfo | null;
  media_ok: boolean;
  score_ok: boolean;
};

/** 자료를 다시 올릴 때 이어받을 바로 앞 제출물 */
async function latestForCarry(tx: SqlExecutor, orderId: string): Promise<CarrySource | null> {
  const ok = (a: string) => `coalesce(${a}.status = 'uploaded' and (${a}.expires_at is null or ${a}.expires_at > now()), false)`;
  return (
    (
      await tx.query<CarrySource>(
        `select s.media_file_id, s.youtube_id, s.score_file_id, s.score_imslp, s.note, s.anonymous, s.face_confirmed_at::text, s.composer, s.piece_title,
                s.movement, s.purpose, s.want_scores, s.request_info,
                (s.youtube_id is not null or ${ok('m')}) as media_ok, ${ok('sc')} as score_ok
           from submissions s left join media_files m on m.id = s.media_file_id left join media_files sc on sc.id = s.score_file_id
          where s.order_id = $1 order by s.seq desc limit 1`,
        [orderId],
      )
    ).rows[0] ?? null
  );
}

/** 본인이 올린 제출용 파일이고, 올리기가 끝났고, 아직 어디에도 내지 않은 파일인지 확인한다. */
async function usableFile(
  tx: SqlExecutor,
  ownerId: string,
  mediaId: string,
): Promise<{ file_type: string; duration_ms: number | null; face_blur: boolean }> {
  const media = (
    await tx.query<{ purpose: string; status: string; file_type: string; duration_ms: number | null; face_blur: boolean; expired: boolean; used: boolean }>(
      `select purpose, status, file_type, duration_ms, face_blur,
              (expires_at is not null and expires_at <= now()) as expired,
              exists (select 1 from submissions where media_file_id = m.id or score_file_id = m.id) as used
         from media_files m where id = $1 and owner_id = $2`,
      [mediaId, ownerId],
    )
  ).rows[0];
  if (!media || media.purpose !== 'submission') throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (media.status !== 'uploaded' || media.expired) {
    throw new ApiError(409, 'submission.media_not_ready', '올리기가 끝난 파일만 낼 수 있어요.');
  }
  if (media.used) throw new ApiError(409, 'submission.media_used', '이미 낸 파일이에요.');
  return media;
}
