// 선생님 사업자 정보(2026-12-16 토스페이먼츠 입점 심사 보완): 사업자등록증이 있는 선생님만 입점한다.
// 선생님이 사업자등록번호 · 상호 · 대표자 · 사업자등록증 파일을 넣고, 운영팀이 선생님 심사를 승인할 때 함께 확인한다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

export type ExpertBusiness = {
  /** 숫자 10자리(하이픈 없음) */
  number: string;
  name: string;
  owner: string;
  fileId: string;
  /** 운영팀이 심사 승인하며 확인한 때(아직이면 null) */
  verifiedAt: string | null;
};

/** 정책값 teacher_business_required — 켜져 있을 때만 확인한다(0072 기본 끔, 가입 화면을 만든 뒤 켠다) */
export async function businessRequired(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'teacher_business_required')) === true;
}

/** 사업자등록번호 검증 숫자(국세청 규칙: 가중치 1,3,7,1,3,7,1,3,5) */
export function validBusinessNumber(raw: string): boolean {
  const d = raw.replace(/-/g, '');
  if (!/^[0-9]{10}$/.test(d)) return false;
  const n = [...d].map(Number);
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = w.reduce((a, x, i) => a + x * n[i]!, 0);
  sum += Math.floor((n[8]! * 5) / 10);
  return (10 - (sum % 10)) % 10 === n[9];
}

type Row = { biz_number: string | null; biz_name: string | null; biz_owner: string | null; biz_file_id: string | null; biz_verified_at: string | null };
export const BUSINESS_COLS = 'p.biz_number, p.biz_name, p.biz_owner, p.biz_file_id, p.biz_verified_at::text as biz_verified_at';

export function toBusiness(r: Row): ExpertBusiness | null {
  if (!r.biz_number || !r.biz_name || !r.biz_owner || !r.biz_file_id) return null;
  return { number: r.biz_number, name: r.biz_name, owner: r.biz_owner, fileId: r.biz_file_id, verifiedAt: r.biz_verified_at };
}

export async function getBusiness(db: SqlExecutor, expertId: string): Promise<ExpertBusiness | null> {
  const r = (await db.query<Row>(`select ${BUSINESS_COLS} from expert_profiles p where p.user_id = $1`, [expertId])).rows[0];
  return r ? toBusiness(r) : null;
}

/**
 * 사업자 정보 저장. 작성 중 · 반려일 때만 고칠 수 있다(검토 중 · 정지는 막고,
 * 승인된 뒤에는 확인을 마친 정보라 바꾸려면 고객센터로).
 */
export async function setBusiness(
  db: Db,
  expertId: string,
  input: { number: string; name: string; owner: string; fileId: string },
): Promise<ExpertBusiness> {
  const number = input.number.replace(/-/g, '');
  if (!validBusinessNumber(number)) throw new ApiError(400, 'business.invalid_number', '사업자등록번호를 다시 확인해 주세요.');
  await db.transaction(async (tx) => {
    const p = (await tx.query<{ status: string }>('select status from expert_profiles where user_id = $1 for update', [expertId])).rows[0];
    if (!p) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (p.status === 'pending') throw new ApiError(409, 'expert.under_review', '검토 중에는 고칠 수 없어요.');
    if (p.status === 'suspended') throw new ApiError(403, 'expert.suspended', '정지된 프로필이에요.');
    if (p.status === 'approved') throw new ApiError(409, 'business.locked', '확인을 마친 사업자 정보는 고객센터로 바꿔 주세요.');
    const f = (
      await tx.query<{ ok: boolean }>(
        `select owner_id = $2 and purpose = 'verification' and status = 'uploaded' as ok from media_files where id = $1`,
        [input.fileId, expertId],
      )
    ).rows[0];
    if (!f?.ok) throw new ApiError(400, 'validation', '사업자등록증 파일을 다시 올려 주세요.');
    await tx.query(
      `update expert_profiles set biz_number = $2, biz_name = $3, biz_owner = $4, biz_file_id = $5,
              biz_verified_at = null, biz_verified_by = null
        where user_id = $1`,
      [expertId, number, input.name.trim(), input.owner.trim(), input.fileId],
    );
  });
  return (await getBusiness(db, expertId))!;
}

/** 심사 신청 · 승인 전: 정책이 켜져 있으면 사업자 정보가 있어야 한다 */
export async function requireBusiness(tx: SqlExecutor, expertId: string, message: string) {
  if (!(await businessRequired(tx))) return;
  if (!(await getBusiness(tx, expertId))) throw new ApiError(400, 'expert.business_required', message);
}
