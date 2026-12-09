// 1:1 화상 레슨 방(LiveKit). 수강생 · 선생님 모두 이 화면으로 들어온다.
// 서버(POST /orders/:id/lesson/room)가 본인 · 결제 완료 · 입장 시간을 확인하고 접속 토큰을 준다.
// 원음 모드: 잡음 제거 · 에코 제거 · 자동 음량 · 음성 분리를 끄고 고음질 스테레오로 보낸다(악기 소리 그대로).
import { api } from "../api.js";
import { busy, dateText, html, toast, view } from "../shared/ui.js";

const LIVEKIT_SDK = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.2/+esm";
const PURE_KEY = "lessonlink.pureAudio";

let sdkPromise = null;
const loadSdk = () => (sdkPromise ??= import(LIVEKIT_SDK));

/** 원음 모드 on/off에 따른 마이크 설정 · 보내기 설정 */
function micOptions(lk, pure) {
  const capture = pure
    ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false, channelCount: 2, sampleRate: 48000 }
    : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const publish = pure
    ? { audioPreset: lk.AudioPresets.musicHighQualityStereo, dtx: false, red: false, forceStereo: true }
    : { audioPreset: lk.AudioPresets.speech, dtx: true, red: true };
  return { capture, publish };
}

export async function roomPage(el, { params }) {
  const data = await view(
    el,
    async () => (await api.order(params.id)).order,
    (o) => html`<div class="wrap room-pre"><div class="pgh"><a class="back" href="/orders/${o.id}">레슨 상세</a><div class="eyebrow">Online Lesson</div>
      <h1>${o.service?.title ?? "화상 레슨"}</h1><p>${dateText(o.lesson?.startsAt, true)} · ${o.lesson?.durationMin ?? ""}분 · ${o.myRole === "expert" ? "수강생과" : `${o.service?.expertDisplayName ?? ""} 선생님과`} 1:1</p></div>
      <div id="rm"></div></div>`,
  );
  if (!data) return;
  const o = data;
  if (o.lesson?.mode !== "online" && !o.lesson?.room?.testMode) {
    el.querySelector("#rm").innerHTML = String(html`<div class="pn"><p>화상 레슨이 아니에요.</p></div>`);
    return;
  }
  drawLobby(el.querySelector("#rm"), o);
}

function roomState(o) {
  const now = Date.now();
  const w = o.lesson?.room ?? {};
  if (w.testMode && ["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status)) return { ok: true, text: "테스트 모드라 결제 없이 들어갈 수 있어요." };
  if (o.status !== "scheduled") return { ok: false, text: o.status === "completed" ? "레슨이 끝났어요." : "결제가 끝난 예약 레슨만 입장할 수 있어요." };
  if (w.opensAt && now < Date.parse(w.opensAt)) return { ok: false, text: `${dateText(w.opensAt, true)}부터 입장할 수 있어요.` };
  if (w.closesAt && now > Date.parse(w.closesAt)) return { ok: false, text: "입장 시간이 지났어요." };
  return { ok: true, text: w.closesAt ? `${dateText(w.closesAt, true)}까지 입장할 수 있어요.` : "" };
}

/** 입장 전: 카메라 · 마이크 미리보기, 원음 모드 선택 */
function drawLobby(box, o) {
  let pure = localStorage.getItem(PURE_KEY) === "1";
  const st = roomState(o);
  box.innerHTML = String(html`<div class="cols"><div><div class="pn"><h3>카메라 · 마이크 확인</h3>
      <div class="rv-pre"><video id="pv" autoplay muted playsinline></video><p class="sub" id="pvmsg">카메라를 켜는 중…</p></div></div></div>
    <aside class="stick"><div class="pn">
      <label class="pure"><input type="checkbox" id="pure" ${pure ? "checked" : ""}/> <b>원음 모드</b></label>
      <p class="note">잡음 제거 · 에코 제거 · 자동 음량을 끄고 악기 소리를 고음질 스테레오로 그대로 보내요.</p>
      <p class="alert gd" id="pureNote" style="margin-top:10px;${pure ? "" : "display:none"}">원음 모드에서는 꼭 <b>이어폰</b>을 써 주세요. 스피커로 들으면 상대 소리가 다시 들어가 울려요.</p>
      <div style="margin-top:20px;display:grid;gap:8px"><button type="button" class="b dk w" id="enter" ${st.ok ? "" : "disabled"}>레슨 입장</button>
      ${st.text ? html`<p class="note">${st.text}</p>` : ""}</div>
    </div></aside></div>`);
  const pv = box.querySelector("#pv");
  let preview = null;
  navigator.mediaDevices
    ?.getUserMedia({ video: true, audio: false })
    .then((s) => {
      preview = s;
      if (!pv.isConnected) return s.getTracks().forEach((t) => t.stop());
      pv.srcObject = s;
      box.querySelector("#pvmsg").textContent = "";
    })
    .catch(() => {
      box.querySelector("#pvmsg").textContent = "카메라를 쓸 수 없어요. 브라우저 주소창의 권한 설정을 확인해 주세요.";
    });
  const stopPreview = () => preview?.getTracks().forEach((t) => t.stop());
  box.querySelector("#pure").addEventListener("change", (e) => {
    pure = e.target.checked;
    localStorage.setItem(PURE_KEY, pure ? "1" : "0");
    box.querySelector("#pureNote").style.display = pure ? "" : "none";
  });
  box.querySelector("#enter").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const [lk, join] = await Promise.all([loadSdk(), api.lessonRoom(o.id)]);
      stopPreview();
      await enterRoom(box, o, lk, join, pure);
    }),
  );
  watchLeave(box, stopPreview);
}

/** 화면을 떠나면(다른 주소로 이동 · 창 닫기) 정리한다 */
function watchLeave(box, fn) {
  const parent = box.closest("main") ?? document.body;
  const mo = new MutationObserver(() => {
    if (!box.isConnected) {
      mo.disconnect();
      fn();
    }
  });
  mo.observe(parent, { childList: true, subtree: true });
  window.addEventListener("pagehide", fn, { once: true });
}

async function enterRoom(box, o, lk, join, pure) {
  const room = new lk.Room({ adaptiveStream: true, dynacast: true });
  const peerName = o.myRole === "expert" ? "수강생" : "선생님";
  box.innerHTML = String(html`<div class="rv">
      <div class="rv-main" id="remote"><p class="rv-wait" id="wait">${peerName}을 기다리고 있어요…</p></div>
      <div class="rv-me" id="local"></div>
      <div class="rv-bar">
        <button type="button" class="b sm" data-c="mic">마이크 끄기</button>
        <button type="button" class="b sm" data-c="cam">카메라 끄기</button>
        <label class="pure sm"><input type="checkbox" id="rpure" ${pure ? "checked" : ""}/> 원음 모드</label>
        <span class="rv-q" id="q"></span>
        <button type="button" class="b sm rd" data-c="leave">나가기</button>
      </div>
      <p class="alert gd" id="rnote" style="margin-top:10px;${pure ? "" : "display:none"}">원음 모드가 켜져 있어요. 꼭 <b>이어폰</b>을 써 주세요.</p>
    </div>`);
  const remoteEl = box.querySelector("#remote");
  const localEl = box.querySelector("#local");
  const waitEl = box.querySelector("#wait");

  const attach = (track, target) => {
    // 먼저 들어와 있던 상대의 트랙은 구독 이벤트와 아래 순회 양쪽에서 올 수 있다 — 한 번만 붙인다
    if (track.attachedElements.length) return;
    const m = track.attach();
    m.dataset.sid = track.sid ?? "";
    if (track.kind === "video") target.append(m);
    else document.body.append(m); // 소리는 화면 밖에서 재생
  };
  room
    .on(lk.RoomEvent.TrackSubscribed, (track) => {
      attach(track, remoteEl);
      if (track.kind === "video") waitEl.style.display = "none";
    })
    .on(lk.RoomEvent.TrackUnsubscribed, (track) => {
      // SDK가 먼저 떼어 낸 경우도 있어서 붙일 때 단 표시(data-sid)로도 찾아 지운다
      track.detach().forEach((m) => m.remove());
      if (track.sid) document.querySelectorAll(`[data-sid="${track.sid}"]`).forEach((m) => m.remove());
    })
    .on(lk.RoomEvent.ParticipantDisconnected, () => {
      waitEl.style.display = "";
      waitEl.textContent = `${peerName}이 나갔어요. 다시 들어오면 이어져요.`;
    })
    .on(lk.RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.track?.kind === "video") localEl.replaceChildren(pub.track.attach());
    })
    .on(lk.RoomEvent.ConnectionQualityChanged, (q, p) => {
      if (p.isLocal) box.querySelector("#q").textContent = { excellent: "연결 좋음", good: "연결 보통", poor: "연결 약함", lost: "연결 끊김" }[q] ?? "";
    })
    .on(lk.RoomEvent.Reconnecting, () => toast("연결이 끊겨 다시 잇는 중이에요"))
    .on(lk.RoomEvent.Disconnected, () => {
      if (box.isConnected) drawLeft(box, o);
    })
    .on(lk.RoomEvent.AudioPlaybackStatusChanged, () => {
      if (!room.canPlaybackAudio) toast("소리를 들으려면 화면을 한 번 눌러 주세요");
    });
  document.addEventListener("click", () => room.startAudio().catch(() => {}), { once: true });

  await room.connect(join.url, join.token);
  await room.localParticipant.setCameraEnabled(true).catch(() => toast("카메라를 켜지 못했어요"));
  await publishMic(lk, room, pure).catch(() => toast("마이크를 켜지 못했어요"));
  // 먼저 들어와 있던 상대
  room.remoteParticipants.forEach((p) =>
    p.trackPublications.forEach((pub) => {
      if (pub.track) {
        attach(pub.track, remoteEl);
        if (pub.track.kind === "video") waitEl.style.display = "none";
      }
    }),
  );

  const bar = box.querySelector(".rv-bar");
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-c]");
    if (!b) return;
    busy(b, async () => {
      const lp = room.localParticipant;
      if (b.dataset.c === "mic") {
        const on = !lp.isMicrophoneEnabled;
        if (on && !lp.getTrackPublication(lk.Track.Source.Microphone)) await publishMic(lk, room, pure);
        else await lp.setMicrophoneEnabled(on);
        b.textContent = on ? "마이크 끄기" : "마이크 켜기";
      } else if (b.dataset.c === "cam") {
        const on = !lp.isCameraEnabled;
        await lp.setCameraEnabled(on);
        if (!on) localEl.replaceChildren();
        b.textContent = on ? "카메라 끄기" : "카메라 켜기";
      } else if (b.dataset.c === "leave") {
        await room.disconnect();
      }
    });
  });
  box.querySelector("#rpure").addEventListener("change", async (e) => {
    pure = e.target.checked;
    localStorage.setItem(PURE_KEY, pure ? "1" : "0");
    box.querySelector("#rnote").style.display = pure ? "" : "none";
    try {
      await publishMic(lk, room, pure);
      toast(pure ? "원음 모드를 켰어요. 이어폰을 써 주세요" : "원음 모드를 껐어요");
    } catch {
      toast("마이크를 다시 켜지 못했어요");
    }
  });
  watchLeave(box, () => room.disconnect());
}

/** 마이크를 (다시) 내보낸다 — 원음 모드는 마이크 설정 자체가 달라서 트랙을 새로 만든다 */
async function publishMic(lk, room, pure) {
  const lp = room.localParticipant;
  const old = lp.getTrackPublication(lk.Track.Source.Microphone);
  if (old?.track) await lp.unpublishTrack(old.track, true);
  const { capture, publish } = micOptions(lk, pure);
  const track = await lk.createLocalAudioTrack(capture);
  await lp.publishTrack(track, { ...publish, source: lk.Track.Source.Microphone });
}

function drawLeft(box, o) {
  document.querySelectorAll("body > audio").forEach((m) => m.remove());
  box.innerHTML = String(html`<div class="pn"><h3>레슨 방에서 나왔어요</h3><p class="sub">입장 시간 안에는 다시 들어갈 수 있어요.</p>
    <p style="margin-top:16px;display:flex;gap:8px"><a class="b dk" href="/orders/${o.id}/room" data-re>다시 입장</a><a class="b" href="/orders/${o.id}">레슨 상세</a></p></div>`);
  box.querySelector("[data-re]").addEventListener("click", (e) => {
    e.preventDefault();
    drawLobby(box, o);
  });
}
