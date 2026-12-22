// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
// 영상은 파일 대신 유튜브 링크로 낼 수 있다(선생님이 화면 안에서 재생).
// 웹 시안 v16(2026-12-22): 익명 · 얼굴 가리기 → ① 연주 영상(유튜브 링크 먼저, 길이는 재생기로 잰다) ② 악보 ③ 곡 · 목표 ④ 질문(Q1 · Q2) ⑤ 점수 → 결제 단계로.
// 얼굴은 학생이 직접 가린 영상을 올린다(새로 올릴 때 자동 가리기를 맡기지 않는다). 예전에 맡겨 둔 영상은 다시 열면 이어서 낼 수 있다.
import { api } from "../api.js";
import { uploadMedia, uploadOne } from "../upload.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { busy, bytesText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { t as tr } from "../shared/i18n.js";
import { go } from "../router.js";
import { startPayment } from "../pay-flow.js";
import { youtubeDuration, youtubeIdOf } from "../youtube.js";
import { LEVELS, TYPES, levelName } from "../onboarding.js";

// 처음 올릴 때 · 선생님이 보완을 요청했을 때 올릴 수 있다(서버 submissions 서비스와 같은 조건)
const OPEN = ["waiting_submission", "revision_requested"];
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

// 시안 v16: 목표 = 가입 질문 · 선생님 프로필과 같은 단계 말. 서버 purpose(6가지)로는 가장 가까운 값을 보내고, 고른 말 그대로는 남길 말에 함께 적는다
const GOAL_PURPOSE = { "예중 · 예고 입시": "arts_school_exam", "음대 입시": "univ_exam", "음대생 · 졸업 연주": "recital", "콩쿠르 · 유학": "competition", "발표회 · 연주회": "recital" };
const TRACKS = [tr("v16.rq_track_1"), tr("v16.rq_track_2"), tr("v16.rq_track_3"), tr("v16.rq_track_4")];
const CUR_SCHOOLS = [tr("v16.rq_cur_1"), tr("v16.rq_cur_2"), tr("v16.rq_cur_3"), tr("v16.rq_cur_4"), tr("v16.rq_cur_5")];
/** "[굵게]"를 <b>로 */
const bold = (s) => raw(String(s).split(/\[([^\]]*)\]/).map((x, i) => String(i % 2 ? html`<b>${x}</b>` : html`${x}`)).join(""));
/** 시간(정책값) → "7일" / "36시간" */
const periodText = (h) => (h >= 24 && h % 24 === 0 ? tr("unit.days", { n: h / 24 }) : tr("unit.hours", { n: h }));
const lenText = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const IC_UP = raw('<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 16V5m0 0-4 4m4-4 4 4M5 19h14"/></svg>');
const IC_DOC = raw('<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/></svg>');

export async function submitPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const [{ order }, policy] = await Promise.all([api.order(params.id), api.refundPolicy().catch(() => ({}))]);
      // 얼굴 가리기 처리 중이거나 끝난, 아직 내지 않은 영상(예전에 올린 것 이어 쓰기)
      const pending = order.service?.mediaType === "video" ? await api.pendingUploads().then((r) => r.items).catch(() => []) : [];
      return { order, pending, policy };
    },
    ({ order: o }) => {
      if (o.myRole !== "buyer" || !canUpload(o)) {
        return html`<div class="wrap pgh">${state.empty(tr("submit.cannot_upload"), tr("submit.cannot_upload_sub"), html`<a class="b" href="/orders/${o.id}">${tr("submit.to_order")}</a>`)}</div>`;
      }
      const video = o.service?.mediaType === "video";
      const pre = o.status === "pending_payment";
      const name = teacherName(o.service?.expertDisplayName);
      const chips = (id, list) => html`<div class="chips" id="${id}">${list.map((x) => html`<button type="button" class="chip" data-v="${x}">${x}</button>`)}</div>`;
      return html`<div class="wrap rq16"><div class="pgh"><a class="back" href="${pre ? `/teachers/${o.expertId}` : `/orders/${o.id}`}">${pre ? name : tr("submit.order_detail")}</a><div class="eyebrow">Request</div>
        <h1>${video ? tr("v16.rq_title") : tr("submit.title", { kind: MEDIA_TYPE[o.service?.mediaType] ?? tr("request.material") })}</h1>
        <p>${tr("v16.rq_sub")}</p></div>
        <div class="cols"><div>
          <div class="w2anon"><div><b>${video ? tr("v16.rq_anon") : tr("submit.send_anon")}</b><button type="button" class="tg on" id="anonTg" role="switch" aria-checked="true" aria-label="${tr("v16.rq_anon_aria")}"></button><input type="checkbox" id="anon" checked hidden></div>
            <p>${tr("v16.rq_anon_p")}</p>
            ${video ? html`<p class="w2face">${bold(tr("v16.rq_face"))}</p>
            <label class="w2fk" id="faceRow"><input type="checkbox" id="faceOk"><span>${tr("v16.rq_face_ok")}</span></label>` : ""}</div>
          <div id="pendingBox"></div>
          <div class="pn" id="srcPanel"><h3><i>1</i>${video ? tr("v16.rq_video") : tr("submit.upload_file")}</h3>
            ${video ? html`<div class="w4yt"><b>${tr("v16.rq_yt_title")} <small>${tr("v16.rq_yt_small")}</small></b>
              <div class="row"><input class="inp" id="yt" inputmode="url" placeholder="${tr("v16.rq_yt_ph")}" autocomplete="off"><button type="button" class="b dk sm" id="ytAdd">${tr("v16.rq_yt_btn")}</button></div>
              <p class="note" id="ytMsg" style="margin:6px 0 0">${tr("v16.rq_yt_note")}</p>
              <div id="ytLenRow" hidden><input class="inp" id="ytLen" style="margin-top:8px" placeholder="${tr("submit.yt_len")}" autocomplete="off"><p class="note" style="margin-top:6px">${tr("submit.yt_len_note")}</p></div>
              <div id="ytPreview"></div></div>` : ""}
            <p class="w4one">${bold(video ? tr("v16.rq_one") : tr("v16.rq_one_audio"))}</p>
            <div class="w2warn"><b>${tr("v16.rq_warn_title")}</b><ol><li>${tr("v16.rq_warn_1")}</li>${video ? html`<li>${tr("v16.rq_warn_2")}</li>` : ""}</ol></div>
            <div class="rqdrop one"><label><input type="file" id="file" accept="${video ? "video/*" : o.service?.mediaType === "audio" ? "audio/*,.m4a,.mp3,.wav" : o.service?.mediaType === "image" ? "image/*" : "application/pdf,image/*"}" hidden>${IC_UP}<div><b>${tr("v16.rq_file")}</b><small>${pre && o.service?.perMinuteKrw ? tr("v16.rq_file_small") : video ? tr("submit.video_limit") : tr("submit.audio_limit")}</small></div></label></div>
            <div id="picked"></div>
            ${o.service?.perMinuteKrw ? html`<p class="note" style="margin-top:10px">${o.service?.length ? `${tr("submit.uploaded_len", { m: Math.floor(o.service.length.durationSec / 60), s: o.service.length.durationSec % 60 })} ` : ""}${tr("submit.len_rule", { min: o.service?.length?.includedMin ?? 4, price: won(o.service.perMinuteKrw) })}</p>` : ""}
          </div>
          <div class="pn"><h3><i>2</i>${tr("v16.rq_score")}</h3>
            <div class="rqdrop one"><label><input type="file" id="score" accept="application/pdf,image/*" hidden>${IC_DOC}<div><b>${tr("v16.rq_score_btn")}</b><small>${tr("v16.rq_score_small")}</small></div></label></div>
            <div id="pickedScore"></div></div>
          <div class="pn"><h3><i>3</i>${tr("v16.rq_piece_sec")}</h3>
            <label class="lab" for="piece" style="margin-top:0">${tr("v16.rq_piece")}</label><input class="inp" id="piece" maxlength="100" autocomplete="off">
            <span class="lab">${tr("v16.rq_goal")} <small>${tr("v16.rq_goal_small")}</small></span>
            <div id="goal">${TYPES.map(([k, n]) => html`<div class="w15gg"><small>${n}</small><div class="chips">${LEVELS[k].map((l) => html`<button type="button" class="chip" data-g="${k}" data-v="${l}">${levelName(k, l)}</button>`)}</div></div>`)}</div>
            <div class="w2gi" id="gi" hidden><p class="note" style="margin:0 0 2px">${tr("v16.rq_gi_note")}</p>
              <div class="g2"><div><label class="lab" for="giS">${tr("v16.rq_gi_school")} <small>${tr("v16.rq_gi_many")}</small></label><div class="w2chipin" id="giSBox"><input id="giS" maxlength="30" placeholder="${tr("v16.rq_gi_school_ph")}" autocomplete="off"></div></div>
                <div><label class="lab" for="giA">${tr("v16.rq_gi_age")}</label><input class="inp" id="giA" inputmode="numeric" maxlength="2" autocomplete="off"></div></div>
              <span class="lab">${tr("v16.rq_gi_track")}</span>${chips("giT", TRACKS)}
              <span class="lab">${tr("v16.rq_gi_cur")} <small>${tr("v16.rq_optional")}</small></span>${chips("giC", CUR_SCHOOLS)}</div></div>
          <div class="pn"><h3><i>4</i>${tr("v16.rq_q_sec")} <small>${tr("v16.rq_q_small")}</small></h3>
            <div class="w2gq"><b>${tr("v16.rq_q_guide")}</b><p>${tr("v16.rq_q_bad")} · <s>${tr("v16.rq_q_bad1")}</s> <s>${tr("v16.rq_q_bad2")}</s> <s>${tr("v16.rq_q_bad3")}</s></p><p>${tr("v16.rq_q_good")}</p></div>
            <label class="lab" for="q0">Q1</label><input class="inp" id="q0" maxlength="200" placeholder="${tr("v16.rq_q1_ph")}" autocomplete="off">
            <label class="lab" for="q1">Q2</label><input class="inp" id="q1" maxlength="200" placeholder="${tr("v16.rq_q2_ph")}" autocomplete="off"></div>
          <div class="pn"><h3><i>5</i>${tr("v16.rq_score_sec")} <small>${tr("v16.rq_score_opt")}</small></h3>
            <button type="button" class="nopt" id="scoreOpt" aria-pressed="false"><i></i><div><b>${tr("v16.rq_score_b")}</b><small>${tr("v16.rq_score_s")}</small></div></button><input type="checkbox" id="wantScores" hidden></div>
        </div><aside class="stick"><div class="pn"><div class="tmini"><i>${(o.service?.expertDisplayName ?? "?")[0]}</i><div><b>${name}</b><small id="sumArr"></small></div></div>
          <dl class="kv" id="summary"></dl>
          <button type="button" class="b dk w" style="margin-top:20px" id="send" disabled>${pre ? tr("v16.rq_to_pay") : tr("submit.upload_submit")}</button>
          <div class="prog" hidden id="prog"><i></i></div>
          <p class="note" style="margin-top:12px" id="msg"></p>
          ${pre ? html`<button type="button" class="b w" style="margin-top:12px" id="payNoVideo">${tr("submit.pay_no_video", { amount: won(o.service?.priceKrw ?? o.amountKrw) })}</button><p class="note" style="margin-top:6px">${tr("submit.pay_no_video_note")}</p>` : ""}
        </div></aside></div></div>`;
    },
  );
  if (!data?.order || !canUpload(data.order)) return;
  const beforePay = data.order.status === "pending_payment";
  // 영상 없이 결제: 기본 금액(2026-12-15 사용자). 이미 결제 전에 낸 영상이 있으면 그 길이로 정해진 금액이라 주문 화면에서 결제한다
  el.querySelector("#payNoVideo")?.addEventListener("click", (e) => busy(e.currentTarget, () => startPayment(data.order.id)));

  const $ = (s) => el.querySelector(s);
  const fileEl = $("#file");
  const sendBtn = $("#send");
  const msg = $("#msg");
  const prog = $("#prog");
  const scoreEl = $("#score");
  const ytEl = $("#yt");
  const ytLenEl = $("#ytLen");
  const anonEl = $("#anon");
  const faceEl = $("#faceOk");
  const pieceEl = $("#piece");
  const scoresEl = $("#wantScores");
  const needPiece = data.order.status !== "revision_requested";
  const isVideo = data.order.service?.mediaType === "video";
  // 악보 코멘트는 선생님이 학생 악보 위에 적으므로 처음 낼 때는 악보도 함께 받는다(시안 v16 「영상과 악보를 올리면」). 보완 제출은 영상만으로도 된다
  const needScore = needPiece && ["video", "audio"].includes(data.order.service?.mediaType);
  const arriveH = data.policy?.orderFeedbackDeadlineHours;
  let goal = null; // [목적, 단계]
  let source = "file";
  let file = null;
  let score = null;
  let ytId = null;
  let ytSec = null; // 재생기로 잰 유튜브 길이(초). 못 재면 직접 적는다
  const schools = [];
  const picked = { giT: "", giC: "" };
  // 예전에 얼굴 가리기를 맡겨 둔 영상(제출만 남음)
  let readyMediaId = null;
  let polling = null;

  if (typeof arriveH === "number") $("#sumArr").textContent = tr("v16.rq_sum_arrive", { period: periodText(arriveH) });
  const setProgress = (ratio) => (prog.firstElementChild.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`);
  /** 익명으로 영상을 보낼 때는 얼굴이 나오지 않거나 직접 가렸는지 확인받는다(서버가 확인 값을 요구한다) */
  const faceOk = () => !anonEl.checked || !isVideo || !!faceEl?.checked;
  const ytLen = () => (beforePay ? ytSec ?? parseLength(ytLenEl?.value) : 1);
  /** 남길 말: 질문(Q1 · Q2) + 목표 + 입시 정보. 서버에는 note 한 칸으로 간다 */
  function noteText() {
    const out = [];
    [$("#q0").value.trim(), $("#q1").value.trim()].filter(Boolean).forEach((q, i) => out.push(`Q${i + 1}. ${q}`));
    if (goal) out.push(`[${tr("v16.rq_goal")}] ${levelName(goal[0], goal[1])}`);
    if (goal?.[0] === "major") {
      const gi = [[tr("v16.rq_gi_school"), schools.join(", ")], [tr("v16.rq_gi_age"), $("#giA").value.trim()], [tr("v16.rq_gi_track"), picked.giT], [tr("v16.rq_gi_cur"), picked.giC]].filter(([, v]) => v);
      if (gi.length) out.push(gi.map(([k, v]) => `[${k}] ${v}`).join(" · "));
    }
    return out.join("\n").slice(0, 1000);
  }
  function drawSummary() {
    const o = data.order;
    const gets = [tr("v16.rq_get1"), tr("v16.rq_get2"), tr("v16.rq_get3"), ...(scoresEl.checked ? [tr("v16.rq_get4")] : [])];
    $("#summary").innerHTML = String(html`<dt>${o.service?.title ?? ""}</dt><dd>${won(o.service?.priceKrw ?? o.amountKrw)}</dd>
      <dt>${tr("submit.sender")}</dt><dd>${anonEl.checked ? tr("v16.rq_anon_student") : tr("submit.my_name")}</dd>
      <dt>${tr("v16.rq_gets")}</dt><dd>${raw(gets.map((x) => String(html`${x}`)).join("<br>"))}</dd>
      ${typeof arriveH === "number" ? html`<dt>${tr("step.arrived")}</dt><dd>${tr("v16.rq_arrive_v", { period: periodText(arriveH) })}<br>${tr("v16.rq_late")}</dd>` : ""}
      ${beforePay && o.service?.perMinuteKrw ? html`<dt>${tr("submit.extra")}</dt><dd>${tr("submit.extra_rule", { min: o.service?.length?.includedMin ?? 4, price: won(o.service.perMinuteKrw) })}</dd>` : ""}
      <dt class="tot">${beforePay ? tr("request.base_amount") : tr("request.pay_amount")}</dt><dd class="tot">${won(beforePay ? o.service?.priceKrw ?? o.amountKrw : o.amountKrw)}</dd>`);
  }
  function refreshButton() {
    drawSummary();
    if (faceEl) $("#faceRow").hidden = !anonEl.checked;
    const pieceMissing = needPiece && !pieceEl.value.trim();
    if (readyMediaId) {
      sendBtn.disabled = pieceMissing || !faceOk();
      sendBtn.textContent = tr("submit.submit_as_is");
      msg.textContent = pieceMissing ? tr("submit.need_piece") : !faceOk() ? tr("submit.need_no_face") : tr("submit.confirm_submit");
      return;
    }
    sendBtn.textContent = beforePay ? tr("v16.rq_to_pay") : source === "youtube" ? tr("submit.link_submit") : tr("submit.upload_submit");
    const srcMissing = source === "youtube" ? !ytId || !ytLen() : !file;
    const scoreMissing = needScore && !score;
    sendBtn.disabled = srcMissing || scoreMissing || pieceMissing || !faceOk();
    const done = beforePay ? tr("submit.done_before_pay") : tr("submit.done_after_pay");
    msg.textContent =
      source === "youtube" && ytId && !ytLen() ? tr("submit.need_yt_len")
        : srcMissing || scoreMissing ? (needScore ? beforePay ? tr("v16.rq_need") : tr("v16.rq_need_submit") : tr("submit.pick_to_submit"))
        : pieceMissing ? tr("submit.need_piece")
        : !faceOk() ? tr("submit.need_no_face")
        : done;
  }
  const upRow = (title, sub, key) => html`<div class="up" style="margin-top:12px"><div class="gr"><b>${title}</b><small>${sub}</small></div><button type="button" class="b sm" data-rm="${key}">${tr("v16.rq_remove")}</button></div>`;

  // 익명 스위치 · 점수 받기 버튼(숨은 체크 칸과 함께 움직인다)
  $("#anonTg").addEventListener("click", (e) => {
    if (anonEl.disabled) return;
    anonEl.checked = !anonEl.checked;
    e.currentTarget.classList.toggle("on", anonEl.checked);
    e.currentTarget.setAttribute("aria-checked", String(anonEl.checked));
    refreshButton();
  });
  $("#scoreOpt").addEventListener("click", (e) => {
    scoresEl.checked = !scoresEl.checked;
    e.currentTarget.classList.toggle("on", scoresEl.checked);
    e.currentTarget.setAttribute("aria-pressed", String(scoresEl.checked));
    refreshButton();
  });
  faceEl?.addEventListener("change", refreshButton);

  // 유튜브: 「링크 넣기」 → 주소 확인 → 재생기로 길이를 잰다(못 재면 길이를 직접 적는 칸을 연다)
  async function addYoutube() {
    if (readyMediaId) return;
    const id = youtubeIdOf(ytEl.value);
    const ytMsg = $("#ytMsg");
    if (!id) {
      ytMsg.textContent = ytEl.value.trim() ? tr("submit.not_youtube") : tr("v16.rq_yt_note");
      return;
    }
    ytId = id;
    ytSec = null;
    source = "youtube";
    file = null;
    fileEl.value = "";
    $("#picked").innerHTML = "";
    $("#ytLenRow").hidden = true;
    const show = (sub) => ($("#ytPreview").innerHTML = String(upRow(`youtu.be/${id}`, sub, "yt")));
    show(tr("v16.rq_measuring"));
    refreshButton();
    const sec = await youtubeDuration(id).catch(() => null);
    if (ytId !== id) return;
    if (sec) {
      ytSec = sec;
      show(tr("v16.rq_yt_measured", { len: lenText(sec) }));
    } else {
      show(tr("v16.rq_yt_done"));
      $("#ytLenRow").hidden = !beforePay;
    }
    refreshButton();
  }
  $("#ytAdd")?.addEventListener("click", addYoutube);
  ytEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") addYoutube();
  });
  ytLenEl?.addEventListener("input", refreshButton);
  el.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm || readyMediaId) return;
    if (rm.dataset.rm === "yt") {
      ytId = ytSec = null;
      source = "file";
      $("#ytPreview").innerHTML = "";
      $("#ytLenRow").hidden = true;
    } else if (rm.dataset.rm === "file") {
      file = null;
      fileEl.value = "";
      $("#picked").innerHTML = "";
    } else if (rm.dataset.rm === "score") {
      score = null;
      scoreEl.value = "";
      $("#pickedScore").innerHTML = "";
    }
    refreshButton();
  });
  pieceEl.addEventListener("input", refreshButton);
  // 목표: 하나만 고른다. 전공 레슨 단계를 고르면 입시 정보 칸을 연다
  $("#goal").addEventListener("click", (e) => {
    const b = e.target.closest("[data-g]");
    if (!b) return;
    goal = goal && goal[1] === b.dataset.v ? null : [b.dataset.g, b.dataset.v];
    el.querySelectorAll("#goal [data-g]").forEach((x) => x.classList.toggle("on", !!goal && x.dataset.v === goal[1]));
    $("#gi").hidden = goal?.[0] !== "major";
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
  $("#giS").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const v = e.target.value.trim();
    if (!v || schools.includes(v) || schools.length >= 5) return;
    schools.push(v);
    e.target.value = "";
    drawSchools();
  });
  $("#giSBox").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sx]");
    if (!b) return;
    schools.splice(Number(b.dataset.sx), 1);
    drawSchools();
  });
  scoreEl.addEventListener("change", () => {
    score = scoreEl.files?.[0] ?? null;
    $("#pickedScore").innerHTML = score ? String(upRow(score.name, `${bytesText(score.size)} · ${score.type || tr("submit.unknown_type")}`, "score")) : "";
    refreshButton();
  });
  fileEl.addEventListener("change", () => {
    file = fileEl.files?.[0] ?? null;
    if (file) {
      source = "file";
      ytId = ytSec = null;
      if ($("#ytPreview")) $("#ytPreview").innerHTML = "";
    }
    $("#picked").innerHTML = file ? String(upRow(file.name, `${bytesText(file.size)} · ${file.type || tr("submit.unknown_type")}`, "file")) : "";
    refreshButton();
  });
  refreshButton();

  const lock = (on) => {
    for (const x of [fileEl, scoreEl, ytEl, anonEl, $("#ytAdd")]) if (x) x.disabled = on;
  };


  // 얼굴 모자이크 기다리기: 5초마다 진행률을 본다. 끝나면 미리보기 + 제출 버튼
  function waitForBlur(mediaId) {
    lock(true);
    sendBtn.disabled = true;
    prog.hidden = false;
    clearInterval(polling);
    const box = el.querySelector("#pendingBox");
    const tick = async () => {
      if (!el.isConnected) return clearInterval(polling);
      let st;
      try {
        st = await api.uploadStatus(mediaId);
      } catch {
        return; // 잠깐 끊겨도 다음에 다시 본다
      }
      const m = st.media;
      if (m.status === "processing") {
        setProgress(st.progress ?? 0);
        msg.textContent = tr("submit.blurring", { pct: Math.round((st.progress ?? 0) * 100) });
        return;
      }
      clearInterval(polling);
      if (m.status === "uploaded") {
        readyMediaId = mediaId;
        setProgress(1);
        msg.textContent = tr("submit.blurred");
        const { url } = await api.mediaAccess(mediaId);
        box.innerHTML = String(html`<div class="pn"><h3>${tr("submit.blur_preview")}</h3><video controls preload="metadata" src="${url}" style="width:100%"></video>
          <p class="note" style="margin-top:8px">${tr("submit.blur_missed")}</p></div>`);
        // 영상은 정해졌으니 고르는 칸은 숨기고, 악보 · 남길 말은 여기서 함께 낸다
        el.querySelector("#srcPanel").hidden = true;
        scoreEl.disabled = false;
        refreshButton();
      } else {
        msg.textContent = tr("submit.blur_failed");
        box.innerHTML = "";
        prog.hidden = true;
        lock(false);
        refreshButton();
      }
    };
    tick();
    polling = setInterval(tick, 5000);
  }

  // 다시 열었을 때: 처리 중이거나 끝난 영상이 있으면 이어 간다(가장 최근 것)
  const resume = data.pending?.find((p) => p.media.status === "processing" || p.media.status === "uploaded");
  if (resume) {
    el.querySelector("#pendingBox").innerHTML = String(html`<div class="pn"><p class="note">${tr("submit.pending_blur")}</p></div>`);
    waitForBlur(resume.media.id);
  }

  sendBtn.addEventListener("click", async () => {
    sendBtn.disabled = true;
    lock(true);
    prog.hidden = false;
    const note = noteText();
    const extra = {
      anonymous: anonEl.checked,
      ...(anonEl.checked ? { faceConfirmed: faceOk() } : {}),
      wantScores: scoresEl.checked,
      ...(pieceEl.value.trim() ? { pieceTitle: pieceEl.value.trim() } : {}),
      ...(goal ? { purpose: GOAL_PURPOSE[goal[1]] ?? "hobby" } : {}),
    };
    try {
      let body;
      if (readyMediaId) {
        body = { mediaId: readyMediaId };
      } else if (source === "youtube") {
        body = { youtubeUrl: `https://youtu.be/${ytId}`, ...(beforePay ? { youtubeDurationSec: ytLen() } : {}) };
      } else {
        if (!file) return;
        msg.textContent = tr("submit.preparing");
        const total = file.size || 1;
        const media = await uploadMedia(file, { onLoaded: (loaded) => setProgress(loaded / total), msg });
        if (media.status === "processing") {
          setProgress(0);
          waitForBlur(media.id);
          return;
        }
        body = { mediaId: media.id };
      }
      // 악보에서 실패하면 어느 파일이 문제인지 알려 준다(QA L-17)
      const scoreMediaId = score
        ? await uploadOne(score, () => {}, msg).catch((e) => {
            throw new Error(tr("submit.score_failed", { name: score.name, reason: e?.message ?? tr("lesson.upload_failed") }));
          })
        : null;
      await api.submit(params.id, { ...body, ...extra, ...(scoreMediaId ? { scoreMediaId } : {}), ...(note ? { note } : {}) });
      toast(beforePay ? tr("submit.uploaded_pay") : tr("submit.submitted"));
      go(`/orders/${params.id}`);
    } catch (err) {
      msg.textContent = err?.message ?? tr("submit.retry");
      lock(!!readyMediaId);
      if (readyMediaId) scoreEl.disabled = false;
      sendBtn.disabled = false;
    }
  });
}
