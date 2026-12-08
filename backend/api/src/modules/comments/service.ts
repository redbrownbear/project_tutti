import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';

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
};

export type CommentPatch = {
  atMs?: number | undefined;
  endMs?: number | null | undefined;
  positionX?: number | undefined;
  positionY?: number | undefined;
  body?: string | null | undefined;
  voiceFileId?: string | null | undefined;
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
  created_at: string;
  updated_at: string;
};

const SELECT = `
  select c.id, c.submission_id, c.author_id, c.target_type, c.at_ms, c.end_ms, c.position_x, c.position_y,
         c.body, c.voice_file_id, v.duration_ms as voice_duration_ms, c.created_at::text, c.updated_at::text
    from comments c
    left join media_files v on v.id = c.voice_file_id`;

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
};

async function submissionContext(db: SqlExecutor, submissionId: string): Promise<SubmissionContext | null> {
  return (
    (
      await db.query<SubmissionContext>(
        `select o.buyer_id, o.expert_id, o.status as order_status, m.file_type, m.duration_ms
           from submissions s
           join orders o on o.id = s.order_id
           join media_files m on m.id = s.media_file_id
          where s.id = $1`,
        [submissionId],
      )
    ).rows[0] ?? null
  );
}

/** 코멘트는 그 주문의 전문가가, 검토 중(in_review)일 때만 쓰고 고친다. 완료 뒤 수정은 정책 미정. */
function requireWritable(ctx: SubmissionContext | null, userId: string): SubmissionContext {
  if (!ctx || ctx.expert_id !== userId) throw new ApiError(404, 'not_found', '제출물이 없어요.');
  if (ctx.order_status !== 'in_review') {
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

function hasContent(body: string | null, voice: string | null) {
  return (body !== null && body.trim() !== '') || voice !== null;
}

export async function listComments(db: SqlExecutor, userId: string, submissionId: string): Promise<Comment[] | null> {
  const ctx = await submissionContext(db, submissionId);
  if (!ctx || (ctx.buyer_id !== userId && ctx.expert_id !== userId)) return null;
  const { rows } = await db.query<CommentRow>(
    `${SELECT} where c.submission_id = $1 and c.deleted_at is null
      order by c.at_ms nulls last, c.created_at, c.id`,
    [submissionId],
  );
  return rows.map(toComment);
}

export async function createComment(db: Db, expertId: string, submissionId: string, input: CommentInput): Promise<Comment> {
  const id = await db.transaction(async (tx) => {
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
    if (!hasContent(body, voice)) throw new ApiError(400, 'validation', '글이나 음성 중 하나는 있어야 해요.');
    if (voice) await checkVoice(tx, expertId, voice);
    return (
      await tx.query<{ id: string }>(
        `insert into comments (submission_id, author_id, target_type, at_ms, end_ms, position_x, position_y, body, voice_file_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [submissionId, expertId, target.targetType, target.atMs, target.endMs, target.positionX, target.positionY, body, voice],
      )
    ).rows[0]!.id;
  });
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
  await db.transaction(async (tx) => {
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
    if (!hasContent(body, voice)) throw new ApiError(400, 'validation', '글이나 음성 중 하나는 있어야 해요.');
    if (voice && voice !== row.voice_file_id) await checkVoice(tx, expertId, voice, commentId);
    await tx.query(
      `update comments set at_ms = $2, end_ms = $3, position_x = $4, position_y = $5, body = $6, voice_file_id = $7
        where id = $1`,
      [commentId, next.atMs, next.endMs, next.positionX, next.positionY, body, voice],
    );
  });
  return (await db.query<CommentRow>(`${SELECT} where c.id = $1`, [commentId])).rows.map(toComment)[0]!;
}

/** 지운 표시만 남긴다(deleted_at). 주문 기록은 그대로 둔다. */
export async function deleteComment(db: Db, expertId: string, commentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOwnComment(tx, expertId, commentId);
    await tx.query('update comments set deleted_at = now() where id = $1', [commentId]);
  });
}
