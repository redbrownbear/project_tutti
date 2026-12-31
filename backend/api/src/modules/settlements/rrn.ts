/**
 * 주민등록번호(외국인등록번호) — 원천징수 · 지급명세서 제출에만 쓴다.
 *  - 정책 tax_rrn_open이 켜져 있을 때만 받는다(세무사 확인 · 처리방침 시행 뒤 켠다).
 *  - 원문은 계좌번호와 같은 서버 키로 암호화해 두고, 푸는 곳은 세금 신고 자료 내려받기(관리자, 감사 기록) 하나뿐이다.
 *  - 화면 · API 응답에는 생년월일 뒤를 가린 값만 준다.
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { getSetting } from '../../lib/settings.js';
import { KST } from '../../lib/sql.js';

export async function rrnOpen(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'tax_rrn_open')) === true;
}

/** 뒤 7자리의 첫 숫자 → 태어난 세기 */
const CENTURY: Record<string, number> = { '9': 1800, '0': 1800, '1': 1900, '2': 1900, '5': 1900, '6': 1900, '3': 2000, '4': 2000, '7': 2000, '8': 2000 };

/**
 * 형식을 확인한다. 2020년 10월부터 새로 받는 번호는 뒷자리가 임의 번호라 검증 숫자로 거르지 않고, 생년월일이 실제 날짜인지만 본다.
 */
export function parseRrn(input: string, now = Date.now()): { digits: string; masked: string; foreigner: boolean } | null {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^\d{13}$/.test(digits)) return null;
  const y = CENTURY[digits[6]!]! + Number(digits.slice(0, 2));
  const m = Number(digits.slice(2, 4));
  const d = Number(digits.slice(4, 6));
  const born = new Date(Date.UTC(y, m - 1, d));
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== m - 1 || born.getUTCDate() !== d || born.getTime() > now) return null;
  return { digits, masked: `${digits.slice(0, 6)}-*******`, foreigner: '5678'.includes(digits[6]!) };
}

/** 지급한 적이 없으면 신고에 쓸 일이 없다 → 탈퇴할 때 바로 지운다. 지급한 적이 있으면 보관 기간 뒤 purgeRrn이 지운다 */
export async function clearRrnOnWithdraw(tx: SqlExecutor, userId: string): Promise<void> {
  await tx.query(
    `update expert_tax_profiles set rrn_enc = null, rrn_masked = null
      where user_id = $1 and not exists (select 1 from payouts where expert_id = $1 and provider = 'bank' and status = 'completed')`,
    [userId],
  );
}

/**
 * 보관 기간이 지난 주민등록번호를 지운다(/jobs/files). 마지막 지급의 다음 해 3월 말(지급명세서 제출 기한 뒤)부터 정책 rrn_retention_years년.
 * 활동 중인 선생님은 다음 지급에 다시 쓰므로 두고, 탈퇴했거나 정지된 선생님 것만 지운다.
 */
export async function purgeRrn(db: SqlExecutor): Promise<number> {
  const years = await getSetting<number>(db, 'rrn_retention_years');
  if (!years) return 0;
  const { rows } = await db.query<{ user_id: string }>(
    `update expert_tax_profiles t set rrn_enc = null, rrn_masked = null
      where t.rrn_enc is not null
        and exists (select 1 from expert_profiles p where p.user_id = t.user_id and p.status = 'suspended')
        and not exists (
          select 1 from payouts o
           where o.expert_id = t.user_id and o.provider = 'bank'
             and (o.status in ('pending', 'reviewing', 'approved', 'processing', 'unknown')
                  or (o.status = 'completed'
                      and date_trunc('year', o.completed_at ${KST}) + make_interval(years => 1 + $1::int, months => 3) > now() ${KST})))
     returning t.user_id`,
    [years],
  );
  return rows.length;
}
