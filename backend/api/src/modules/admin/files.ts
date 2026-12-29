// 관리자 파일: 저장소 사용량 · 최근 파일 · 삭제 실패 다시 하기. 파일 주소는 내보내지 않는다.
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, idParam } from '../../lib/http.js';

/** 화면의 종류 이름 → 저장된 용도 · 형식 */
const FILE_KINDS = {
  video: `m.purpose = 'submission' and m.file_type = 'video'`,
  audio: `m.purpose in ('submission', 'voice_feedback') and m.file_type = 'audio'`,
  score: `m.purpose = 'submission' and m.file_type in ('document', 'image')`,
  comment: `m.purpose = 'feedback_page'`,
  market: `m.purpose in ('note_page', 'note_preview', 'note_pdf')`,
} as const;
type FileKind = keyof typeof FILE_KINDS;
const FILE_KIND_SQL = `case ${Object.entries(FILE_KINDS).map(([k, w]) => `when ${w} then '${k}'`).join(' ')} else 'other' end`;
/** 저장소에 남아 있는 파일(인덱스 media_files_stored_idx와 같은 조건) */
const STORED = `m.status in ('uploaded', 'expired', 'delete_failed')`;
const PAGE = 100;

/** 저장소 사용량과 최근 파일. 저장 경로는 내보내지 않는다 */
export async function filesOverview(db: SqlExecutor, opts: { kind?: FileKind | undefined; expired?: boolean; offset: number }) {
  const where: string[] = [STORED];
  if (opts.kind) where.push(`(${FILE_KINDS[opts.kind]})`);
  if (opts.expired) where.push('m.expires_at < now()');
  const [usage, list] = await Promise.all([
    db.query<{ kind: string; n: number; bytes: string; expired: number }>(
      `select ${FILE_KIND_SQL} as kind, count(*)::int as n, sum(m.file_size)::text as bytes, count(*) filter (where m.expires_at < now())::int as expired
         from media_files m where ${STORED} group by 1`,
    ),
    db.query<Record<string, string | number | boolean | null>>(
      `select m.id, ${FILE_KIND_SQL} as kind, m.file_type, m.file_size::text as bytes, m.duration_ms, m.status, m.created_at::text as at, m.expires_at::text as expires_at,
              (m.expires_at < now()) as past, u.display_name as owner, exists (select 1 from expert_profiles p where p.user_id = u.id) as by_expert,
              coalesce((select s.order_id from submissions s where s.media_file_id = m.id or s.score_file_id = m.id limit 1),
                       (select s.order_id from comments c join submissions s on s.id = c.submission_id where c.attachment_file_id = m.id or c.voice_file_id = m.id limit 1))::text as order_id
         from media_files m left join users u on u.id = m.owner_id
        where ${where.join(' and ')} order by m.created_at desc, m.id desc limit ${PAGE + 1} offset $1`,
      [opts.offset],
    ),
  ]);
  return {
    usage: usage.rows.map((u) => ({ kind: u.kind, count: u.n, bytes: Number(u.bytes) })),
    expired: usage.rows.reduce((a, u) => a + u.expired, 0),
    files: list.rows.slice(0, PAGE).map((r) => ({
      id: r.id as string,
      kind: r.kind as string,
      type: r.file_type as string,
      bytes: Number(r.bytes),
      durationMs: r.duration_ms as number | null,
      status: r.status as string,
      createdAt: r.at as string,
      expiresAt: r.expires_at as string | null,
      past: Boolean(r.past),
      ownerName: r.owner as string | null,
      byExpert: Boolean(r.by_expert),
      orderId: r.order_id as string | null,
    })),
    nextOffset: list.rows.length > PAGE ? opts.offset + PAGE : null,
  };
}

export function registerAdminFileRoutes(app: App, deps: AppDeps) {
  app.get('/admin/media', async (c) => {
    const kind = c.req.query('kind') || undefined;
    if (kind && !Object.hasOwn(FILE_KINDS, kind)) throw new BadRequest('kind가 올바르지 않아요.');
    const offset = Number.parseInt(c.req.query('offset') ?? '0', 10);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new BadRequest('offset이 올바르지 않아요.');
    return c.json(await filesOverview(deps.db, { kind: kind as FileKind | undefined, expired: c.req.query('expired') === '1', offset }));
  });

  app.get('/admin/media/deletion-failures', async (c) => {
    const { rows } = await deps.db.query<{ id: string; purpose: string; storage_path: string; delete_attempts: number; last_delete_error: string | null; expires_at: string | null; owner: string | null }>(
      `select m.id, m.purpose, m.storage_path, m.delete_attempts, m.last_delete_error, m.expires_at::text, u.display_name as owner
         from media_files m left join users u on u.id = m.owner_id where m.status = 'delete_failed' order by m.expires_at limit 200`,
    );
    return c.json({
      files: rows.map((r) => ({ id: r.id, purpose: r.purpose, storagePath: r.storage_path, attempts: r.delete_attempts, lastError: r.last_delete_error, expiresAt: r.expires_at, owner: r.owner })),
    });
  });

  app.post('/admin/media/:id/retry-delete', async (c) => {
    const id = idParam(c, '파일이 없어요.');
    await deps.db.transaction(async (tx) => {
      const r = await tx.query(`update media_files set delete_attempts = 0 where id = $1 and status = 'delete_failed' returning id`, [id]);
      if (!r.rows.length) throw new ApiError(409, 'media.not_failed', '삭제에 실패한 파일이 아니에요.');
      await audit(tx, { actorId: c.get('user').id, action: 'media.retry_delete', targetType: 'media', targetId: id });
    });
    return c.json({ ok: true });
  });
}
