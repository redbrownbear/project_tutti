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
