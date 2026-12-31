// 학생 「자료 다시 올리기」 칸(웹 v17): 선생님이 자료를 다시 요청했을 때 주문 상세 안에서 바꿀 것만 고른다.
// 안 바꾼 파일 · 질문 · 목표 · 보이는 이름은 서버가 앞 제출물에서 이어받는다.
import { api } from "../api.js";
import { isAudioFile, playAccept, uploadMedia, uploadOne } from "../upload.js";
import { t } from "../shared/i18n.js";
import { bytesText, html, toast } from "../shared/ui.js";
import { youtubeIdOf } from "../youtube.js";

const isVideo = (o) => o.service?.mediaType === "video";

export function reupCard(o, s, reason) {
  const video = isVideo(o);
  const row = (k, name, first, kind) => html`<div class="f" data-re="${k}"><div><b>${name}</b><small data-first="${first}">${first}</small></div><button type="button" class="b sm" data-re-drop hidden>${t("v17c.re_drop")}</button><label class="b sm">${t("v17c.re_pick")}<input type="file" accept="${playAccept(kind)}" data-kind="${kind}" hidden></label></div>`;
  const first = (m, yt) => [t("v17c.re_first"), yt ? "YouTube" : m ? bytesText(m.fileSize) : ""].filter(Boolean).join(" · ");
  return html`<div class="pn w17re" id="reup"><h3>${t("v17c.re_title")}</h3>${reason ? html`<p class="why">${t("v17c.re_why")} · ${reason}</p>` : ""}
    ${["video", "audio"].includes(o.service?.mediaType) ? row("score", t("v17c.re_score"), s?.score ? first(s.score) : s?.scoreImslp ? `IMSLP · ${s.scoreImslp.name}` : t("v17c.v_none"), "score") : ""}
    ${row("play", video ? t("w16c.up_video") : o.service?.mediaType === "audio" ? t("w16c.up_audio") : t("v17c.re_play"), first(s?.media, s?.youtube), o.service?.mediaType ?? "score")}
    ${video ? html`<input class="inp" data-re-yt inputmode="url" autocomplete="off" style="margin-top:8px" aria-label="${t("v17c.re_yt")}" placeholder="${t("v17c.re_yt")}">` : ""}
    ${video ? html`<p class="note" data-re-face hidden>${t("v17d.re_face_note")}</p>` : ""}
    <label class="lab" for="reMsg">${t("v17c.re_msg")} <small>${t("v16.rq_optional")}</small></label><textarea class="inp" id="reMsg" rows="2" maxlength="1000" placeholder="${t("v17c.re_msg_ph")}"></textarea>
    <div class="prog" data-re-prog hidden style="margin-top:12px"><i></i></div><p class="note" data-re-note aria-live="polite"></p>
    <button type="button" class="b dk w" data-re-send disabled style="margin-top:12px">${t("v17c.re_send")}</button></div>`;
}

export function mountReup(el, o, s, done) {
  const box = el.querySelector("#reup");
  if (!box) return;
  // 파일 고르기 창은 서버가 받는 형식만 보여 준다(값을 받기 전에는 종류만으로 거른다)
  api.uploadPolicy().then(({ types }) => box.querySelectorAll("input[data-kind]").forEach((i) => (i.accept = playAccept(i.dataset.kind, types)))).catch(() => {});
  const pick = { score: null, play: null, yt: null };
  let sending = false;
  const send = box.querySelector("[data-re-send]");
  const face = box.querySelector("[data-re-face]");
  const yt = box.querySelector("[data-re-yt]");
  const note = box.querySelector("[data-re-note]");
  const paint = () => {
    for (const r of box.querySelectorAll("[data-re]")) {
      const k = r.dataset.re;
      const f = pick[k];
      const link = k === "play" && pick.yt;
      const small = r.querySelector("small");
      small.textContent = f ? `${f.name} · ${t("v17c.re_new")}` : link ? `youtu.be/${pick.yt} · ${t("v17c.re_new")}` : small.dataset.first;
      r.classList.toggle("on", !!(f || link));
      r.querySelector("[data-re-drop]").hidden = !(f || link);
    }
    const play = pick.play || pick.yt;
    if (face) {
      face.hidden = !play;
      face.textContent = t(isAudioFile(pick.play) ? "v17d.rq_audio_warn" : "v17d.re_face_note");
    }
    note.textContent = yt?.value.trim() && !pick.yt ? t("submit.not_youtube") : "";
    send.disabled = sending || !(pick.score || play) || !!note.textContent;
  };
  box.addEventListener("change", (e) => {
    const r = e.target.closest("[data-re]");
    if (r) {
      // 파일 고르기를 취소하면 앞에 고른 것을 그대로 둔다
      if (e.target.files?.[0]) pick[r.dataset.re] = e.target.files[0];
      if (pick.play && r.dataset.re === "play" && yt) {
        pick.yt = null;
        yt.value = "";
      }
    }
    paint();
  });
  yt?.addEventListener("input", () => {
    pick.yt = youtubeIdOf(yt.value);
    if (pick.yt) {
      pick.play = null;
      box.querySelector('[data-re="play"] input').value = "";
    }
    paint();
  });
  box.addEventListener("click", async (e) => {
    const drop = e.target.closest("[data-re-drop]");
    if (drop && !sending) {
      const r = drop.closest("[data-re]");
      pick[r.dataset.re] = null;
      r.querySelector("input").value = "";
      if (r.dataset.re === "play" && yt) {
        pick.yt = null;
        yt.value = "";
      }
      return paint();
    }
    if (!e.target.closest("[data-re-send]") || send.disabled) return;
    sending = true;
    send.disabled = true;
    const prog = box.querySelector("[data-re-prog]");
    prog.hidden = false;
    try {
      const body = {};
      if (pick.play) {
        const total = pick.play.size || 1;
        const m = await uploadMedia(pick.play, { onLoaded: (n) => (prog.firstElementChild.style.width = `${Math.round(Math.min(1, n / total) * 100)}%`), msg: note });
        body.mediaId = m.id;
      } else if (pick.yt) body.youtubeUrl = `https://youtu.be/${pick.yt}`;
      if (pick.score) body.scoreMediaId = await uploadOne(pick.score, undefined, note);
      const msg = box.querySelector("#reMsg").value.trim();
      await api.submit(o.id, { ...body, ...(msg ? { resubmitNote: msg } : {}) });
      toast(t("v17c.re_done"));
      done();
    } catch (err) {
      sending = false;
      prog.hidden = true;
      paint();
      note.textContent = err?.message ?? t("submit.retry");
    }
  });
  paint();
}
