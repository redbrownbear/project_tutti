// admin v7 "악보마켓 표시": 선생님이 적은 대표 경력 한 줄을 운영팀이 서류로 확인한다.
// 확인된 한 줄만 공개 화면(카드 · 프로필 · 악보마켓 이름 옆 괄호)에 보이고, 확인 전에는 이름만 보인다.
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { notify } from '../notifications/notify.js';
import type { CareerLineStatus } from './service.js';

export const CAREER_LINE_STATUSES = ['pending', 'verified', 'fix_requested'] as const;

export type CareerLineForAdmin = {
  expertId: string;
  displayName: string | null;
  email: string | null;
  careerLine: string;
  status: CareerLineStatus;
  note: string | null;
  reviewedAt: string | null;
  /** 운영팀이 이미 확인한 서류 수(학력 · 재직 · 입상 등) */
  verifiedDocs: number;
  categories: string[];
};

export async function listCareerLines(db: SqlExecutor, status: (typeof CAREER_LINE_STATUSES)[number]): Promise<CareerLineForAdmin[]> {
  const rows = (
    await db.query<{
      user_id: string; display_name: string | null; email: string | null; career_line: string; career_line_status: CareerLineStatus;
      career_line_note: string | null; reviewed_at: string | null; verified_docs: number; categories: string[] | null;
    }>(
      `select p.user_id, u.display_name, u.email, p.career_line, p.career_line_status, p.career_line_note,
              p.career_line_reviewed_at::text as reviewed_at,
              (select count(*)::int from expert_documents d where d.expert_id = p.user_id and d.status = 'verified') as verified_docs,
              (select array_agg(c.name order by c.sort_order, c.name) from expert_categories ec join categories c on c.id = ec.category_id
                where ec.expert_id = p.user_id) as categories
         from expert_profiles p join users u on u.id = p.user_id
        where p.career_line is not null and p.career_line_status = $1
        order by p.career_line_reviewed_at desc nulls last, u.display_name
        limit 300`,
      [status],
    )
  ).rows;
  return rows.map((r) => ({
    expertId: r.user_id,
    displayName: r.display_name,
    email: r.email,
    careerLine: r.career_line,
    status: r.career_line_status,
    note: r.career_line_note,
    reviewedAt: r.reviewed_at,
    verifiedDocs: r.verified_docs,
    categories: r.categories ?? [],
  }));
}

/** 확인(verify) 또는 수정 요청(fix, 선생님께 보낼 말 필수). 선생님이 그 사이 한 줄을 바꿨으면 409 */
export async function reviewCareerLine(
  db: Db,
  adminId: string,
  expertId: string,
  input: { action: 'verify' | 'fix'; careerLine: string; note?: string | undefined },
) {
  const note = input.note?.trim() || null;
  if (input.action === 'fix' && !note) throw new ApiError(400, 'validation', '선생님께 보낼 말을 적어 주세요.');
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ career_line: string | null }>('select career_line from expert_profiles where user_id = $1 for update', [expertId])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (!cur.career_line || cur.career_line !== input.careerLine) {
      throw new ApiError(409, 'career_line.changed', '선생님이 대표 경력 한 줄을 바꿨어요. 목록을 새로 불러와 주세요.');
    }
    await tx.query(
      `update expert_profiles set career_line_status = $2, career_line_note = $3, career_line_reviewed_at = now(), career_line_reviewed_by = $4
        where user_id = $1`,
      [expertId, input.action === 'verify' ? 'verified' : 'fix_requested', input.action === 'fix' ? note : null, adminId],
    );
    await audit(tx, {
      actorId: adminId,
      action: input.action === 'verify' ? 'career_line.verify' : 'career_line.fix_request',
      targetType: 'expert',
      targetId: expertId,
      detail: { careerLine: cur.career_line, note },
    });
    if (input.action === 'fix') {
      await notify(tx, expertId, { kind: 'notice', title: '대표 경력 한 줄을 확인할 수 없어요', body: note, link: '#/pro/profile' });
    }
  });
}
