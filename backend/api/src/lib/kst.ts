// 한국 시간(KST, UTC+9 · 일광절약 없음) 계산 도우미. 날짜 문자열은 YYYY-MM-DD.

export const KST_MS = 9 * 3600_000;
export const DAY_MS = 86_400_000;

/** 날짜 모양(YYYY-MM-DD). 달력에 있는 날인지까지 보려면 isYmd */
export const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** 달력에 있는 날짜인지(2026-02-31은 아니다) */
export function isYmd(s: string): boolean {
  if (!YMD.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** 그 순간의 한국 날짜(YYYY-MM-DD) */
export function kstDate(t: number | Date): string {
  return new Date(+t + KST_MS).toISOString().slice(0, 10);
}
/** 한국 시각 → ISO(UTC) */
export function kstAt(date: string, hour: number, minute = 0): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d, hour, minute) - KST_MS);
}
/** 한국 시각의 시(0~23) · 분 */
export function kstHourMin(t: number | Date): { hour: number; minute: number } {
  const d = new Date(+t + KST_MS);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
