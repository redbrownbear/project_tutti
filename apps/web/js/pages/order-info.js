// 신청 정보(웹 v17): 신청 화면의 목표별 칸과, 그 내용을 학생 · 선생님 화면에 같은 이름표로 보여 주는 조각.
// 예전 주문(칸 없이 note 글만 있는 것)은 「남긴 메모」로 그대로 보인다.
import { imslpText } from "../imslp.js";
import { api } from "../api.js";
import { levelName } from "../onboarding.js";
import { t } from "../shared/i18n.js";
import { bytesText, html, raw, won } from "../shared/ui.js";

// 서버에 저장하는 값과 화면 글자
export const TRACKS = [["susi", t("v16.rq_track_1")], ["jeongsi", t("v16.rq_track_2")], ["arts_school", t("v16.rq_track_3")], ["transfer", t("v16.rq_track_4")]];
export const CUR_SCHOOLS = [["elementary", t("v16.rq_cur_1")], ["middle", t("v16.rq_cur_2")], ["high", t("v16.rq_cur_3")], ["univ", t("v16.rq_cur_4")], ["none", t("v16.rq_cur_5")]];
const PURPOSE = { univ_exam: "purpose.univ_exam", arts_school_exam: "purpose.arts_school_exam", competition: "schedule.competition", recital: "purpose.recital", hobby: "purpose.hobby", other: "media.other" };
const labelOf = (list, v) => list.find(([k]) => k === v)?.[1] ?? v ?? "";

/** 고른 목표 → 더 묻는 칸. exam 입시 · contest 콩쿠르 · 대회 · perform 연주 · 오디션 · "" 없음. school = 다니는 학교도 묻는지 */
export function goalFields(goal = "") {
  const kind = /입시/.test(goal) ? "exam" : /콩쿠르|대회/.test(goal) ? "contest" : /연주|공연|오디션|발표/.test(goal) ? "perform" : "";
  return { kind, school: !!goal && !/취미|처음|다시 시작|기초|꾸준히|수준급/.test(goal) };
}

/** 선생님이 답할 질문들. 예전 제출물은 note 한 덩어리를 질문 하나로 본다 */
export const questionsOf = (s) => s?.request?.questions ?? (!s?.request && s?.note ? [s.note] : []);

/** 질문마다 그 답(questionNo). 번호 없는 글은 loose(예전 코멘트는 답 하나를 통째로 썼다) */
export function pairAnswers(s, texts) {
  const qs = questionsOf(s);
  const pairs = qs.map((q, i) => ({ q, a: texts.find((c) => c.questionNo === i + 1) ?? null }));
  return { pairs, loose: texts.filter((c) => !(c.questionNo >= 1 && c.questionNo <= qs.length)), numbered: texts.some((c) => c.questionNo) };
}

/** 신청 정보 → [이름표, 값]. 목표에 맞는 칸은 비어 있어도 넣는다(값 "") */
export function goalRows(s, piece) {
  const r = s?.request;
  const rows = [[t("v17c.k_piece"), piece ?? ""]];
  if (!r) {
    if (s?.piece?.purpose) rows.push([t("v17c.k_goal"), t(PURPOSE[s.piece.purpose] ?? "media.other")]);
    return rows;
  }
  const g = r.goal ?? "";
  const f = goalFields(g);
  const age = r.age ? t("v17c.v_age", { n: r.age }) : "";
  rows.push([t("v17c.k_goal"), g ? levelName(r.goalGroup, g) : ""]);
  if (f.kind === "exam") rows.push([t("v17c.k_schools"), (r.schools ?? []).join(", ")], [t("v17c.k_track"), labelOf(TRACKS, r.track)], [t("v17c.k_age"), age]);
  else if (f.kind === "contest") rows.push([/대회/.test(g) ? t("v17c.k_contest") : t("v17c.k_con"), r.eventName], [t("v17c.k_date"), r.eventDate], [t("v17c.k_part"), r.eventPart], [t("v17c.k_age"), age]);
  else if (f.kind === "perform") rows.push([/오디션/.test(g) ? t("v17c.k_audition") : t("v17c.k_perf"), r.eventName], [t("v17c.k_date"), r.eventDate]);
  if (f.school) rows.push([t("v17c.k_cur"), labelOf(CUR_SCHOOLS, r.currentSchool)]);
  return rows;
}

/** 선생님 화면 맨 위 「곡 · 목표」 칸. 안 적은 칸은 뺀다. 예전 주문은 메모를 함께 */
export function goalCard(s, piece) {
  if (!s) return "";
  const rows = goalRows(s, piece).filter(([, v]) => v);
  if (rows.length && piece) rows[0][0] = t("po.acc_piece");
  if (s.media?.faceBlur) rows.push([t("v17c.k_face"), t("v17c.v_face")]);
  const memo = !s.request && s.note ? s.note : "";
  return html`<div class="pn w17gm"><h3>${t("v17c.gm_title")} <small>${t("v17c.gm_sub")}</small></h3><dl class="oddl">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}${memo ? html`<dt>${t("v17c.k_memo")}</dt><dd class="pre">${memo}</dd>` : ""}</dl></div>`;
}

const none = () => html`<i>${t("v17c.v_none")}</i>`;
const kv = (rows) => html`<dl>${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v || none()}</dd>`)}</dl>`;
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

function fileRow(tag, name, small, act) {
  return html`<div class="f"><span>${tag}</span><div><b>${name}</b><small>${small}</small></div>${act ?? ""}</div>`;
}
function perfRow(s, len, orig = false, again = false) {
  const m = s.media;
  const audio = m.fileType === "audio";
  const sec = m.durationMs ? m.durationMs / 1000 : len;
  const face = m.fileType === "video" || s.youtube ? t(m.faceBlur ? "v17c.sent_face" : "v17c.sent_face_no") : audio ? t("v17c.sent_audio_only") : "";
  const small = [...(again ? [t("v17c.sent_re")] : [sec ? t("v17c.sent_len", { len: mmss(sec) }) : "", face]), m.expired ? t("viewer.expired") : ""].filter(Boolean).join(" · ");
  // 영상 · 녹음 파일은 서버에서 흘려 보내지 않는다(2026-12-11 결정) — 유튜브만 바로 열고, 올린 파일은 원본 내려받기만(횟수 제한)
  const act = s.youtube
    ? html`<a class="b sm" href="${s.youtube.url}" target="_blank" rel="noopener">${t("v17c.sent_play")}</a>`
    : orig && !m.expired && (audio || m.fileType === "video") ? html`<button type="button" class="b sm" data-w17orig="${m.id}">${t("v17d.rs_orig")}</button>` : "";
  return fileRow(audio ? t("v17c.sent_audio") : t("v17c.sent_video"), s.youtube ? t("w16c.up_youtube") : m.fileName ? m.fileName : audio ? t("w16c.up_audio") : t("w16c.up_video"), small, act);
}
const scoreRow = (s, again = false) => {
  const f = s.scoreImslp;
  if (f) return fileRow(t("v17c.sent_score"), f.name, `IMSLP · ${imslpText(f)}`, html`<a class="b sm" href="${f.url}" target="_blank" rel="noopener noreferrer">${t("im.open")}</a>`);
  return s.score ? fileRow(t("v17c.sent_score"), s.score.fileName || t("w16c.up_score"), [s.score.pageCount ? t("v17d.pages_n", { n: s.score.pageCount }) : "", ...(again ? [t("v17c.sent_re")] : [s.score.fileType === "document" ? "PDF" : "", bytesText(s.score.fileSize)]), s.score.expired ? t("viewer.score_expired") : ""].filter(Boolean).join(" · "),
    s.score.expired ? "" : html`<button type="button" class="b sm" data-w17file="${s.score.id}">${t("v17c.sent_view")}</button>`) : "";
};

/** 클래시카서울(녹음 · 홀 연습) 안내. card = 결과 화면 배너 · lnk = 신청 화면 한 줄. 시안 v17의 예약 주소를 새 창으로 연다 */
export const classicaCard = (kind = "card") => (kind === "lnk"
  ? html`<p class="w17cs">${t("v17d.cs_ask")} <a href="https://classicaseoul.com" target="_blank" rel="noopener noreferrer">${t("v17d.cs_go")} ›</a></p>`
  : html`<a class="w2ad" href="https://classicaseoul.com" target="_blank" rel="noopener noreferrer"><div><small>CLASSICA SEOUL · ${t("v17d.cs_at")}</small><b>${t("v17d.cs_title")}</b><span class="w2adc">${[1, 2, 3, 4].map((i) => html`<i>${t(`v17d.cs_${i}`)}</i>`)}</span></div></a>`);

/** 학생 「신청할 때 보낸 내용」 접힘 칸. subs = 제출물 전부(처음 + 다시 올린 것). orig = 올린 연주 원본 내려받기 단추를 둔다 */
export function sentFold(o, subs, piece, md, orig = false) {
  const list = [...subs].sort((a, b) => a.seq - b.seq);
  const s = list[0];
  if (!s) return "";
  const last = list[list.length - 1];
  const qs = questionsOf(s);
  const len = o.service?.length;
  const q = s.request ? qs : [];
  const again = list.slice(1).map((x) => html`<h4>${t("v17c.sent_again")} <small>${md(x.createdAt)}</small></h4>${x.carried?.score ? "" : scoreRow(x, true)}${x.carried?.media ? "" : perfRow(x, undefined, orig, true)}${x.resubmitNote ? kv([[t("v17c.re_msg"), x.resubmitNote]]) : ""}`);
  return html`<section class="pn w17rq"><button type="button" class="hd" data-w17fold aria-expanded="false"><span><b>${t("v17c.sent_title")}</b><small>${t("v17c.sent_sub", { n: q.length })}</small></span><em>${t("v17c.sent_open")}</em></button>
    <div class="bd" hidden><h4>${t("v17c.sent_files")}</h4>${perfRow(s, len?.durationSec, orig)}${scoreRow(s)}${again}
      <h4>${t("v17c.gm_title")}</h4>${kv([...goalRows(last, piece), ...(!s.request && s.note ? [[t("v17c.k_memo"), html`<span class="pre">${s.note}</span>`]] : [])])}
      ${s.request || !s.note ? html`<h4>${t("v17c.sent_q")}</h4>${q.length ? html`<ol class="q">${q.map((x) => html`<li>${x}</li>`)}</ol>` : html`<p class="no">${t("v17c.sent_noq")}</p>`}` : ""}
      <h4>${t("v17c.sent_etc")}</h4>${kv([[t("v17c.sent_name"), last.anonymous ? t("v17c.sent_anon") : t("submit.my_name")], [t("v17c.sent_scores"), last.wantScores ? t("v17c.sent_scores_y") : t("v17c.sent_scores_n")]])}
      <h4>${t("v17c.sent_pay")}</h4>${kv([[t("v17c.sent_date"), md(o.createdAt)], [t("v17c.sent_amount"), `${won(o.amountKrw)}${len?.extraKrw ? ` ${t("v17c.sent_extra", { min: len.includedMin, amount: won(len.extraKrw) })}` : ""}`], ...(o.payMethod ? [[t("mk.pay_method"), o.payMethod]] : []), [t("v17c.sent_no"), o.id.slice(0, 8).toUpperCase()]])}</div></section>`;
}
/** 접힘 칸 펼치기 · 올린 악보 보기. 화면에 한 번만 건다 */
export function bindFold(root) {
  root.addEventListener("click", async (e) => {
    const h = e.target.closest("[data-w17fold]");
    if (h) {
      const open = h.getAttribute("aria-expanded") !== "true";
      h.setAttribute("aria-expanded", String(open));
      h.nextElementSibling.hidden = !open;
      h.querySelector("em").textContent = open ? t("v17c.sent_close") : t("v17c.sent_open");
      return;
    }
    const f = e.target.closest("[data-w17file],[data-w17orig]");
    if (!f || f.disabled) return;
    f.disabled = true;
    try {
      if (f.dataset.w17orig) {
        // 원본 내려받기는 횟수가 정해져 있다 — 받은 뒤 남은 횟수를 단추에 적는다
        const a = await api.mediaAccess(f.dataset.w17orig, true);
        const left = a.downloads?.remaining ?? null;
        if (left !== null) f.textContent = left > 0 ? t("viewer.download_left", { n: left }) : t("viewer.download_used");
        location.href = a.url;
        if (left === 0) return;
      } else window.open((await api.mediaAccess(f.dataset.w17file)).url, "_blank", "noopener");
    } catch (err) {
      (await import("../shared/ui.js")).toast(err?.message ?? t("common.failed"));
    }
    f.disabled = false;
  });
}

/** "[굵게]"를 <b>로 */
export const boldText = (s) => raw(String(s).split(/\[([^\]]*)\]/).map((x, i) => String(i % 2 ? html`<b>${x}</b>` : html`${x}`)).join(""));
/** 시간(정책값) → "5일" / "36시간" */
export const periodText = (h) => (typeof h !== "number" || h <= 0 ? "" : h >= 24 && h % 24 === 0 ? t("unit.days", { n: h / 24 }) : t("unit.hours", { n: h }));
