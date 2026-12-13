// 이름 가리기(앱 v14) 공개 이름 규칙 한 곳. 다른 모듈을 부르지 않는 잎 모듈이라 어디서든 가져다 쓴다.

/** "윤서연" → "윤OO". 이름이 없으면 null */
export function maskName(name: string | null): string | null {
  if (!name) return null;
  const first = [...name.trim()][0];
  return first ? `${first}OO` : null;
}

/** SQL에서 공개 이름(이름 가리기 승인이면 첫 글자 + OO). p = expert_profiles 별칭, u = users 별칭 */
export const publicNameSql = (p = 'p', u = 'u') =>
  `(case when ${p}.anon_status = 'approved' then left(btrim(${u}.display_name), 1) || 'OO' else ${u}.display_name end)`;
