// 이름 가리기(앱 v14) 공개 이름 규칙 한 곳. 다른 모듈을 부르지 않는 잎 모듈이라 어디서든 가져다 쓴다.

/** "윤서연" → "윤OO". 이름이 없으면 null */
export function maskName(name: string | null): string | null {
  if (!name) return null;
  const first = [...name.trim()][0];
  return first ? `${first}OO` : null;
}

/** 선생님에게 보이는 학생 이름: "김하윤" → "김*윤", 두 글자는 "김*". 이름이 없으면 null */
export function maskStudentName(name: string | null): string | null {
  const c = [...(name ?? '').trim()];
  if (!c.length) return null;
  return c.length < 3 ? `${c[0]}*` : `${c[0]}${'*'.repeat(Math.min(c.length - 2, 3))}${c.at(-1)}`;
}

/** SQL 조건: 노출 중지한 선생님이 아니다. id = 선생님 id 열 */
export const notHiddenSql = (id: string) => `not exists (select 1 from expert_profiles hp where hp.user_id = ${id} and hp.hidden_at is not null)`;

/** SQL에서 공개 이름(이름 가리기 승인이면 첫 글자 + OO). p = expert_profiles 별칭, u = users 별칭 */
export const publicNameSql = (p = 'p', u = 'u') =>
  `(case when ${p}.anon_status = 'approved' then left(btrim(${u}.display_name), 1) || 'OO' else ${u}.display_name end)`;
