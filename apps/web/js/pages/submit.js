// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
// 영상은 파일 대신 유튜브 링크로 낼 수 있다(선생님이 화면 안에서 재생).
// 웹 시안 v17(2026-12-27): 맨 위 체크 한 줄(익명으로 신청 · 얼굴 모자이크) + 설명 한 줄 → ① 연주 영상(파일 / 유튜브 링크 탭, 길이는 재생기로 잰다)
// ② 악보(악보 검색 · 내 기기) ③ 곡 · 목표(목표별 추가 정보) ④ 질문 ⑤ 점수 → 결제 단계로.
// 얼굴 모자이크(서버가 자동으로 가림)는 켜져 있는 환경에서만 체크가 나온다(GET /policies/upload). 켜고 영상을 고르면 바로 올려 얼굴을 가리고,
// 가린 영상을 끝까지 보고 확인해야 다음으로 간다. 유튜브 링크는 가릴 수 없다. 꺼진 환경에서는 직접 가린 영상을 올린다.
import { api } from "../api.js";
import { isAudioFile, mediaDuration, playAccept, uploadMedia, uploadOne } from "../upload.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { bytesText, confirmDialog, html, raw, state, toast, view, won, wonHtml } from "../shared/ui.js";
import { t as tr } from "../shared/i18n.js";
import { pickImslp } from "../imslp.js";
import { go } from "../router.js";
import { youtubeDuration, youtubeIdOf } from "../youtube.js";
import { LEVELS, TYPES, levelName } from "../onboarding.js";
import { facePhoto } from "./v6-parts.js";
import { CUR_SCHOOLS, TRACKS, boldText as bold, classicaCard, goalFields, periodText } from "./order-info.js";

// 처음 올릴 때만 이 화면을 쓴다. 선생님이 자료를 다시 요청한 주문은 주문 상세의 「자료 다시 올리기」(order-reup.js)에서 바꿀 것만 올린다
const OPEN = ["waiting_submission"];
/** 생년월일 → 만 나이(한국 날짜 기준). 모르면 null */
function ageOf(birth) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth ?? "");
  if (!m) return null;
  const now = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const n = Number(now.slice(0, 4)) - Number(m[1]) - (now.slice(5) < `${m[2]}-${m[3]}` ? 1 : 0);
  return n >= 1 && n <= 120 ? n : null;
}
// 코멘트는 결제 전에 먼저 올린다(영상 길이로 금액이 정해짐, 2026-12-10 회의)
const canUpload = (o) => OPEN.includes(o.status) || (o.status === "pending_payment" && (o.service?.kind ?? "crit") === "crit");
/** "3:25" · "3분 25초" → 초(모르면 null) */
export function parseLength(v) {
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{1,3}):([0-5]?\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/^(?:(\d{1,3})\s*분)?\s*(?:(\d{1,2})\s*초)?$/);
  if (m && (m[1] || m[2])) return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  return null;
}

// 시안 v16: 목표 = 가입 질문 · 선생님 프로필과 같은 단계 말. 서버 purpose(6가지)로는 가장 가까운 값을 보내고, 고른 말 그대로는 신청 정보(request.goal)에 담는다
const GOAL_PURPOSE = { "예중 · 예고 입시": "arts_school_exam", "음대 입시": "univ_exam", "음대생 · 졸업 연주": "recital", "콩쿠르 · 유학": "competition", "발표회 · 연주회": "recital" };
const lenText = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const IC_UP = raw('<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 16V5m0 0-4 4m4-4 4 4M5 19h14"/></svg>');
const IC_FIND = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>');
const IC_VID = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11v12H4zM15 10l5-3v10l-5-3"/></svg>');
const IC_MZ = raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h3v3H9zM12 12h3v3h-3z" fill="currentColor"/></svg>');
const DOWN = raw('<svg viewBox="0 0 12 12" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>');
const IC_DOC = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/></svg>');

export async function submitPage(el, { params }) {
  // 나이는 내 정보의 생년월일로 계산한다(/auth/me에는 없어서 /me를 읽는다). 없으면 직접 적는다
  let birthAge = null;
  const data = await view(
    el,
    async () => {
      const [{ order }, policy, me, up] = await Promise.all([api.order(params.id), api.refundPolicy().catch(() => ({})), api.myProfile().catch(() => null), api.uploadPolicy().catch(() => ({}))]);
      birthAge = ageOf(me?.profile?.customer?.birthDate);
      // 얼굴 가리기 처리 중이거나 끝난, 아직 내지 않은 영상(예전에 올린 것 이어 쓰기)
      const pending = order.service?.mediaType === "video" ? await api.pendingUploads().then((r) => r.items).catch(() => []) : [];
      if (order.myRole === "buyer" && order.status === "revision_requested") return { order, toOrder: true };
      // 결제 전에 한 번 올렸으면(결제 내용 확인에서 「신청 내용 고치기」) 적었던 것을 다시 채운다. 파일은 다시 고른다
      const before = order.myRole === "buyer" && order.status === "pending_payment" ? await api.submissions(order.id).then((r) => (r.submissions ?? []).at(-1), () => null) : null;
      // 왼쪽 선생님 카드의 평균 회신 · 길이 가격의 기준 분(정책값)
      const expert = await api.expert(order.expertId).then((r) => r.expert).catch(() => null);
      return { order, before, expert, pending, policy, types: up.types, mzOn: order.service?.mediaType === "video" && up.faceBlurAuto === true };
    },
    ({ order: o, toOrder, mzOn, types, expert }) => {
      if (toOrder) return "";
      if (o.myRole !== "buyer" || !canUpload(o)) {
        return html`<div class="wrap pgh">${state.empty(tr("submit.cannot_upload"), tr("submit.cannot_upload_sub"), html`<a class="b" href="/orders/${o.id}">${tr("submit.to_order")}</a>`)}</div>`;
      }
      const video = o.service?.mediaType === "video";
      const pre = o.status === "pending_payment";
      const name = teacherName(o.service?.expertDisplayName);
      // IMSLP는 클래식 악보만 있어 클래식 선생님에게 신청할 때만 보인다
      const classic = !expert?.categories?.length || expert.categories.some((c) => c.genre === "classical");
      const chips = (id, list) => html`<div class="chips" id="${id}">${list.map((x) => html`<button type="button" class="chip" data-v="${x[0]}">${x[1]}</button>`)}</div>`;
      const ck = (id, label, on) => html`<label class="rqx"><input type="checkbox" id="${id}"${on ? raw(" checked") : ""}><span><b>${label}</b></span></label>`;
      const accept = playAccept(o.service?.mediaType, types);
      const fileSub = pre && o.service?.perMinuteKrw ? tr("v17d.rq_file_sub") : video ? tr("submit.video_limit") : tr("submit.audio_limit");
      const tips = [["v17d.rq_tip1", "v17d.rq_tip1s"], ...(video ? [["v17d.rq_tip2", "v17d.rq_tip2s"]] : []), ["v17d.rq_tip3", "v17d.rq_tip3s"], ...(video ? [["v17d.rq_tip4", "v17d.rq_tip4s"]] : [])];
      return html`<div class="wrap rq16"><div class="pgh"><a class="back" href="${pre ? `/teachers/${o.expertId}` : `/orders/${o.id}`}">${pre ? name : tr("submit.order_detail")}</a><div class="eyebrow">Request</div>
        <h1>${video ? tr("v16.rq_title") : tr("submit.title", { kind: MEDIA_TYPE[o.service?.mediaType] ?? tr("request.material") })}</h1>
        <p>${tr("v16.rq_sub")}</p></div>
        <div class="cols rqL"><div>
          <div class="rq1"><div class="x">${ck("anon", tr("v17d.rq_anon"), true)}${mzOn ? ck("mz", tr("submit.blur"), false) : ""}</div><p id="anonMsg" aria-live="polite"></p></div>
          <div class="pn vs" id="srcPanel"><h3><i>1</i>${video ? tr("v16.rq_video") : tr("submit.upload_file")}</h3>
            <div id="srcPick">
              ${video ? html`<div class="vsb" role="tablist"><button type="button" role="tab" data-vt="file" class="on" aria-selected="true">${tr("v17d.rq_tab_file")}</button><button type="button" role="tab" data-vt="yt" aria-selected="false">${tr("v17d.rq_tab_yt")}</button></div>` : ""}
              <div id="vtFile"><label class="vsu"><input type="file" id="file" accept="${accept}" hidden>${IC_UP}<span><b>${video ? tr("v17d.rq_file") : tr("v16.rq_file")}</b><small id="fileSub" data-sub="${fileSub}">${fileSub}</small></span></label></div>
              ${video ? html`<div class="vsy" id="vtYt" hidden><div class="row"><input class="inp" id="yt" inputmode="url" aria-label="${tr("v17d.rq_tab_yt")}" placeholder="${tr("v17d.rq_yt_ph")}" autocomplete="off"><button type="button" class="b sm" id="ytAdd">${tr("v17d.rq_yt_btn")}</button></div>
                <p id="ytMsg">${tr("v17d.rq_yt_note")}</p>${mzOn ? html`<p class="wr" id="ytWarn"></p>` : ""}</div>` : ""}
            </div>
            <div id="picked"></div>
            ${video ? html`<div id="ytLenRow" hidden><input class="inp" id="ytLen" placeholder="${tr("submit.yt_len")}" autocomplete="off"><p class="note" style="margin-top:6px">${tr("submit.yt_len_note")}</p></div>` : ""}
            <div id="mzBox"></div>
            <p class="vsl" id="oneNote">${bold(video ? tr("v17d.rq_one") : tr("v17d.rq_one_audio"))}</p>
            ${classicaCard("lnk")}
            <details class="vsd"><summary class="vsg">${tr("v17d.rq_tips")}${DOWN}</summary><ul class="vst">${tips.map(([b, sub]) => html`<li><b>${tr(b)}</b><span>${tr(sub)}</span></li>`)}</ul></details>
          </div>
          <div class="pn"><h3><i>2</i>${tr("v16.rq_score")}</h3>
            <div id="scorePick"><div class="w17sd ${classic ? "" : "one"}">${classic ? html`<button type="button" id="imslpOpen" aria-haspopup="dialog">${IC_FIND}<div><b>${tr("v17d.rq_sc_find")}</b><small>${tr("v17d.rq_sc_find_sub")}</small></div></button>` : ""}
              <label><input type="file" id="score" accept="${playAccept("score", types)}" hidden>${IC_DOC}<div><b>${tr(classic ? "v17d.rq_sc_pick" : "v17d.rq_sc_up")}</b><small>${tr(classic ? "v17d.rq_sc_pick_sub" : "v17d.rq_sc_up_sub")}</small></div></label></div>
              <p class="w17sd-note" id="imslpNote" aria-live="polite" hidden></p></div>
            <div id="pickedScore"></div></div>
          <div class="pn"><h3><i>3</i>${tr("v16.rq_piece_sec")}</h3>
            <label class="lab" for="piece">${tr("v16.rq_piece")}</label><input class="inp" id="piece" maxlength="100" autocomplete="off">
            <span class="lab">${tr("v16.rq_goal")}</span>
            <div id="goal">${TYPES.map(([k, n]) => html`<div class="w15gg"><small>${n}</small><div class="chips">${LEVELS[k].map((l) => html`<button type="button" class="chip" data-g="${k}" data-v="${l}">${levelName(k, l)}</button>`)}</div></div>`)}</div>
            <div class="w2gi" id="gi"><p class="note" style="margin:0 0 2px" data-gi="exam contest perform" hidden>${tr("v16.rq_gi_note")}</p>
              <div class="g2" data-gi="exam contest perform" hidden>
                <div data-gi="contest perform"><label class="lab" for="giN" id="giNl"></label><input class="inp" id="giN" maxlength="60" autocomplete="off"></div>
                <div data-gi="contest perform"><label class="lab" for="giD">${tr("v17c.k_date")}</label><input class="inp" id="giD" maxlength="30" autocomplete="off"></div>
                <div data-gi="contest"><label class="lab" for="giP">${tr("v17c.k_part")}</label><input class="inp" id="giP" maxlength="40" placeholder="${tr("v17c.rq_part_ph")}" autocomplete="off"></div>
                <div data-gi="exam"><label class="lab" for="giS">${tr("v16.rq_gi_school")} <small>${tr("v16.rq_gi_many")}</small></label><div class="w2chipin" id="giSBox"><input id="giS" maxlength="30" placeholder="${tr("v16.rq_gi_school_ph")}" autocomplete="off"></div></div>
                <div data-gi="exam contest"><label class="lab" for="giA">${tr("v16.rq_gi_age")}</label><input class="inp" id="giA" ${birthAge ? raw(`value="${tr("v17c.v_age", { n: birthAge })}" readonly`) : raw('inputmode="numeric" maxlength="2"')} autocomplete="off">${birthAge ? html`<p class="note" style="margin:4px 0 0">${tr("v17c.rq_age_auto")}</p>` : ""}</div></div>
              <div data-gi="exam" hidden><span class="lab">${tr("v16.rq_gi_track")}</span>${chips("giT", TRACKS)}</div>
              <div data-gi="school"><span class="lab">${tr("v16.rq_gi_cur")} <small>${tr("v16.rq_optional")}</small></span>${chips("giC", CUR_SCHOOLS)}</div></div></div>
          <div class="pn"><h3><i>4</i>${tr("v16.rq_q_sec")} <small>${tr("v16.rq_q_small")}</small></h3>
            <div class="w2gq"><b>${tr("v16.rq_q_guide")}</b><dl><dt>${tr("v16.rq_q_bad")}</dt><dd><s>${tr("v16.rq_q_bad1")}</s><s>${tr("v16.rq_q_bad2")}</s><s>${tr("v16.rq_q_bad3")}</s></dd><dt class="ok">${tr("v17d.rq_q_good")}</dt><dd>${tr("v17d.rq_q_good_ex")}</dd></dl></div>
            <div id="qs"><label class="lab" for="q0">Q1</label><input class="inp" id="q0" data-q maxlength="200" placeholder="${tr("v16.rq_q1_ph")}" autocomplete="off">
            <label class="lab" for="q1">Q2</label><input class="inp" id="q1" data-q maxlength="200" placeholder="${tr("v16.rq_q2_ph")}" autocomplete="off"></div></div>
          <div class="pn"><h3><i>5</i>${tr("v16.rq_score_sec")} <small>${tr("v16.rq_score_opt")}</small></h3>
            <button type="button" class="nopt" id="scoreOpt" aria-pressed="false"><i></i><div><b>${tr("v16.rq_score_b")}</b><small>${tr("v16.rq_score_s")}</small></div></button><input type="checkbox" id="wantScores" hidden></div>
        </div><aside class="stick"><div class="pn"><div class="tmini"><i>${(o.service?.expertDisplayName ?? "?")[0]}${facePhoto(o.expertId)}</i><div><b>${name}</b><small id="sumArr"></small></div></div>
          <dl class="kv" id="summary"></dl>
          <button type="button" class="b dk w" style="margin-top:20px" id="send" disabled>${pre ? tr("v16.rq_to_pay") : tr("submit.upload_submit")}</button>
          <div class="prog" hidden id="prog"><i></i></div>
          <p class="note" style="margin-top:12px" id="msg"></p>
        </div></aside></div></div>`;
    },
  );
  if (data?.toOrder) return go(`/orders/${data.order.id}`, { replace: true });
  if (!data?.order || !canUpload(data.order)) return;
  const beforePay = data.order.status === "pending_payment";

  const $ = (s) => el.querySelector(s);
  const fileEl = $("#file");
  const sendBtn = $("#send");
  const msg = $("#msg");
  const prog = $("#prog");
  const scoreEl = $("#score");
  const ytEl = $("#yt");
  const ytLenEl = $("#ytLen");
  const anonEl = $("#anon");
  const mzEl = $("#mz"); // 얼굴 모자이크 체크(자동 모자이크가 켜진 환경의 영상 코멘트에만 있다)
  const mzBox = $("#mzBox");
  const pieceEl = $("#piece");
  const scoresEl = $("#wantScores");
  const isVideo = data.order.service?.mediaType === "video";
  // 악보 코멘트는 선생님이 학생 악보 위에 적으므로 악보도 함께 받는다(시안 v16 「영상과 악보를 올리면」)
  const needScore = ["video", "audio"].includes(data.order.service?.mediaType);
  const arriveH = data.policy?.orderFeedbackDeadlineHours;
  let goal = null; // [목적, 단계]
  let source = "file";
  let file = null;
  let score = null;
  let ytId = null;
  let fileSec = null; // 고른 파일의 길이(초). 브라우저가 못 읽으면 null — 금액은 올린 뒤 서버가 정한다
  let ytSec = null; // 재생기로 잰 유튜브 길이(초). 못 재면 직접 적는다
  const schools = [];
  const picked = { giT: "", giC: "" };
  // 얼굴 모자이크: idle(안 씀) → up(올리는 중) → blur(서버가 가리는 중) → ready(가린 영상 확인 대기) / fail
  const mz = { state: "idle", mediaId: null, name: "", watched: false, ok: false, pct: 0 };
  let polling = null;
  let sending = false;

  const days = Math.max(1, Math.round((data.expert?.stats?.replyAvgHours ?? 0) / 24));
  $("#sumArr").textContent = [data.order.service?.title, data.expert?.stats?.replyAvgHours ? tr("v17c.rq_avg", { n: days }) : ""].filter(Boolean).join(" · ");
  // 길이 가격: 기준 분을 넘은 만큼(시작한 분은 1분으로) 더한다 — 서버(critPricing.ts)와 같은 셈. 기준 분 · 1분당 금액이 없으면 단일가
  const incMin = data.expert?.policies?.crit_included_minutes ?? data.order.service?.length?.includedMin;
  const perMin = beforePay && incMin ? data.order.service?.perMinuteKrw : 0;
  const playSec = () => (source === "youtube" ? ytSec || parseLength(ytLenEl?.value) : fileSec) || null;
  const extraMin = () => (perMin && playSec() ? Math.max(0, Math.ceil(playSec() / 60) - incMin) : 0);
  const extraText = () => (!perMin || !playSec() ? "" : extraMin() ? html` · <em>${tr("v17c.rq_over", { inc: incMin, n: extraMin(), amount: won(extraMin() * perMin) })}</em>` : ` · ${tr("v17c.rq_noextra")}`);
  const setProgress = (ratio) => (prog.firstElementChild.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`);
  const mzOn = () => !!mzEl?.checked && !audioOnly();
  // 녹음만 올렸나: 손과 자세가 안 보인다고 알려 준다. 얼굴 모자이크는 영상에만 한다
  const audioOnly = () => isVideo && source === "file" && isAudioFile(file);
  const mzBusy = () => mz.state === "up" || mz.state === "blur";
  const ytLen = () => (beforePay ? ytSec || parseLength(ytLenEl?.value) : 1);
  /** 신청 정보: 고른 목표에 맞는 칸만 담는다. 아무것도 안 적었으면 null */
  function requestInfo() {
    const r = {};
    const put = (k, v) => v && (r[k] = v);
    const val = (id) => $(id).value.trim();
    if (goal) {
      const f = goalFields(goal[1]);
      [r.goalGroup, r.goal] = goal;
      if (f.kind === "exam") {
        addSchool(); // Enter를 안 누르고 적어 둔 학교도 담는다
        if (schools.length) r.schools = [...schools];
        put("track", picked.giT);
      }
      if (f.kind === "contest" || f.kind === "perform") {
        put("eventName", val("#giN"));
        put("eventDate", val("#giD"));
      }
      if (f.kind === "contest") put("eventPart", val("#giP"));
      if (f.kind === "exam" || f.kind === "contest") put("age", birthAge ?? (Number.parseInt(val("#giA"), 10) || 0));
    }
    if (!$("#giC").closest("[data-gi]").hidden) put("currentSchool", picked.giC);
    const questions = [...el.querySelectorAll("[data-q]")].map((x) => x.value.trim()).filter(Boolean);
    if (questions.length) r.questions = questions;
    return Object.keys(r).length ? r : null;
  }
  /** 맨 위 설명 한 줄: 고른 값(익명 · 모자이크 · 유튜브 링크)에 따라 문장이 바뀐다 */
  function drawTop() {
    const who = tr(anonEl.checked ? "v17d.rq_who_anon" : "v17d.rq_who_name");
    if (!isVideo) return void ($("#anonMsg").textContent = tr(anonEl.checked ? "v17d.rq_only_anon" : "v17d.rq_only_name"));
    if (audioOnly()) return void ($("#anonMsg").textContent = tr(anonEl.checked ? "v17d.rq_only_anon" : "v17d.rq_only_name"));
    const face = !mzEl ? "v17d.rq_face_self" : mzOn() ? (mz.state === "ready" ? "v17d.rq_face_done" : "v17d.rq_face_will") : source === "youtube" && ytId ? "v17d.rq_face_yt" : "v17d.rq_face_asis";
    $("#anonMsg").textContent = `${who} ${tr(face)}`;
    if ($("#ytWarn")) $("#ytWarn").textContent = tr(mzOn() ? "v17d.rq_yt_warn_mz" : "v17d.rq_yt_warn");
    const sub = $("#fileSub");
    if (sub) sub.textContent = mzOn() ? tr("v17d.rq_file_sub_mz") : sub.dataset.sub;
  }
  function drawSummary() {
    const o = data.order;
    const gets = [tr("v16.rq_get1"), tr("v16.rq_get2"), tr("v16.rq_get3"), ...(scoresEl.checked ? [tr("v16.rq_get4")] : [])];
    const base = o.service?.priceKrw ?? o.amountKrw;
    const more = extraMin();
    $("#summary").innerHTML = String(html`<dt>${tr("v17c.rq_one")}${perMin ? html` <small>${tr("v17c.rq_first", { n: incMin })}</small>` : ""}</dt><dd>${won(base)}</dd>
      ${more ? html`<dt>${tr("v17c.rq_over_k", { inc: incMin, n: more })}</dt><dd>+${won(more * perMin)}</dd>` : ""}
      <dt>${tr("submit.sender")}</dt><dd>${anonEl.checked ? tr("v16.rq_anon_student") : tr("submit.my_name")}</dd>
      ${isVideo && !audioOnly() ? html`<dt>${tr("v17d.rq_sum_face")}</dt><dd>${tr(mzOn() ? "v17d.rq_sum_mz" : "v17d.rq_sum_asis")}</dd>` : ""}
      <dt>${tr("v16.rq_gets")}</dt><dd>${raw(gets.map((x) => String(html`${x}`)).join("<br>"))}</dd>
      ${typeof arriveH === "number" ? html`<dt>${tr("step.arrived")}</dt><dd>${tr("v17c.rq_arrive", { period: periodText(arriveH) })}<br>${tr("v16.rq_late")}</dd>` : ""}
      <dt class="tot">${tr("request.pay_amount")}</dt><dd class="tot">${wonHtml(beforePay ? base + more * perMin : o.amountKrw)}</dd>`);
  }
  /** 고른 영상 한 줄(파일 · 유튜브 링크 · 모자이크한 영상). 고르면 탭과 올리기 칸은 접는다 */
  function drawPicked() {
    const have = file || ytId || mz.mediaId;
    $("#srcPick").hidden = !!have;
    $("#oneNote").hidden = !!have;
    const row = (title, sub, key) => html`<div class="vsf"><span class="ii">${isVideo ? IC_VID : IC_DOC}</span><div><b>${title}</b><small>${sub}</small></div>${mzBusy() || sending ? "" : html`<button type="button" class="vsx" data-rm="${key}">${tr("v16.rq_remove")}</button>`}</div>${audioOnly() ? html`<p class="rqn w17au"><span>${tr("v17d.rq_audio_warn")}</span></p>` : ""}`;
    $("#picked").innerHTML = String(
      ytId ? row(`youtu.be/${ytId}`, ytSec ? html`${tr("v17d.rq_tab_yt")} · ${lenText(ytSec)}${extraText()}` : ytSec === 0 ? tr("v16.rq_yt_done") : tr("v16.rq_measuring"), "yt")
        : file ? row(file.name, fileSec ? html`${lenText(fileSec)}${extraText()}` : bytesText(file.size), "file")
        : mz.mediaId ? row(mz.name || tr("v17d.rq_mz_file"), fileSec ? html`${lenText(fileSec)}${extraText()}` : tr("submit.blur"), "file")
        : "",
    );
  }
  /** 모자이크 안내 · 진행 · 가린 영상 확인 칸 */
  function drawMz() {
    if (!mzBox) return;
    const note = (inner) => html`<p class="rqn"><span class="rqi">${IC_MZ}</span><span>${inner}</span></p>`;
    if (source === "youtube" && ytId && mzEl) return void (mzBox.innerHTML = String(note(bold(tr("v17d.rq_mz_yt")))));
    if (!mzOn()) return void (mzBox.innerHTML = "");
    if (mz.state === "ready" && mzBox.querySelector("video")) {
      // 재생 중인 영상은 다시 그리지 않고 글자만 바꾼다
      mzBox.querySelector("[data-mzt]").textContent = tr(mz.watched ? "v17d.rq_mz_watched" : "v17d.rq_mz_watch");
      return;
    }
    mzBox.innerHTML = String(
      mz.state === "idle" ? ""
        : mz.state === "up" ? note(tr("v17d.rq_mz_up", { pct: mz.pct }))
        : mz.state === "blur" ? note(tr("submit.blurring", { pct: mz.pct }))
        : mz.state === "fail" ? note(tr("submit.blur_failed"))
        : html`<section class="rqv va"><div class="rqp"><video controls preload="metadata" playsinline src="${mz.url}"></video></div>
            <div class="tx"><b data-mzt>${tr("v17d.rq_mz_watch")}</b><p>${tr("v17d.rq_mz_note")}</p>
            <label class="rqk"><input type="checkbox" id="mzOk"${mz.ok ? raw(" checked") : ""}><span>${tr("v17d.rq_mz_ok")} <em>${tr("v17d.required")}</em></span></label></div></section>`,
    );
    mzBox.querySelector("video")?.addEventListener("ended", () => {
      mz.watched = true;
      drawMz();
    });
  }
  function refreshButton() {
    drawTop();
    drawSummary();
    drawPicked();
    drawMz();
    const pieceMissing = !pieceEl.value.trim();
    const useMz = mzOn() && source === "file";
    sendBtn.textContent = beforePay ? tr("v16.rq_to_pay") : source === "youtube" ? tr("submit.link_submit") : tr("submit.upload_submit");
    const srcMissing = source === "youtube" ? !ytId || !ytLen() : useMz ? mz.state !== "ready" : !file;
    const scoreMissing = needScore && !score;
    const mzUnchecked = useMz && mz.state === "ready" && !mz.ok;
    sendBtn.disabled = sending || srcMissing || scoreMissing || pieceMissing || mzUnchecked;
    if (sending) return;
    msg.textContent =
      source === "youtube" && ytId && !ytLen() ? tr(ytSec === null ? "v16.rq_measuring" : "submit.need_yt_len")
        : useMz && mzBusy() ? tr("v17d.rq_mz_wait")
        : srcMissing || scoreMissing ? (needScore ? beforePay ? tr("v16.rq_need") : tr("v16.rq_need_submit") : tr("submit.pick_to_submit"))
        : mzUnchecked ? tr(beforePay ? "v17d.rq_mz_need" : "v17d.rq_mz_need_submit")
        : pieceMissing ? tr("submit.need_piece")
        : beforePay ? tr("v17c.rq_next") : tr("submit.done_after_pay");
  }
  const upRow = (title, sub, key) => html`<div class="up"><span class="fi">${IC_DOC}</span><div class="gr"><b>${title}</b><small>${sub}</small></div><button type="button" class="b sm" data-rm="${key}">${tr("v16.rq_remove")}</button></div>`;

  // ── 얼굴 모자이크: 켜고 영상을 고르면 바로 올려 서버가 가린다. 끝나면 가린 영상을 끝까지 보고 확인한다 ──
  function resetMz() {
    clearInterval(polling);
    Object.assign(mz, { state: "idle", mediaId: null, name: "", watched: false, ok: false, pct: 0, url: null });
  }
  /** 서버가 가리는 동안 5초마다 진행률을 본다. 화면을 닫아도 서버에서는 계속된다(다시 열면 이어 간다) */
  function waitForBlur(mediaId) {
    mz.state = "blur";
    mz.mediaId = mediaId;
    clearInterval(polling);
    const tick = async () => {
      if (!el.isConnected || mz.mediaId !== mediaId) return clearInterval(polling);
      let st;
      try {
        st = await api.uploadStatus(mediaId);
      } catch {
        return; // 잠깐 끊겨도 다음에 다시 본다
      }
      if (mz.mediaId !== mediaId) return;
      if (st.media.status === "processing") {
        mz.pct = Math.round((st.progress ?? 0) * 100);
        return drawMz();
      }
      clearInterval(polling);
      if (st.media.status === "uploaded") {
        mz.url = (await api.mediaAccess(mediaId)).url;
        mz.state = "ready";
        file = null; // 원본은 서버에서 지워졌고, 낼 것은 가린 영상이다
        fileEl.value = "";
      } else {
        resetMz();
        mz.state = "fail";
      }
      refreshButton();
    };
    tick();
    polling = setInterval(tick, 5000);
    refreshButton();
  }
  async function startMz() {
    if (!file || mzBusy() || isAudioFile(file)) return;
    const mine = file;
    mz.state = "up";
    mz.name = mine.name;
    mz.pct = 0;
    refreshButton();
    try {
      const total = mine.size || 1;
      const media = await uploadMedia(mine, { faceBlur: true, onLoaded: (n) => ((mz.pct = Math.round(Math.min(1, n / total) * 100)), drawMz()) });
      if (file !== mine || !mzOn()) return; // 올리는 사이에 지웠거나 모자이크를 껐다
      waitForBlur(media.id);
    } catch (err) {
      if (file !== mine) return;
      resetMz();
      mz.state = "fail";
      refreshButton();
      toast(err?.message ?? tr("submit.blur_failed"));
    }
  }

  anonEl.addEventListener("change", refreshButton);
  mzEl?.addEventListener("change", () => {
    if (source === "youtube" && ytId) {
      // 유튜브 링크를 넣은 뒤에는 켤 수 없다
      mzEl.checked = false;
      toast(tr("v17d.rq_mz_yt_toast"));
    } else if (mzEl.checked) {
      if (file) startMz();
    } else if (mz.state !== "idle") {
      // 끄면 가린 영상은 쓰지 않는다. 올리던 원본이 남아 있으면 그대로 내고, 없으면 영상을 다시 고른다
      resetMz();
      toast(tr(file ? "v17d.rq_mz_off" : "v17d.rq_mz_off_again"));
    }
    refreshButton();
  });
  mzBox?.addEventListener("change", (e) => {
    if (e.target.id !== "mzOk") return;
    mz.ok = e.target.checked;
    refreshButton();
  });
  $("#scoreOpt").addEventListener("click", (e) => {
    scoresEl.checked = !scoresEl.checked;
    e.currentTarget.classList.toggle("on", scoresEl.checked);
    e.currentTarget.setAttribute("aria-pressed", String(scoresEl.checked));
    refreshButton();
  });
  // 연주 영상 탭: 파일 / 유튜브 링크
  el.querySelector(".vsb")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-vt]");
    if (b) showTab(b.dataset.vt);
  });
  function showTab(k) {
    for (const x of el.querySelectorAll("[data-vt]")) {
      x.classList.toggle("on", x.dataset.vt === k);
      x.setAttribute("aria-selected", String(x.dataset.vt === k));
    }
    $("#vtFile").hidden = k !== "file";
    $("#vtYt").hidden = k !== "yt";
    if (k === "yt") ytEl.focus();
  }

  // 유튜브: 「넣기」 → 주소 확인 → 재생기로 길이를 잰다(못 재면 길이를 직접 적는 칸을 연다)
  async function addYoutube() {
    const id = youtubeIdOf(ytEl.value);
    const ytMsg = $("#ytMsg");
    if (!id) {
      ytMsg.textContent = ytEl.value.trim() ? tr("submit.not_youtube") : tr("v17d.rq_yt_note");
      return;
    }
    if (mzOn()) {
      // 유튜브 링크는 얼굴을 가릴 수 없다: 모자이크 없이 넣을지, 파일로 올릴지 고른다(닫으면 파일로)
      const go = await confirmDialog({ title: tr("v17d.rq_yt_q"), body: tr("v17d.rq_yt_q_body"), ok: tr("v17d.rq_yt_go"), cancel: tr("v17d.rq_yt_file") });
      if (!go) return showTab("file");
      mzEl.checked = false;
      resetMz();
    }
    ytMsg.textContent = tr("v17d.rq_yt_note");
    ytId = id;
    ytSec = null;
    source = "youtube";
    file = null;
    fileEl.value = "";
    $("#ytLenRow").hidden = true;
    refreshButton();
    const sec = await youtubeDuration(id).catch(() => null);
    if (ytId !== id) return;
    ytSec = sec || 0; // 0 = 못 쟀다
    $("#ytLenRow").hidden = !!sec || !beforePay;
    refreshButton();
  }
  $("#ytAdd")?.addEventListener("click", addYoutube);
  ytEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) addYoutube();
  });
  ytLenEl?.addEventListener("input", refreshButton);
  el.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm || sending) return;
    if (rm.dataset.rm === "yt") {
      ytId = ytSec = null;
      source = "file";
      ytEl.value = "";
      $("#ytLenRow").hidden = true;
      showTab("yt");
    } else if (rm.dataset.rm === "file") {
      file = fileSec = null;
      fileEl.value = "";
      if (mz.state !== "idle") resetMz();
    } else if (rm.dataset.rm === "score") {
      score = null;
      scoreEl.value = "";
      $("#pickedScore").innerHTML = "";
      $("#scorePick").hidden = false;
    }
    refreshButton();
  });
  pieceEl.addEventListener("input", refreshButton);
  // 악보 검색: 적어 둔 곡명이 있으면 그 이름으로 찾아 둔다
  $("#imslpOpen")?.addEventListener("click", async () => {
    const title = await pickImslp(pieceEl.value.trim());
    if (!title) return;
    $("#imslpNote").textContent = tr("im.note", { t: title });
    $("#imslpNote").hidden = false;
    toast(tr("im.opened"));
    // 곡 칸이 비어 있으면 찾은 곡 이름을 넣어 준다
    if (!pieceEl.value.trim()) pieceEl.value = title.slice(0, 100);
    refreshButton();
  });
  // 목표: 하나만 고른다. 고른 목표에 맞는 칸만 연다(입시 · 콩쿠르 · 연주)
  $("#goal").addEventListener("click", (e) => {
    const b = e.target.closest("[data-g]");
    if (!b) return;
    goal = goal && goal[1] === b.dataset.v ? null : [b.dataset.g, b.dataset.v];
    el.querySelectorAll("#goal [data-g]").forEach((x) => x.classList.toggle("on", !!goal && x.dataset.v === goal[1]));
    const f = goalFields(goal?.[1]);
    // 지금 다니는 학교는 취미 목표를 골랐을 때만 묻지 않는다
    const school = !goal || f.school;
    $("#gi").hidden = !f.kind && !school;
    for (const x of el.querySelectorAll("[data-gi]")) x.hidden = !x.dataset.gi.split(" ").some((k) => k === f.kind || (k === "school" && school));
    const con = f.kind === "contest";
    $("#giNl").textContent = con ? tr("v17c.rq_con") : tr("v17c.rq_perf");
    $("#giN").placeholder = con ? tr("v17c.rq_con_ph") : tr("v17c.rq_perf_ph");
    $("#giD").placeholder = con ? tr("v17c.rq_con_date_ph") : tr("v17c.rq_perf_date_ph");
  });
  for (const id of ["giT", "giC"])
    $(`#${id}`).addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]");
      if (!b) return;
      picked[id] = picked[id] === b.dataset.v ? "" : b.dataset.v;
      el.querySelectorAll(`#${id} [data-v]`).forEach((x) => x.classList.toggle("on", x.dataset.v === picked[id]));
    });
  // 지원 학교: Enter로 하나씩 넣고 ×로 뺀다(최대 5개)
  const drawSchools = () => {
    $("#giSBox").querySelectorAll("span").forEach((x) => x.remove());
    $("#giS").insertAdjacentHTML("beforebegin", String(html`${schools.map((s, i) => html`<span>${s}<button type="button" data-sx="${i}" aria-label="${tr("v16.rq_remove")}">×</button></span>`)}`));
  };
  function addSchool() {
    const v = $("#giS").value.trim();
    if (!v || schools.includes(v) || schools.length >= 5) return;
    schools.push(v);
    $("#giS").value = "";
    drawSchools();
  }
  $("#giS").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    addSchool();
  });
  $("#giSBox").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sx]");
    if (!b) return;
    schools.splice(Number(b.dataset.sx), 1);
    drawSchools();
  });
  scoreEl.addEventListener("change", () => {
    score = scoreEl.files?.[0] ?? null;
    $("#pickedScore").innerHTML = score ? String(upRow(score.name, [/pdf$/i.test(score.type || score.name) ? "PDF" : "", bytesText(score.size)].filter(Boolean).join(" · "), "score")) : "";
    $("#scorePick").hidden = !!score;
    refreshButton();
  });
  fileEl.addEventListener("change", () => {
    const f = fileEl.files?.[0] ?? null;
    if (!f) return; // 고르기를 취소하면 그대로 둔다
    file = f;
    source = "file";
    ytId = ytSec = fileSec = null;
    if (audioOnly()) toast(tr("v17d.rq_audio_toast"));
    mediaDuration(f).then((ms) => {
      if (file !== f && mz.name !== f.name) return;
      fileSec = ms ? Math.round(ms / 1000) : null;
      refreshButton();
    });
    if (mz.state !== "idle") resetMz();
    if (mzOn()) startMz();
    refreshButton();
  });

  // 다시 열었을 때: 얼굴을 가리는 중이거나 끝난, 아직 내지 않은 영상이 있으면 이어 간다(가장 최근 것)
  const resume = mzEl && data.pending?.find((p) => p.media.status === "processing" || p.media.status === "uploaded");
  if (resume) {
    mzEl.checked = true;
    waitForBlur(resume.media.id);
    toast(tr("submit.pending_blur"));
  }
  if (data.before) refill(data.before);
  refreshButton();

  function refill(s) {
    const r = s.request ?? {};
    anonEl.checked = s.anonymous !== false;
    if (s.wantScores !== scoresEl.checked) $("#scoreOpt").click();
    pieceEl.value = s.piece?.title ?? "";
    if (r.goal) el.querySelector(`#goal [data-g="${r.goalGroup}"][data-v="${CSS.escape(r.goal)}"]`)?.click();
    const kind = goalFields(r.goal).kind;
    if (kind) $("#giN").value = r.eventName ?? "";
    $("#giD").value = r.eventDate ?? "";
    $("#giP").value = r.eventPart ?? "";
    if (!birthAge && r.age) $("#giA").value = r.age;
    schools.push(...(r.schools ?? []));
    drawSchools();
    if (r.track) $(`#giT [data-v="${r.track}"]`)?.click();
    if (r.currentSchool) $(`#giC [data-v="${r.currentSchool}"]`)?.click();
    (r.questions ?? []).forEach((q, i) => {
      if (i > 1) $("#qs").insertAdjacentHTML("beforeend", String(html`<label class="lab" for="q${i}">Q${i + 1}</label><input class="inp" id="q${i}" data-q maxlength="200" autocomplete="off">`)); // 예전에 셋 넘게 적은 것
      $(`#q${i}`).value = q;
    });
    if (s.youtube) {
      ytEl.value = `https://youtu.be/${s.youtube.id ?? s.youtube}`;
      addYoutube();
    }
    document.activeElement?.blur();
  }

  const lock = (on) => {
    for (const x of [fileEl, scoreEl, ytEl, anonEl, mzEl, $("#ytAdd"), $("#imslpOpen")]) if (x) x.disabled = on;
  };

  sendBtn.addEventListener("click", async () => {
    sending = true;
    sendBtn.disabled = true;
    lock(true);
    drawPicked();
    prog.hidden = false;
    const request = requestInfo();
    const useMz = mzOn() && source === "file";
    const extra = {
      anonymous: anonEl.checked,
      // 서버가 얼굴을 가린 영상은 끝까지 보고 확인했다는 값을 함께 보낸다(서버가 요구한다)
      ...(useMz ? { faceConfirmed: mz.ok } : {}),
      wantScores: scoresEl.checked,
      ...(pieceEl.value.trim() ? { pieceTitle: pieceEl.value.trim() } : {}),
      ...(goal ? { purpose: GOAL_PURPOSE[goal[1]] ?? "hobby" } : {}),
    };
    try {
      let body;
      if (useMz) {
        body = { mediaId: mz.mediaId };
      } else if (source === "youtube") {
        body = { youtubeUrl: `https://youtu.be/${ytId}`, ...(beforePay ? { youtubeDurationSec: ytLen() } : {}) };
      } else {
        msg.textContent = tr("submit.preparing");
        const total = file.size || 1;
        const media = await uploadMedia(file, { onLoaded: (loaded) => setProgress(loaded / total), msg });
        body = { mediaId: media.id };
      }
      // 악보에서 실패하면 어느 파일이 문제인지 알려 준다(QA L-17)
      const scoreMediaId = score
        ? await uploadOne(score, () => {}, msg).catch((e) => {
            throw new Error(tr("submit.score_failed", { name: score.name, reason: e?.message ?? tr("lesson.upload_failed") }));
          })
        : null;
      await api.submit(params.id, { ...body, ...extra, ...(scoreMediaId ? { scoreMediaId } : {}), ...(request ? { request } : {}) });
      toast(beforePay ? tr("submit.uploaded_pay") : tr("submit.submitted"));
      go(`/orders/${params.id}${beforePay ? "" : "?done=1"}`);
    } catch (err) {
      sending = false;
      prog.hidden = true;
      lock(false);
      refreshButton();
      msg.textContent = err?.message ?? tr("submit.retry");
    }
  });
}
