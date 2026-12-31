// 고객정보 확인 — 주문(코멘트 신청 · 악보 구매)을 만들기 전에 부른다. 저장 · 조회는 service.ts
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

/**
 * 고객정보를 받기 시작했는지(정책 customer_info_from). 처리방침을 시행 7일 전에 알려야 해서, 그 전에는 고객정보 ·
 * 영어 이름 · 닉네임 · 배우고 싶은 음악을 받지도 저장하지도 않는다. 값이 없으면 받는다.
 */
export async function customerInfoOpen(db: SqlExecutor): Promise<boolean> {
  const from = await getSetting<string>(db, 'customer_info_from');
  return typeof from !== 'string' || !(Date.now() < Date.parse(from));
}

/** 만 14세 미만일 수 있는 태어난 해인지(한국 시간 올해 기준, 태어난 해만 알므로 넉넉히) */
export function mayBeUnder14(birthYear: number, now = new Date()): boolean {
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(now));
  return year - birthYear <= 14;
}

/**
 * 주문(코멘트 신청 · 악보 구매)을 만들기 전 확인: 고객정보(가입한 사람 · 생년월일 · 휴대폰 · 이메일, 보호자면 보호자 성명)가 있어야 한다.
 * 가입 때는 「나중에 하기」로 미룰 수 있어 여기서 막는다(12.27 시안). 화면은 이 전에 고객정보 창을 띄운다.
 * 예전에 태어난 해만 확인한 회원은 만 14세가 넘었으면 그대로 받는다(화면 askCustomer와 같은 기준). 정책 customer_info_required가 꺼져 있으면 확인하지 않는다.
 */
export async function assertCustomerInfo(tx: SqlExecutor, userId: string): Promise<void> {
  if ((await getSetting<boolean>(tx, 'customer_info_required')) === false) return;
  const u = (
    await tx.query<{ complete: boolean; birth_year: number | null; confirmed: boolean }>(
      `select (joined_by is not null and birth_date is not null and phone is not null and coalesce(contact_email, email) is not null
               and (joined_by = 'self' or guardian_name is not null)) as complete,
              birth_year, age_confirmed_at is not null as confirmed
         from users where id = $1`,
      [userId],
    )
  ).rows[0];
  if (!u || u.complete) return;
  if (u.confirmed && u.birth_year !== null && !mayBeUnder14(u.birth_year)) return;
  throw new ApiError(409, 'user.customer_required', '고객정보(생년월일 · 연락처)를 먼저 입력해 주세요.');
}
