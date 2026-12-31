// 승인된 뒤 고친 학력 · 경력(웹 시안 v17 「내 정보 수정」): 운영팀이 확인할 때까지 학생 화면에는 지금 내용이 보인다.
// 고친 내용은 career_next에 따로 두고, 확인하면 career로 옮긴다. 정책값 career_edit_review를 끄면 저장하는 즉시 보인다.
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import type { Career } from './profileFields.js';
import { knownView } from './studentView.js';
import type { StudentView } from './studentView.js';

export type CareerReview = { status: 'pending' | 'returned'; note: string | null; requestedAt: string };

export type CareerNextRow = { career_next: Career | null; student_view_next: StudentView | null; career_next_at: string | null; career_next_note: string | null };
export const CAREER_NEXT_COLS = 'p.career_next, p.student_view_next, p.career_next_at::text as career_next_at, p.career_next_note';
const CLEAR = 'career_next = null, student_view_next = null, career_next_at = null, career_next_note = null';
const CLEARED: [string, unknown][] = [['career_next', null], ['student_view_next', null], ['career_next_at', null], ['career_next_note', null]];

/** 본인 화면: 고친 내용이 있으면 그것과 확인 상태를 준다 */
export function ownCareer(r: CareerNextRow & { career: Career | null; student_view: StudentView | null }) {
  if (!r.career_next_at) return { career: r.career, studentView: r.student_view, careerReview: null };
  const careerReview: CareerReview = { status: r.career_next_note ? 'returned' : 'pending', note: r.career_next_note, requestedAt: r.career_next_at };
  return { career: r.career_next, studentView: r.student_view_next ?? r.student_view, careerReview };
}

/** 빈 칸 · 칸 순서만 다른 것은 같은 내용으로 본다 */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) {
    const xs = v.map(plain).filter((x) => x !== undefined);
    return xs.length ? xs : undefined;
  }
  if (v && typeof v === 'object') {
    const xs = Object.entries(v).map(([k, x]) => [k, plain(x)] as const).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return xs.length ? Object.fromEntries(xs) : undefined;
  }
  return v === null || v === '' || v === false ? undefined : v;
}
/** 소속사(예전 칸)는 지금 가입 화면이 「연주 활동 · 소속」에 합쳐 보내므로 같은 줄로 본다 */
const merged = (c: Career | null) => c && { ...c, performing: [...new Set([...(c.performing ?? []), c.management])], management: null };
export const sameCareer = (a: Career | null, b: Career | null) => JSON.stringify(plain(merged(a))) === JSON.stringify(plain(merged(b)));

const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

/** 학력 · 경력 · 학생 화면에 보일 것을 저장할 칸. 승인된 선생님이 경력을 바꿨으면 career_next로 돌린다 */
export async function careerCols(
  tx: SqlExecutor,
  userId: string,
  input: { career?: Career | null | undefined; studentView?: StudentView | null | undefined },
): Promise<[string, unknown][]> {
  const { career, studentView: view } = input;
  if (career === undefined && view === undefined) return [];
  const direct: [string, unknown][] = [
    ...(career === undefined ? [] : ([['career', json(career)]] as [string, unknown][])),
    ...(view === undefined ? [] : ([['student_view', json(view)]] as [string, unknown][])),
  ];
  const cur = (
    await tx.query<CareerNextRow & { status: string; career: Career | null }>(
      `select p.status, p.career, ${CAREER_NEXT_COLS} from expert_profiles p where p.user_id = $1`,
      [userId],
    )
  ).rows[0];
  if (career === undefined) {
    // 보일 것만 골랐다: 확인을 기다리는 내용에도 적용하고, 지금 화면에는 이미 확인된 항목만 고른 것으로 넣는다
    return cur?.career_next_at ? [['student_view', json(knownView(cur.career, view ?? null))], ['student_view_next', json(view)]] : direct;
  }
  const hold = cur?.status === 'approved' && !sameCareer(cur.career, career) && (await getSetting<boolean>(tx, 'career_edit_review')) === true;
  if (!hold) return [...direct, ...CLEARED];
  const again = cur.career_next_at && !cur.career_next_note && sameCareer(cur.career_next, career);
  return [
    ...(view === undefined ? [] : ([['student_view_next', json(view)]] as [string, unknown][])),
    // 기다리는 내용과 같으면 순서를 지킨다
    ...(again ? [] : ([['career_next', json(career ?? {})], ['career_next_at', new Date().toISOString()], ['career_next_note', null]] as [string, unknown][])),
  ];
}

/** 확인을 기다리던 내용을 지금 내용으로 옮긴다(운영팀 확인 · 심사를 다시 신청할 때) */
export async function applyCareerNext(tx: SqlExecutor, userId: string) {
  await tx.query(
    `update expert_profiles set career = career_next, student_view = coalesce(student_view_next, student_view), ${CLEAR}
      where user_id = $1 and career_next_at is not null`,
    [userId],
  );
}

/** 화면을 거치지 않고 출신 · 출강 학교 · 교수 형태를 바로 고치면 확인을 건너뛰게 되므로, 승인된 선생님은 프로필의 경력(career)으로만 고친다 */
export async function requireCareerReviewed(db: SqlExecutor, userId: string) {
  const p = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (p?.status !== 'approved' || (await getSetting<boolean>(db, 'career_edit_review')) !== true) return;
  throw new ApiError(409, 'career_edit.review_required', '학력 · 경력은 「내 정보」에서 고치면 운영팀이 확인한 뒤 바뀌어요.');
}

type EditDocument = { id: string; kind: string; title: string; status: 'pending' | 'verified' | 'rejected' };
/** documents: 이번에 낸 증빙(확인을 기다리거나, 고친 뒤에 확인 · 반려한 것) */
export type CareerEditForAdmin = { expertId: string; displayName: string | null; requestedAt: string; note: string | null; before: Career | null; after: Career | null; documents: EditDocument[] };

/** 관리자: 고친 학력 · 경력. 기다리는 것은 오래된 순 */
export async function listCareerEdits(db: SqlExecutor, expertId?: string): Promise<CareerEditForAdmin[]> {
  const { rows } = await db.query<CareerNextRow & { user_id: string; display_name: string | null; career: Career | null; documents: EditDocument[] }>(
    `select p.user_id, u.display_name, p.career, ${CAREER_NEXT_COLS},
            coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'status', d.status) order by d.created_at)
                        from expert_documents d where d.expert_id = p.user_id and (d.status = 'pending' or d.reviewed_at >= p.career_next_at)), '[]') as documents
       from expert_profiles p join users u on u.id = p.user_id
      where p.career_next_at is not null and p.status = 'approved' and ${expertId ? 'p.user_id = $1' : 'p.career_next_note is null'}
      order by p.career_next_at limit 200`,
    expertId ? [expertId] : [],
  );
  return rows.map((r) => ({ expertId: r.user_id, displayName: r.display_name, requestedAt: r.career_next_at!, note: r.career_next_note, before: r.career, after: r.career_next, documents: r.documents }));
}
export const CAREER_EDIT_COUNT = `select count(*) from expert_profiles where career_next_at is not null and career_next_note is null and status = 'approved'`;

/** 확인하면 학생 화면에 보이고, 되돌려 보내면(사유 필수) 지금 내용이 그대로 보인다. 그 사이 선생님이 또 고쳤으면 409 */
export async function reviewCareerEdit(db: Db, adminId: string, expertId: string, input: { approve: boolean; requestedAt: string; note?: string | undefined }) {
  const note = input.note?.trim() || null;
  if (!input.approve && !note) throw new ApiError(400, 'validation', '선생님께 보낼 사유를 적어 주세요.');
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<CareerNextRow & { career: Career | null }>(
        `select p.career, ${CAREER_NEXT_COLS} from expert_profiles p where p.user_id = $1 and p.status = 'approved' for update`,
        [expertId],
      )
    ).rows[0];
    if (!cur?.career_next_at || cur.career_next_note) throw new ApiError(404, 'not_found', '확인을 기다리는 수정 내용이 없어요.');
    if (Date.parse(cur.career_next_at) !== Date.parse(input.requestedAt)) throw new ApiError(409, 'career_edit.changed', '선생님이 그 사이 다시 고쳤어요. 새로 불러와 주세요.');
    if (input.approve) await applyCareerNext(tx, expertId);
    else await tx.query('update expert_profiles set career_next_note = $2 where user_id = $1', [expertId, note]);
    await audit(tx, {
      actorId: adminId,
      action: input.approve ? 'career_edit.approve' : 'career_edit.return',
      targetType: 'expert',
      targetId: expertId,
      detail: { before: cur.career, after: cur.career_next, note },
    });
    await notify(tx, expertId, {
      kind: 'notice',
      title: input.approve ? '고친 학력 · 경력이 학생 화면에 보여요' : '고친 학력 · 경력을 확인할 수 없어요',
      body: input.approve ? '운영팀이 서류로 확인했어요.' : note!,
      link: '#/pro/profile',
    });
  });
}
