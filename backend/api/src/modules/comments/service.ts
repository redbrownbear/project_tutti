import type { SqlExecutor } from '../../lib/db/migrate.js';
import { SENT_COMMENTS } from '../../lib/sql.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import type { FileStorage } from '../../lib/storage.js';
import { buildPdf } from '../notes/pdf.js';
import { requireStorage } from '../uploads/service.js';

export type TargetType = 'time' | 'position' | 'general';

export type Comment = {
  id: string;
  submissionId: string;
  authorId: string;
  targetType: TargetType;
  atMs: number | null;
  endMs: number | null;
  positionX: number | null;
  positionY: number | null;
  body: string | null;
  voice: { mediaId: string; durationMs: number | null } | null;
  /** 필기 피드백 이미지(쪽별) */
  attachment: { mediaId: string; width: number | null; height: number | null } | null;
  pageNo: number | null;
  /** 신청 질문 몇 번의 답인지(1부터). 없으면 null */
  questionNo: number | null;
  createdAt: string;
  updatedAt: string;
};

export type CommentInput = {
  targetType: TargetType;
  atMs?: number | undefined;
  endMs?: number | undefined;
  positionX?: number | undefined;
  positionY?: number | undefined;
  body?: string | undefined;
  voiceFileId?: string | undefined;
  attachmentFileId?: string | undefined;
  pageNo?: number | undefined;
  questionNo?: number | undefined;
};

export type CommentPatch = {
  atMs?: number | undefined;
  endMs?: number | null | undefined;
  positionX?: number | undefined;
  positionY?: number | undefined;
  body?: string | null | undefined;
  voiceFileId?: string | null | undefined;
  attachmentFileId?: string | null | undefined;
  pageNo?: number | null | undefined;
  questionNo?: number | null | undefined;
};

type CommentRow = {
  id: string;
  submission_id: string;
  author_id: string;
  target_type: TargetType;
  at_ms: number | null;
  end_ms: number | null;
  position_x: number | null;
  position_y: number | null;
  body: string | null;
  voice_file_id: string | null;
  voice_duration_ms: number | null;
  attachment_file_id: string | null;
  attachment_width: number | null;
  attachment_height: number | null;
  page_no: number | null;
  question_no: number | null;
  created_at: string;
  updated_at: string;
};

const selectFrom = (comments: string) => `
  select c.id, c.submission_id, c.author_id, c.target_type, c.at_ms, c.end_ms, c.position_x, c.position_y,
         c.body, c.voice_file_id, v.duration_ms as voice_duration_ms,
         c.attachment_file_id, a.width as attachment_width, a.height as attachment_height, c.page_no, c.question_no,
         c.created_at::text, c.updated_at::text
    from ${comments} c
    left join media_files v on v.id = c.voice_file_id
    left join media_files a on a.id = c.attachment_file_id`;
const SELECT = selectFrom('comments');
/** 학생이 보는 코멘트(보완 중에는 보낸 내용 그대로) */
const SELECT_SENT = selectFrom(SENT_COMMENTS);

function toComment(r: CommentRow): Comment {
  return {
    id: r.id,
    submissionId: r.submission_id,
    authorId: r.author_id,
    targetType: r.target_type,
    atMs: r.at_ms,
    endMs: r.end_ms,
    positionX: r.position_x,
    positionY: r.position_y,
    body: r.body,
    voice: r.voice_file_id ? { mediaId: r.voice_file_id, durationMs: r.voice_duration_ms } : null,
    attachment: r.attachment_file_id
      ? { mediaId: r.attachment_file_id, width: r.attachment_width, height: r.attachment_height }
      : null,
    pageNo: r.page_no,
    questionNo: r.question_no,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

type SubmissionContext = {
  buyer_id: string;
  expert_id: string;
  order_status: string;
  file_type: string;
  duration_ms: number | null;
  delivered: boolean;
  fix_open: boolean;
};

async function submissionContext(db: SqlExecutor, submissionId: string): Promise<SubmissionContext | null> {
  return (
    (
      await db.query<SubmissionContext>(
        `select o.buyer_id, o.expert_id, o.status as order_status, coalesce(m.file_type, 'video') as file_type, m.duration_ms,
                (o.delivered_at is not null) as delivered,
                exists (select 1 from comment_fix_requests f where f.order_id = o.id and f.status = 'waiting' and (f.respond_by is null or f.respond_by > now())) as fix_open
           from submissions s
           join orders o on o.id = s.order_id
           left join media_files m on m.id = s.media_file_id -- 유튜브 링크면 파일이 없다(영상으로 본다)
          where s.id = $1`,
        [submissionId],
      )
    ).rows[0] ?? null
  );
}

/**
 * 코멘트는 그 주문의 전문가가, 검토 중(in_review)일 때 쓰고 고친다.
 * 도착 뒤에는 학생 보완 요청이 답을 기다리는 동안만 고칠 수 있다(고친 뒤 '다시 보내기').
 */
function requireWritable(ctx: SubmissionContext | null, userId: string): SubmissionContext {
  if (!ctx || ctx.expert_id !== userId) throw new ApiError(404, 'not_found', '제출물이 없어요.');
  if (ctx.order_status !== 'in_review' && !(ctx.order_status === 'feedback_completed' && ctx.fix_open)) {
    throw new ApiError(409, 'comment.not_in_review', '검토 중일 때만 피드백을 남기거나 고칠 수 있어요.');
  }
  return ctx;
}

/** 대상 유형과 제출물 형식이 맞는지: 시간은 오디오 · 영상, 위치는 이미지, 일반은 모두. */
function checkTarget(ctx: SubmissionContext, t: {
  targetType: TargetType;
  atMs: number | null;
  endMs: number | null;
  positionX: number | null;
  positionY: number | null;
}) {
  if (t.targetType === 'time') {
    if (ctx.file_type !== 'audio' && ctx.file_type !== 'video') {
      throw new ApiError(400, 'comment.target_mismatch', '시간 코멘트는 오디오 · 영상에만 남길 수 있어요.');
    }
    if (t.atMs === null) throw new ApiError(400, 'validation', '시간 코멘트에는 atMs가 필요해요.');
    if (t.endMs !== null && t.endMs <= t.atMs) throw new ApiError(400, 'validation', 'endMs는 atMs보다 커야 해요.');
    const last = t.endMs ?? t.atMs;
    if (ctx.duration_ms !== null && last > ctx.duration_ms) {
      throw new ApiError(400, 'validation', '파일 길이를 넘는 시간이에요.');
    }
    if (t.positionX !== null || t.positionY !== null) throw new ApiError(400, 'validation', '시간 코멘트에는 위치를 쓰지 않아요.');
  } else if (t.targetType === 'position') {
    if (ctx.file_type !== 'image') {
      throw new ApiError(400, 'comment.target_mismatch', '위치 코멘트는 이미지에만 남길 수 있어요.');
    }
    if (t.positionX === null || t.positionY === null) {
      throw new ApiError(400, 'validation', '위치 코멘트에는 positionX · positionY가 필요해요.');
    }
    if (t.atMs !== null || t.endMs !== null) throw new ApiError(400, 'validation', '위치 코멘트에는 시간을 쓰지 않아요.');
  } else if (t.atMs !== null || t.endMs !== null || t.positionX !== null || t.positionY !== null) {
    throw new ApiError(400, 'validation', '일반 코멘트에는 시간 · 위치를 쓰지 않아요.');
  }
}

/** 음성 피드백 파일: 전문가가 올린 음성 피드백용 오디오, 올리기 완료, 다른 코멘트에 안 쓴 것. */
async function checkVoice(tx: SqlExecutor, expertId: string, voiceFileId: string, exceptCommentId?: string) {
  const media = (
    await tx.query<{ purpose: string; file_type: string; status: string; expired: boolean; used: boolean }>(
      `select purpose, file_type, status, (expires_at is not null and expires_at <= now()) as expired,
              exists (select 1 from comments c where c.voice_file_id = m.id and c.deleted_at is null
                        and c.id is distinct from $3::uuid) as used
         from media_files m where id = $1 and owner_id = $2`,
      [voiceFileId, expertId, exceptCommentId ?? null],
    )
  ).rows[0];
  if (!media || media.purpose !== 'voice_feedback' || media.file_type !== 'audio') {
    throw new ApiError(404, 'not_found', '음성 파일이 없어요.');
  }
  if (media.status !== 'uploaded' || media.expired) {
    throw new ApiError(409, 'comment.voice_not_ready', '올리기가 끝난 음성 파일만 붙일 수 있어요.');
  }
  if (media.used) throw new ApiError(409, 'comment.voice_used', '이미 다른 피드백에 붙인 음성 파일이에요.');
}

/** 필기 피드백 이미지: 전문가가 올린 feedback_page 이미지, 올리기 완료, 다른 코멘트에 안 쓴 것. */
async function checkAttachment(tx: SqlExecutor, expertId: string, fileId: string, exceptCommentId?: string) {
  const media = (
    await tx.query<{ purpose: string; file_type: string; status: string; used: boolean }>(
      `select purpose, file_type, status,
              exists (select 1 from comments c where c.attachment_file_id = m.id and c.deleted_at is null
                        and c.id is distinct from $3::uuid) as used
         from media_files m where id = $1 and owner_id = $2`,
      [fileId, expertId, exceptCommentId ?? null],
    )
  ).rows[0];
  if (!media || media.purpose !== 'feedback_page' || media.file_type !== 'image') {
    throw new ApiError(404, 'not_found', '필기 이미지가 없어요.');
  }
  if (media.status !== 'uploaded') {
    throw new ApiError(409, 'comment.attachment_not_ready', '올리기가 끝난 이미지만 붙일 수 있어요.');
  }
  if (media.used) throw new ApiError(409, 'comment.attachment_used', '이미 다른 쪽에 붙인 이미지예요.');
}

function hasContent(body: string | null, voice: string | null, attachment: string | null = null) {
  return (body !== null && body.trim() !== '') || voice !== null || attachment !== null;
}

/** 첨부 · 쪽 번호 규칙: 첨부는 일반 코멘트에만, 쪽 번호는 첨부가 있을 때만. */
function checkAttachmentShape(targetType: TargetType, attachment: string | null, pageNo: number | null) {
  if (attachment && targetType !== 'general') {
    throw new ApiError(400, 'validation', '필기 이미지는 일반 코멘트에만 붙일 수 있어요.');
  }
  if (pageNo !== null && !attachment) throw new ApiError(400, 'validation', '쪽 번호는 필기 이미지와 함께 써요.');
}

/** 질문 답은 글(일반 코멘트)로만 쓴다. */
function checkQuestion(targetType: TargetType, attachment: string | null, questionNo: number | null) {
  if (questionNo !== null && (targetType !== 'general' || attachment)) throw new ApiError(400, 'validation', '질문 답은 일반 글로만 쓸 수 있어요.');
}

/** 같은 제출물에 같은 쪽 번호(또는 질문 번호)가 이미 있으면 409로 바꾼다. */
async function pageGuard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') {
      if (String((err as Error).message).includes('comments_question_uniq')) {
        throw new ApiError(409, 'comment.question_taken', '이 질문에는 이미 답을 썼어요. 쓴 답을 고쳐 주세요.');
      }
      throw new ApiError(409, 'comment.page_taken', '이미 같은 쪽 번호의 필기가 있어요.');
    }
    throw err;
  }
}

/**
 * 코멘트 노트 PDF: 선생님이 쓴 쪽 이미지를 쪽 순서대로 한 파일로 묶어 돌려준다(12.27 ⑭ 「PDF 내려받기」).
 * 읽을 수 있는 사람은 코멘트 목록과 같다(학생은 도착한 뒤). 저장소에 따로 두지 않고 요청 때마다 만든다.
 */
export async function commentNotePdf(db: SqlExecutor, storage: FileStorage | undefined, userId: string, submissionId: string): Promise<{ data: Buffer; pageCount: number } | null> {
  const ctx = await submissionContext(db, submissionId);
  if (!ctx || (ctx.buyer_id !== userId && ctx.expert_id !== userId)) return null;
  if (ctx.expert_id !== userId && !ctx.delivered) return null;
  const store = requireStorage(storage);
  const { rows } = await db.query<{ storage_path: string; mime_type: string }>(
    `select m.storage_path, m.mime_type
       from ${ctx.expert_id === userId ? 'comments' : SENT_COMMENTS} c join media_files m on m.id = c.attachment_file_id
      where c.submission_id = $1 and c.deleted_at is null and c.page_no is not null
        and m.status = 'uploaded' and (m.expires_at is null or m.expires_at > now())
      order by c.page_no`,
    [submissionId],
  );
  if (!rows.length) throw new ApiError(409, 'comment.no_pages', '내려받을 코멘트 노트가 없어요.');
  try {
    return { data: await buildPdf(store, rows, 'LessonLink comment note'), pageCount: rows.length };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(503, 'comment.pdf_failed', 'PDF를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  }
}

export async function listComments(db: SqlExecutor, userId: string, submissionId: string): Promise<Comment[] | null> {
  const ctx = await submissionContext(db, submissionId);
  if (!ctx || (ctx.buyer_id !== userId && ctx.expert_id !== userId)) return null;
  // 수강생은 선생님이 보내기 전(작성 중 · 임시 저장)에는 보지 못한다
  if (ctx.expert_id !== userId && !ctx.delivered) return [];
  const { rows } = await db.query<CommentRow>(
    `${ctx.expert_id === userId ? SELECT : SELECT_SENT} where c.submission_id = $1 and c.deleted_at is null
      order by c.page_no nulls last, c.at_ms nulls last, c.created_at, c.id`,
    [submissionId],
  );
  return rows.map(toComment);
}

export async function createComment(db: Db, expertId: string, submissionId: string, input: CommentInput): Promise<Comment> {
  const id = await pageGuard(() => db.transaction(async (tx) => {
    const ctx = requireWritable(await submissionContext(tx, submissionId), expertId);
    const target = {
      targetType: input.targetType,
      atMs: input.atMs ?? null,
      endMs: input.endMs ?? null,
      positionX: input.positionX ?? null,
      positionY: input.positionY ?? null,
    };
    checkTarget(ctx, target);
    const body = input.body?.trim() || null;
    const voice = input.voiceFileId ?? null;
    const attachment = input.attachmentFileId ?? null;
    const pageNo = input.pageNo ?? null;
    if (!hasContent(body, voice, attachment)) {
      throw new ApiError(400, 'validation', '글 · 음성 · 필기 이미지 중 하나는 있어야 해요.');
    }
    checkAttachmentShape(target.targetType, attachment, pageNo);
    checkQuestion(target.targetType, attachment, input.questionNo ?? null);
    if (voice) await checkVoice(tx, expertId, voice);
    if (attachment) await checkAttachment(tx, expertId, attachment);
    return (
      await tx.query<{ id: string }>(
        `insert into comments (submission_id, author_id, target_type, at_ms, end_ms, position_x, position_y, body,
                               voice_file_id, attachment_file_id, page_no, question_no)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
        [submissionId, expertId, target.targetType, target.atMs, target.endMs, target.positionX, target.positionY, body,
          voice, attachment, pageNo, input.questionNo ?? null],
      )
    ).rows[0]!.id;
  }));
  return (await db.query<CommentRow>(`${SELECT} where c.id = $1`, [id])).rows.map(toComment)[0]!;
}

async function lockOwnComment(tx: SqlExecutor, expertId: string, commentId: string) {
  const row = (
    await tx.query<CommentRow>(`${SELECT} where c.id = $1 and c.deleted_at is null for update of c`, [commentId])
  ).rows[0];
  if (!row || row.author_id !== expertId) throw new ApiError(404, 'not_found', '피드백이 없어요.');
  const ctx = requireWritable(await submissionContext(tx, row.submission_id), expertId);
  return { row, ctx };
}

/** 대상 유형은 바꾸지 않는다 — 바꾸려면 지우고 새로 쓴다. */
export async function updateComment(db: Db, expertId: string, commentId: string, patch: CommentPatch): Promise<Comment> {
  await pageGuard(() => db.transaction(async (tx) => {
    const { row, ctx } = await lockOwnComment(tx, expertId, commentId);
    const next = {
      targetType: row.target_type,
      atMs: patch.atMs ?? row.at_ms,
      endMs: patch.endMs === undefined ? row.end_ms : patch.endMs,
      positionX: patch.positionX ?? row.position_x,
      positionY: patch.positionY ?? row.position_y,
    };
    checkTarget(ctx, next);
    const body = patch.body === undefined ? row.body : patch.body?.trim() || null;
    const voice = patch.voiceFileId === undefined ? row.voice_file_id : patch.voiceFileId;
    const attachment = patch.attachmentFileId === undefined ? row.attachment_file_id : patch.attachmentFileId;
    const pageNo = patch.pageNo === undefined ? row.page_no : patch.pageNo;
    if (!hasContent(body, voice, attachment)) {
      throw new ApiError(400, 'validation', '글 · 음성 · 필기 이미지 중 하나는 있어야 해요.');
    }
    checkAttachmentShape(row.target_type, attachment, pageNo);
    const questionNo = patch.questionNo === undefined ? row.question_no : patch.questionNo;
    checkQuestion(row.target_type, attachment, questionNo);
    if (voice && voice !== row.voice_file_id) await checkVoice(tx, expertId, voice, commentId);
    if (attachment && attachment !== row.attachment_file_id) await checkAttachment(tx, expertId, attachment, commentId);
    await tx.query(
      `update comments set at_ms = $2, end_ms = $3, position_x = $4, position_y = $5, body = $6, voice_file_id = $7,
                           attachment_file_id = $8, page_no = $9, question_no = $10
        where id = $1`,
      [commentId, next.atMs, next.endMs, next.positionX, next.positionY, body, voice, attachment, pageNo, questionNo],
    );
  }));
  return (await db.query<CommentRow>(`${SELECT} where c.id = $1`, [commentId])).rows.map(toComment)[0]!;
}

/** 지운 표시만 남긴다(deleted_at). 주문 기록은 그대로 둔다. */
export async function deleteComment(db: Db, expertId: string, commentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOwnComment(tx, expertId, commentId);
    await tx.query('update comments set deleted_at = now() where id = $1', [commentId]);
  });
}
