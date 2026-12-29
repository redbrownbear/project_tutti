// 공개 설정 · 이름 가리기(앱 v14): 승인된 선생님이 사유와 함께 신청하고 관리자가 승인 · 반려한다.
// 승인되면 공개 화면에서 이름을 "윤OO"로 가리고 사진을 숨긴다(학력 · 경력은 그대로 공개).
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { notify } from '../notifications/notify.js';
import { maskName } from './publicName.js';

export const ANON_REASONS = { dual_job: '겸직 규정', org_rule: '소속 단체 규정', safety: '신변 보호', other: '기타' } as const;
export type AnonReason = keyof typeof ANON_REASONS;
export type AnonStatus = 'none' | 'pending' | 'approved' | 'rejected' | 'revoked';

export type Anonymity = {
  status: AnonStatus;
  reason: AnonReason | null;
  detail: string | null;
  fileId: string | null;
  requestedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  /** 승인되면 보일 이름 */
  maskedName: string | null;
};



type Row = {
  anon_status: AnonStatus;
  anon_reason: AnonReason | null;
  anon_detail: string | null;
  anon_file_id: string | null;
  anon_requested_at: string | null;
  anon_reviewed_at: string | null;
  anon_review_note: string | null;
  display_name: string | null;
};

const COLS = `p.anon_status, p.anon_reason, p.anon_detail, p.anon_file_id, p.anon_requested_at::text, p.anon_reviewed_at::text,
              p.anon_review_note, u.display_name`;
const toAnon = (r: Row): Anonymity => ({
  status: r.anon_status,
  reason: r.anon_reason,
  detail: r.anon_detail,
  fileId: r.anon_file_id,
  requestedAt: r.anon_requested_at,
  reviewedAt: r.anon_reviewed_at,
  reviewNote: r.anon_review_note,
  maskedName: maskName(r.display_name),
});

export async function getAnonymity(db: SqlExecutor, expertId: string): Promise<Anonymity> {
  const r = (await db.query<Row>(`select ${COLS} from expert_profiles p join users u on u.id = p.user_id where p.user_id = $1`, [expertId])).rows[0];
  if (!r) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  return toAnon(r);
}

export async function requestAnonymity(
  db: Db,
  expertId: string,
  input: { reason: AnonReason; detail: string; fileId?: string | undefined; agree: true },
): Promise<Anonymity> {
  await db.transaction(async (tx) => {
    const p = (
      await tx.query<{ status: string; anon_status: AnonStatus }>('select status, anon_status from expert_profiles where user_id = $1 for update', [expertId])
    ).rows[0];
    if (!p) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (p.status !== 'approved') throw new ApiError(409, 'anonymity.not_approved', '선생님 승인 뒤에 신청할 수 있어요.');
    if (p.anon_status === 'pending' || p.anon_status === 'approved') {
      throw new ApiError(409, 'anonymity.exists', p.anon_status === 'pending' ? '이미 검토 중이에요.' : '이미 이름을 가리고 있어요.');
    }
    if (input.fileId) {
      const f = (
        await tx.query<{ ok: boolean }>(
          `select owner_id = $2 and purpose = 'verification' and status = 'uploaded' as ok from media_files where id = $1`,
          [input.fileId, expertId],
        )
      ).rows[0];
      if (!f?.ok) throw new ApiError(400, 'validation', '증빙 파일을 다시 올려 주세요.');
    }
    await tx.query(
      `update expert_profiles set anon_status = 'pending', anon_reason = $2, anon_detail = $3, anon_file_id = $4,
              anon_requested_at = now(), anon_reviewed_at = null, anon_reviewed_by = null, anon_review_note = null
        where user_id = $1`,
      [expertId, input.reason, input.detail, input.fileId ?? null],
    );
  });
  return getAnonymity(db, expertId);
}

/** 신청 철회(검토 중) 또는 가리기 끄기(승인됨) */
export async function cancelAnonymity(db: Db, expertId: string): Promise<Anonymity> {
  await db.query(
    `update expert_profiles set anon_status = 'none', anon_reviewed_at = null, anon_reviewed_by = null, anon_review_note = null
      where user_id = $1 and anon_status in ('pending', 'approved', 'rejected', 'revoked')`,
    [expertId],
  );
  return getAnonymity(db, expertId);
}

export type AnonRequestForAdmin = Anonymity & { expertId: string; displayName: string | null; email: string | null };

export async function listAnonymityRequests(db: SqlExecutor, status: AnonStatus = 'pending'): Promise<AnonRequestForAdmin[]> {
  const rows = (
    await db.query<Row & { user_id: string; email: string | null }>(
      `select p.user_id, u.email, ${COLS} from expert_profiles p join users u on u.id = p.user_id
        where p.anon_status = $1 order by p.anon_requested_at desc nulls last limit 200`,
      [status],
    )
  ).rows;
  return rows.map((r) => ({ ...toAnon(r), expertId: r.user_id, displayName: r.display_name, email: r.email }));
}

export async function reviewAnonymity(db: Db, adminId: string, expertId: string, input: { approve: boolean; note?: string | undefined }) {
  await db.transaction(async (tx) => {
    const cur = (await tx.query<{ anon_status: AnonStatus }>('select anon_status from expert_profiles where user_id = $1 for update', [expertId])).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.anon_status !== 'pending') throw new ApiError(409, 'anonymity.not_pending', '검토 중인 신청이 아니에요.');
    if (!input.approve && !input.note?.trim()) throw new ApiError(400, 'validation', '반려 사유를 적어 주세요.');
    await tx.query(
      `update expert_profiles set anon_status = $2, anon_reviewed_at = now(), anon_reviewed_by = $3, anon_review_note = $4 where user_id = $1`,
      [expertId, input.approve ? 'approved' : 'rejected', adminId, input.note?.trim() || null],
    );
    await audit(tx, { actorId: adminId, action: input.approve ? 'anonymity.approve' : 'anonymity.reject', targetType: 'expert', targetId: expertId, detail: { note: input.note ?? null } });
    await notify(tx, expertId, {
      kind: 'notice',
      title: input.approve ? '이름 가리기 신청이 승인됐어요' : '이름 가리기 신청이 반려됐어요',
      body: input.note ?? null,
      link: '#/pro/profile',
    });
  });
  return getAnonymity(db, expertId);
}

/** 운영팀이 승인된 이름 가리기를 실명으로 되돌린다(사유가 사실과 다를 때 등 · admin v7). 선생님은 다시 신청할 수 있다. */
export async function revokeAnonymity(db: Db, adminId: string, expertId: string, note: string) {
  if (!note.trim()) throw new ApiError(400, 'validation', '되돌리는 이유를 적어 주세요.');
  await db.transaction(async (tx) => {
    const cur = (await tx.query<{ anon_status: AnonStatus }>('select anon_status from expert_profiles where user_id = $1 for update', [expertId])).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.anon_status !== 'approved') throw new ApiError(409, 'anonymity.not_approved', '이름을 가리고 있는 선생님이 아니에요.');
    await tx.query(
      `update expert_profiles set anon_status = 'revoked', anon_reviewed_at = now(), anon_reviewed_by = $2, anon_review_note = $3 where user_id = $1`,
      [expertId, adminId, note.trim()],
    );
    await audit(tx, { actorId: adminId, action: 'anonymity.revoke', targetType: 'expert', targetId: expertId, detail: { note: note.trim() } });
    await notify(tx, expertId, { kind: 'notice', title: '이름 가리기가 해제돼 실명으로 보여요', body: note.trim(), link: '#/pro/profile' });
  });
  return getAnonymity(db, expertId);
}
