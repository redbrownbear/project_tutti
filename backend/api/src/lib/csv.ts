/** CSV 한 칸 */
export const csvCell = (v: string | number) => {
  const s = String(v);
  // 수식으로 읽히는 값 막기 + 따옴표 처리
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
