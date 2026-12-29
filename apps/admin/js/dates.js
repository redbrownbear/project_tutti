// 관리자 화면의 날짜 표기(시안 어드민 v8): 2026-12-07, 2026-12-07 11:48. 표 안에서는 올해면 해를 빼고 12-07 11:48.
import { dateText as shared } from "./shared/ui.js";

export const dateText = (iso, withTime = false) => shared(iso, withTime).replaceAll(".", "-");
/** 표 안의 날짜 · 시각 */
export function stampText(iso) {
  const s = dateText(iso, true);
  return s.startsWith(`${new Date(Date.now() + 9 * 3600_000).getUTCFullYear()}-`) ? s.slice(5) : s;
}
