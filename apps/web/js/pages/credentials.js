// 경력 서류 종류 · 유튜브 주소 읽기(선생님 가입 · 마이페이지 · 상세 공용).
import { t as tr } from "../shared/i18n.js";

export const DOC_KIND = { education: tr("credentials.001"), employment: tr("credentials.002"), award: tr("credentials.003"), other: tr("credentials.004") };

/** 유튜브 주소 → 영상 id */
export function youtubeId(url) {
  const m = /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{6,})/.exec(url ?? "");
  return m ? m[1] : null;
}
