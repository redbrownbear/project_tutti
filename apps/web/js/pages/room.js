// 1:1 화상 레슨 방(LiveKit). 수강생 · 선생님 모두 이 화면으로 들어온다.
// 서버(POST /orders/:id/lesson/room)가 본인 · 결제 완료 · 입장 시간을 확인하고 접속 토큰을 준다.
// 원음 모드: 잡음 제거 · 에코 제거 · 자동 음량 · 음성 분리를 끄고 고음질로 보낸다(악기 소리 그대로).
// 마이크는 항상 모노로 받는다 — 스테레오로 받으면 헤드셋 · 노트북 마이크는 한쪽 채널에만 소리가 들어 있어
// 상대가 이어폰으로 한쪽 귀로만 듣거나, 두 채널이 서로 반대 위상이면 폰 스피커(모노)에서 소리가 사라진다.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { busy, dateText, html, toast, view } from "../shared/ui.js";
import { canRecord, createRecorder } from "./room-recorder.js";
import { lessonRefsDialog, RECORDING_NOTE } from "../lesson-ui.js";

const LIVEKIT_SDK = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.2/+esm";
const PURE_KEY = "lessonlink.pureAudio";

let sdkPromise = null;
const loadSdk = () =>
  (sdkPromise ??= import(LIVEKIT_SDK).catch(() => {
    sdkPromise = null; // 다음 시도에서 다시 받는다
    throw new Error("화상 레슨 프로그램을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
  }));

/** 원음 모드 on/off에 따른 마이크 설정 · 보내기 설정 */
function micOptions(lk, pure) {
  const capture = pure
    ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false, channelCount: 1, sampleRate: 48000 }
    : { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  const publish = pure
    ? { audioPreset: lk.AudioPresets.musicHighQuality, dtx: false, red: false }
    : { audioPreset: lk.AudioPresets.speech, dtx: true, red: true };
  return { capture, publish };
}

export async function roomPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const o = (await api.order(params.id)).order;
      // 머리줄에서 '레슨' 메뉴에 불을 켠다(QA L-10)
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: { role: o.myRole, lesson: true } })));
      return o;
    },
    (o) => html`<div class="wrap room-pre"><div class="pgh"><a class="back" href="/orders/${o.id}">레슨 상세</a><div class="eyebrow">Online Lesson</div>
      <h1>${o.service?.title ?? "화상 레슨"}</h1><p>${dateText(o.lesson?.startsAt, true)} · ${o.lesson?.durationMin ?? ""}분 · ${o.myRole === "expert" ? "수강생과" : `${teacherName(o.service?.expertDisplayName)}과`} 1:1</p></div>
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
  return { ok: true, text: "레슨 끝에 자동으로 끊기지 않아요. 마무리는 선생님이 정해요." };
}

/** 입장 전: 카메라 · 마이크 미리보기, 원음 모드 선택 */
function drawLobby(box, o) {
  let pure = localStorage.getItem(PURE_KEY) === "1";
  const st = roomState(o);
  box.innerHTML = String(html`<div class="cols"><div><div class="pn"><h3>카메라 · 마이크 확인</h3>
      <div class="rv-pre"><video id="pv" autoplay muted playsinline></video><p class="sub" id="pvmsg">카메라 · 마이크를 확인하고 있어요…</p></div></div></div>
    <aside class="stick"><div class="pn">
      <label class="pure"><input type="checkbox" id="pure" ${pure ? "checked" : ""}/> <b>원음 모드</b></label>
      <p class="note">잡음 제거 · 에코 제거 · 자동 음량을 끄고 악기 소리를 고음질로 그대로 보내요.</p>
      <p class="alert gd" id="pureNote" style="margin-top:10px;${pure ? "" : "display:none"}">원음 모드에서는 꼭 <b>이어폰</b>을 써 주세요. 스피커로 들으면 상대 소리가 다시 들어가 울려요.</p>
      <div style="margin-top:20px;display:grid;gap:8px"><button type="button" class="b dk w" id="enter" ${st.ok ? "" : "disabled"}>레슨 입장</button>
      ${st.text ? html`<p class="note">${st.text}</p>` : ""}</div>
      <p class="note" style="margin-top:14px">${RECORDING_NOTE}</p>
      <button type="button" class="b w" id="refs" style="margin-top:14px">미리 볼 자료 · 지난 코멘트</button>
    </div></aside></div>`);
  box.querySelector("#refs").addEventListener("click", () => lessonRefsDialog(o));
  const pv = box.querySelector("#pv");
  const msg = box.querySelector("#pvmsg");
  let preview = null;
  let checked = false; // 장치를 한 번 확인했다(없는 장치가 있어도 있는 것만으로 들어갈 수 있게)
  const MEDIA_ERR = {
    NotFoundError: "를 찾지 못했어요. 연결돼 있는지, 노트북이면 카메라 가림막 · 키보드의 카메라 끄기 키를 확인해 주세요.",
    NotReadableError: "를 다른 앱이 쓰고 있어요. 줌 · 팀즈 · 카메라 앱 같은 프로그램이나 다른 탭을 닫고 '다시 확인'을 눌러 주세요.",
  };
  const showMsg = (text, retry) => {
    msg.innerHTML = String(html`${text}${retry ? html` <button type="button" class="lnk" data-retry>다시 확인</button>` : ""}`);
    msg.querySelector("[data-retry]")?.addEventListener("click", () => startPreview());
  };
  const getMedia = (c) => navigator.mediaDevices.getUserMedia(c).then((s) => ({ s }), (err) => ({ err }));
  const startPreview = async () => {
    msg.textContent = "카메라 · 마이크를 확인하고 있어요…";
    preview?.getTracks().forEach((t) => t.stop());
    preview = null;
    // 카메라 · 마이크를 한 번에 묻는다(브라우저 권한 창이 한 번만 뜨게). 하나라도 없거나 쓰는 중이면 따로따로 다시 연다
    let r = await getMedia({ video: true, audio: true });
    let camErr = null;
    let micErr = null;
    if (r.err?.name === "NotAllowedError" || r.err?.name === "SecurityError") {
      msg.textContent = "카메라 · 마이크 권한이 막혀 있어요.";
      permissionDialog("denied", startPreview, enterWithout);
      return false;
    }
    if (r.err) {
      const [v, a] = [await getMedia({ video: true }), await getMedia({ audio: true })];
      camErr = v.err ?? null;
      micErr = a.err ?? null;
      const tracks = [...(v.s?.getTracks() ?? []), ...(a.s?.getTracks() ?? [])];
      r = tracks.length ? { s: new MediaStream(tracks) } : { err: r.err };
    }
    checked = true;
    pv.srcObject = null;
    if (r.s) {
      preview = r.s;
      if (!pv.isConnected) return r.s.getTracks().forEach((t) => t.stop());
      pv.srcObject = r.s;
    }
    const why = (e) => MEDIA_ERR[e?.name] ?? "를 켜지 못했어요. 브라우저를 새로고침하거나 다른 브라우저(크롬 · 엣지)로 해 보세요.";
    if (camErr && micErr) showMsg(`카메라 · 마이크${why(camErr)}`, true);
    else if (camErr) showMsg(`카메라${why(camErr)} 카메라 없이 소리만으로도 들어갈 수 있어요.`, true);
    else if (micErr) showMsg(`마이크${why(micErr)} 들어가면 상대가 내 소리를 못 들어요.`, true);
    else if (r.err) showMsg(`카메라 · 마이크${why(r.err)}`, true);
    else msg.textContent = "";
    return !!r.s;
  };
  // 이미 허용했으면 바로 미리보기, 아니면 화면 안 안내 창에서 '허용하기'를 눌러 브라우저 권한 창을 띄운다
  mediaPermission().then((st) => {
    if (st === "granted") startPreview();
    else permissionDialog(st, startPreview, enterWithout);
  });
  const stopPreview = () => preview?.getTracks().forEach((t) => t.stop());
  box.querySelector("#pure").addEventListener("change", (e) => {
    pure = e.target.checked;
    localStorage.setItem(PURE_KEY, pure ? "1" : "0");
    box.querySelector("#pureNote").style.display = pure ? "" : "none";
  });
  const enterBtn = box.querySelector("#enter");
  const doEnter = async (viewOnly = false) => {
    const [lk, join] = await Promise.all([loadSdk(), api.lessonRoom(o.id)]);
    stopPreview();
    await enterRoom(box, o, lk, join, pure, { viewOnly });
  };
  // 카메라 · 마이크 없이 보기 · 듣기만 하고 들어간다(QA M-12). 안에서 권한을 풀면 켤 수 있다
  function enterWithout() {
    return busy(enterBtn, () => doEnter(true));
  }
  enterBtn.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!preview && !checked) {
        const st = await mediaPermission();
        if (st !== "granted") return permissionDialog(st, startPreview, enterWithout);
      }
      await doEnter(!preview);
    }),
  );
  watchLeave(box, stopPreview);
}

/** 녹화 방식 고르기. 'video' · 'audio' · null(닫기) */
function recordDialog() {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    ov.innerHTML = String(html`<div class="dialog" role="dialog" aria-modal="true"><h3>녹화 · 녹음</h3>
      <p class="sub">이 기기에서 녹화해 끝나면 파일로 바로 저장해요(서버에는 올리지 않아요). 시작하면 상대에게도 녹화 중이라고 알려요.</p>
      <ul style="margin:12px 0 0 18px;font-size:13.5px;line-height:1.8;color:var(--sub)"><li><b>녹화</b>: 상대 화면을 크게, 내 화면을 작게 + 두 사람 소리</li><li><b>녹음</b>: 두 사람 소리만(파일이 훨씬 작아요)</li>
      <li>녹화하는 동안 이 탭을 닫거나 다른 화면으로 가지 마세요. 길게 녹화하면 기기 메모리를 많이 써요(녹화 1시간 ≈ 700MB).</li></ul>
      <div class="acts" style="margin-top:20px"><button type="button" class="b" data-k="">닫기</button><button type="button" class="b" data-k="audio">녹음 시작</button><button type="button" class="b dk" data-k="video">녹화 시작</button></div></div>`);
    document.body.append(ov);
    ov.addEventListener("click", (e) => {
      const k = e.target.closest("[data-k]");
      if (!k && e.target !== ov) return;
      ov.remove();
      resolve(k?.dataset.k || null);
    });
  });
}

/** 카메라 · 마이크 권한 상태: granted / denied / prompt(묻기 전 · 알 수 없음) */
async function mediaPermission() {
  try {
    const [c, m] = await Promise.all(["camera", "microphone"].map((name) => navigator.permissions.query({ name })));
    if (c.state === "denied" || m.state === "denied") return "denied";
    if (c.state === "granted" && m.state === "granted") return "granted";
  } catch {
    // Safari · Firefox 일부는 camera 권한 조회를 지원하지 않는다 → 물어본다
  }
  return "prompt";
}

/** 권한 안내 창. prompt: '허용하기'로 브라우저 권한 창을 띄운다. denied: 다시 켜는 방법을 알려 준다 */
function permissionDialog(kind, retry, without = null) {
  document.querySelector(".dialog-ov.perm")?.remove();
  const ov = document.createElement("div");
  ov.className = "dialog-ov perm";
  ov.innerHTML = String(
    kind === "prompt"
      ? html`<div class="dialog" role="dialog" aria-modal="true"><h3>카메라 · 마이크를 켜 주세요</h3>
          <p class="sub">화상 레슨에서 얼굴과 연주 소리를 전하려면 카메라 · 마이크가 필요해요. '허용하기'를 누른 뒤 브라우저가 묻는 창에서 <b>허용</b>을 눌러 주세요.</p>
          ${without ? html`<p class="note" style="margin-top:10px">카메라 · 마이크가 없어도 상대를 보고 들을 수는 있어요.</p>` : ""}
          <div class="acts" style="margin-top:20px"><button type="button" class="b" data-x>나중에</button>${without ? html`<button type="button" class="b" data-wo>보기 · 듣기만 하고 들어가기</button>` : ""}<button type="button" class="b dk" data-ok>허용하기</button></div></div>`
      : html`<div class="dialog" role="dialog" aria-modal="true"><h3>카메라 · 마이크가 막혀 있어요</h3>
          <p class="sub">예전에 '차단'을 눌러서 브라우저가 다시 묻지 않아요. 아래처럼 풀어 주세요.</p>
          <ol style="margin:12px 0 0 18px;font-size:14px;line-height:1.9;color:var(--sub)"><li>주소창 왼쪽의 자물쇠(또는 설정) 아이콘을 눌러요</li><li>카메라 · 마이크를 <b>허용</b>으로 바꿔요</li><li>아래 '다시 확인'을 눌러요(안 되면 새로고침)</li></ol>
          ${without ? html`<p class="note" style="margin-top:10px">풀지 않아도 상대를 보고 들을 수는 있어요(상대는 내 얼굴 · 소리를 못 받아요).</p>` : ""}
          <div class="acts" style="margin-top:20px"><button type="button" class="b" data-x>닫기</button>${without ? html`<button type="button" class="b" data-wo>보기 · 듣기만 하고 들어가기</button>` : ""}<button type="button" class="b dk" data-ok>다시 확인</button></div></div>`,
  );
  document.body.append(ov);
  const close = () => ov.remove();
  ov.querySelector("[data-x]").addEventListener("click", close);
  ov.querySelector("[data-wo]")?.addEventListener("click", () => (close(), without()));
  ov.querySelector("[data-ok]").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    close();
    await retry();
  });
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

async function enterRoom(box, o, lk, join, pure, { viewOnly = false } = {}) {
  const room = new lk.Room({ adaptiveStream: true, dynacast: true });
  const peerName = o.myRole === "expert" ? "수강생" : "선생님";
  box.innerHTML = String(html`<div class="rv">
      <div class="rv-grid" data-me="mini">
        <div class="rv-tile" id="remote"><p class="rv-wait" id="wait">${peerName}을 기다리고 있어요…</p><span class="rv-name">${peerName}<i class="rv-lvl" id="plvl"><b></b></i></span>
          <p class="rv-prec" id="peerRec" hidden>● ${peerName}이 녹화하고 있어요</p><button type="button" class="b rv-audio" id="playAudio" hidden>눌러서 ${peerName} 소리 켜기</button><button type="button" class="rv-fs" data-c="land" aria-label="전체화면 · 가로로 보기">⛶</button></div>
        <div class="rv-tile me" id="local" data-c="me-toggle" title="끌어서 옮기기 · 눌러서 나란히 보기 / 작게"><p class="rv-wait" id="lwait">카메라가 꺼져 있어요</p><span class="rv-name">나</span></div>
      </div>
      <div class="rv-bar">
        <span class="rv-time" id="tm"></span>
        <button type="button" class="b sm" data-c="mic">${viewOnly ? "마이크 켜기" : "마이크 끄기"}</button><span class="rv-lvl me" id="mlvl" title="내 마이크 소리 크기"><b></b></span>
        <button type="button" class="b sm" data-c="cam">${viewOnly ? "카메라 켜기" : "카메라 끄기"}</button>
        <label class="pure sm"><input type="checkbox" id="rpure" ${pure ? "checked" : ""}/> 원음 모드</label>
        <span class="rv-q" id="q"></span>
        <span class="rv-seg" role="group" aria-label="내 화면">
          <button type="button" class="b sm" data-me="side">나란히</button><button type="button" class="b sm on" data-me="mini">내 화면 작게</button><button type="button" class="b sm" data-me="hidden">내 화면 숨기기</button>
        </span>
        <button type="button" class="b sm rv-pc" data-c="full">전체화면</button>
        <button type="button" class="b sm rv-land" data-c="land">전체화면 · 가로</button>
        ${join.recording !== false && canRecord() ? html`<button type="button" class="b sm" data-c="rec">녹화 · 녹음</button><span class="rv-rec" id="recOn" hidden></span>` : ""}
        <button type="button" class="b sm" id="refsIn">자료 · 지난 코멘트</button>
        <button type="button" class="b sm rd" data-c="leave">나가기</button>
      </div>
      <p class="alert gd" id="rnote" style="margin-top:10px;${pure ? "" : "display:none"}">원음 모드가 켜져 있어요. 꼭 <b>이어폰</b>을 써 주세요.</p>
    </div>`);
  const remoteEl = box.querySelector("#remote");
  box.querySelector("#refsIn").addEventListener("click", () => lessonRefsDialog(o));
  // 녹화 · 녹음(브라우저에서, 내 기기에 저장). 시작 · 끝은 상대에게 알린다
  const recorder = createRecorder(room, box);
  const recBtn = box.querySelector('[data-c="rec"]');
  const recOn = box.querySelector("#recOn");
  let recTick = null;
  const sendRec = (on) =>
    room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ on })), { reliable: true, topic: "rec" }).catch(() => {});
  const startRec = async (kind) => {
    await recorder.start(kind);
    sendRec(true);
    recBtn.textContent = kind === "video" ? "녹화 끝내고 저장" : "녹음 끝내고 저장";
    recBtn.classList.add("rd");
    recOn.hidden = false;
    const label = kind === "video" ? "녹화 중" : "녹음 중";
    const draw = () => {
      const s = Math.floor((Date.now() - recorder.active.startedAt) / 1000);
      recOn.textContent = `● ${label} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    draw();
    recTick = setInterval(() => recorder.active && draw(), 1000);
  };
  const stopRec = async () => {
    if (!recorder.active) return;
    clearInterval(recTick);
    if (recBtn) {
      recBtn.textContent = "녹화 · 녹음";
      recBtn.classList.remove("rd");
    }
    if (recOn) recOn.hidden = true;
    sendRec(false);
    const saved = await recorder.stop();
    if (saved) toast(saved.size ? `${saved.name} 파일을 저장했어요` : "녹화된 내용이 없어요");
  };
  const localEl = box.querySelector("#local");
  const waitEl = box.querySelector("#wait");
  const playBtn = box.querySelector("#playAudio");
  // 브라우저가 소리 자동 재생을 막으면(아이폰 · 화면을 누르기 전) 상대 소리가 안 들린다 — 눌러서 켜는 버튼을 상대 화면 위에 띄운다
  const syncAudio = () => (playBtn.hidden = room.canPlaybackAudio);
  playBtn.addEventListener("click", () => room.startAudio().then(syncAudio, syncAudio));

  const attach = (track, target) => {
    // 먼저 들어와 있던 상대의 트랙은 구독 이벤트와 아래 순회 양쪽에서 올 수 있다 — 한 번만 붙인다
    if (track.attachedElements.length) return;
    const m = track.attach();
    m.dataset.sid = track.sid ?? "";
    if (track.kind === "video") target.prepend(m);
    else document.body.append(m); // 소리는 화면 밖에서 재생
  };
  // 상대 상태 안내: 아직 안 들어옴 / 들어왔지만 카메라 꺼짐(마이크 상태 포함) / 영상 보임
  let peerLeft = false;
  const refreshPeer = () => {
    const peer = [...room.remoteParticipants.values()][0];
    if (!peer) {
      waitEl.style.display = "";
      waitEl.style.background = "";
      waitEl.textContent = peerLeft ? `${peerName}이 나갔어요. 다시 들어오면 이어져요.` : `${peerName}을 기다리고 있어요…`;
      return;
    }
    const pubs = [...peer.trackPublications.values()];
    const cam = pubs.find((x) => x.kind === "video" && x.track && !x.isMuted);
    if (cam) {
      waitEl.style.display = "none";
      return;
    }
    const mic = pubs.some((x) => x.kind === "audio" && !x.isMuted);
    waitEl.style.display = "";
    waitEl.style.background = "var(--dark)"; // 멈춘 마지막 화면을 가린다
    waitEl.textContent = `${peerName}이 들어왔어요. 카메라가 꺼져 있어요${mic ? "" : " · 마이크도 꺼져 있어요"}.`;
  };
  room
    .on(lk.RoomEvent.TrackSubscribed, (track) => {
      attach(track, remoteEl);
      refreshPeer();
      recorder.wireAudio();
    })
    .on(lk.RoomEvent.TrackUnsubscribed, (track) => {
      // SDK가 먼저 떼어 낸 경우도 있어서 붙일 때 단 표시(data-sid)로도 찾아 지운다
      track.detach().forEach((m) => m.remove());
      if (track.sid) document.querySelectorAll(`[data-sid="${track.sid}"]`).forEach((m) => m.remove());
      refreshPeer();
      recorder.wireAudio();
    })
    .on(lk.RoomEvent.ParticipantConnected, () => {
      refreshPeer();
      if (recorder.active) sendRec(true); // 녹화 중에 상대가 (다시) 들어오면 다시 알린다
    })
    .on(lk.RoomEvent.DataReceived, (payload, _p, _kind, topic) => {
      if (topic !== "rec") return;
      try {
        const on = JSON.parse(new TextDecoder().decode(payload)).on === true;
        box.querySelector("#peerRec").hidden = !on;
        toast(on ? `${peerName}이 녹화를 시작했어요` : `${peerName}이 녹화를 끝냈어요`);
      } catch {
        // 모르는 메시지는 무시
      }
    })
    .on(lk.RoomEvent.LocalTrackUnpublished, () => recorder.wireAudio())
    .on(lk.RoomEvent.TrackPublished, refreshPeer)
    .on(lk.RoomEvent.TrackUnpublished, refreshPeer)
    .on(lk.RoomEvent.TrackMuted, (_pub, p) => !p.isLocal && refreshPeer())
    .on(lk.RoomEvent.TrackUnmuted, (_pub, p) => !p.isLocal && refreshPeer())
    .on(lk.RoomEvent.ParticipantDisconnected, () => {
      peerLeft = true;
      refreshPeer();
    })
    .on(lk.RoomEvent.LocalTrackPublished, (pub) => {
      recorder.wireAudio();
      if (pub.track?.kind !== "video") return;
      localEl.querySelector("video")?.remove();
      localEl.prepend(pub.track.attach());
      box.querySelector("#lwait").style.display = "none";
    })
    .on(lk.RoomEvent.ConnectionQualityChanged, (q, p) => {
      if (p.isLocal) box.querySelector("#q").textContent = { excellent: "연결 좋음", good: "연결 보통", poor: "연결 약함", lost: "연결 끊김" }[q] ?? "";
    })
    .on(lk.RoomEvent.Reconnecting, () => toast("연결이 끊겨 다시 잇는 중이에요"))
    .on(lk.RoomEvent.Disconnected, () => {
      stopRec(); // 연결이 끊겨도 그때까지 녹화한 것은 저장한다
      if (box.isConnected) drawLeft(box, o);
    })
    .on(lk.RoomEvent.AudioPlaybackStatusChanged, syncAudio);
  document.addEventListener("click", () => room.startAudio().then(syncAudio, syncAudio), { once: true });

  await room.connect(join.url, join.token);
  // '레슨 입장'을 누른 직후라 대부분 바로 켜진다. 막히면 버튼이 뜬다
  await room.startAudio().catch(() => {});
  syncAudio();
  if (viewOnly) toast("보기 · 듣기만 하고 들어왔어요. 권한을 풀면 아래 버튼으로 카메라 · 마이크를 켤 수 있어요");
  else {
    await room.localParticipant.setCameraEnabled(true).catch(() => toast("카메라를 켜지 못했어요"));
    await publishMic(lk, room, pure).catch(() => toast("마이크를 켜지 못했어요"));
  }
  // 먼저 들어와 있던 상대
  room.remoteParticipants.forEach((p) =>
    p.trackPublications.forEach((pub) => {
      if (pub.track) {
        attach(pub.track, remoteEl);
      }
    }),
  );
  refreshPeer();
  const stopMeters = startMeters(box, room);
  const stopTimer = startTimer(box, room, join.limit);
  room.on(lk.RoomEvent.Disconnected, () => {
    stopMeters();
    stopTimer();
  });

  const bar = box.querySelector(".rv");
  // 내 화면: 작게(왼쪽 아래) · 나란히 · 숨기기. 작은 창을 누르면 나란히, 나란히에서 누르면 다시 작게
  const grid = box.querySelector(".rv-grid");
  // 작은 내 화면은 끌어서 옮긴다. 위치는 남는 공간에 대한 비율로 기억해 전체화면 · 가로로 바뀌어도 안쪽에 머문다
  const mePos = { fx: 0, fy: 1 }; // 처음은 왼쪽 아래
  const placeMe = () => {
    if (grid.dataset.me !== "mini") {
      localEl.style.left = localEl.style.top = localEl.style.bottom = "";
      return;
    }
    const pad = grid.offsetWidth < 500 ? 8 : 12;
    const W = Math.max(0, grid.offsetWidth - localEl.offsetWidth - pad * 2);
    const H = Math.max(0, grid.offsetHeight - localEl.offsetHeight - pad * 2);
    localEl.style.left = `${pad + W * mePos.fx}px`;
    localEl.style.top = `${pad + H * mePos.fy}px`;
    localEl.style.bottom = "auto";
  };
  new ResizeObserver(placeMe).observe(grid);
  localEl.style.touchAction = "none";
  localEl.addEventListener("pointerdown", (e) => {
    if (grid.dataset.me !== "mini" || e.button > 0) return;
    const pad = grid.offsetWidth < 500 ? 8 : 12;
    const start = { x: e.clientX, y: e.clientY, l: localEl.offsetLeft - pad, t: localEl.offsetTop - pad };
    const rot = box.querySelector(".rv")?.classList.contains("rot"); // 화면을 90도 돌린 가로 보기: 손가락 방향을 돌려서 계산
    let moved = false;
    localEl.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const sx = ev.clientX - start.x;
      const sy = ev.clientY - start.y;
      const [dx, dy] = rot ? [sy, -sx] : [sx, sy];
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      const W = Math.max(1, grid.offsetWidth - localEl.offsetWidth - pad * 2);
      const H = Math.max(1, grid.offsetHeight - localEl.offsetHeight - pad * 2);
      mePos.fx = Math.min(1, Math.max(0, (start.l + dx) / W));
      mePos.fy = Math.min(1, Math.max(0, (start.t + dy) / H));
      placeMe();
    };
    const up = () => {
      localEl.removeEventListener("pointermove", move);
      localEl.removeEventListener("pointerup", up);
      localEl.removeEventListener("pointercancel", up);
      if (moved) {
        localEl.dataset.dragged = "1";
        setTimeout(() => delete localEl.dataset.dragged, 300);
      }
    };
    localEl.addEventListener("pointermove", move);
    localEl.addEventListener("pointerup", up);
    localEl.addEventListener("pointercancel", up);
  });
  const setMe = (mode) => {
    grid.dataset.me = mode;
    placeMe();
    box.querySelectorAll(".rv-seg [data-me]").forEach((x) => x.classList.toggle("on", x.dataset.me === mode));
  };
  bar.addEventListener("click", (e) => {
    const seg = e.target.closest(".rv-seg [data-me]");
    if (seg) return setMe(seg.dataset.me);
    if (e.target.closest('[data-c="me-toggle"]')) {
      if (localEl.dataset.dragged) return void delete localEl.dataset.dragged; // 끌어서 옮긴 직후의 클릭은 무시
      return setMe(grid.dataset.me === "mini" ? "side" : "mini");
    }
    const b = e.target.closest("button[data-c]");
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
        if (!on) localEl.querySelector("video")?.remove();
        else {
          const t = lp.getTrackPublication(lk.Track.Source.Camera)?.track;
          if (t && !localEl.querySelector("video")) localEl.prepend(t.attach());
        }
        box.querySelector("#lwait").style.display = on ? "none" : "";
        b.textContent = on ? "카메라 끄기" : "카메라 켜기";
      } else if (b.dataset.c === "full") {
        await toggleFull(box.querySelector(".rv"));
      } else if (b.dataset.c === "land") {
        await toggleLandscape(box.querySelector(".rv"));
      } else if (b.dataset.c === "rec") {
        if (recorder.active) await stopRec();
        else {
          const kind = await recordDialog();
          if (kind) await startRec(kind).catch(() => toast("녹화를 시작하지 못했어요. 크롬 · 엣지 · 사파리 최신 버전에서 해 주세요"));
        }
      } else if (b.dataset.c === "leave") {
        await stopRec();
        await exitFull(box.querySelector(".rv"));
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
  watchLeave(box, () => {
    stopRec();
    forgetFull();
    room.disconnect();
  });
}

/**
 * 전체화면 켜고 끄기. 브라우저 전체화면(Fullscreen API)을 쓰고, 지원하지 않으면(아이폰 Safari) 화면을 꽉 채우는 모양으로.
 * 버튼 글자는 상태에 맞춰 바꾼다.
 */
/*
 * 전체화면 · 가로 보기. 끝내는 길은 모두 exitFull 하나로 모은다:
 * 버튼 · PC Esc · 폰 뒤로 가기 · 브라우저가 전체화면을 스스로 끝냈을 때.
 * 뒤로 가기는 들어갈 때 주소 기록에 표시(rvFull)를 하나 쌓아 두고, 그 표시가 빠지면(popstate) 방을 떠나지 않고 전체화면만 끝낸다.
 */
let fsMarker = false; // 주소 기록에 표시를 쌓아 둠
let fsSkip = false; // 우리가 표시를 지우느라 부른 history.back()의 popstate는 무시
window.__rvPopGuard = () => {
  if (fsSkip) {
    fsSkip = false;
    return true;
  }
  if (fsMarker) {
    fsMarker = false;
    const rv = document.querySelector(".rv");
    if (rv) exitFull(rv, { fromPop: true });
    return true;
  }
  return false;
};
const isFull = (rv) => rv.classList.contains("full") || rv.dataset.fs === "1" || rv.dataset.land === "1";

function markFull(rv) {
  if (!fsMarker) {
    history.pushState({ ...(history.state ?? {}), rvFull: true }, "", location.href);
    fsMarker = true;
  }
  if (!rv.dataset.fsWatch) {
    rv.dataset.fsWatch = "1";
    // 브라우저 전체화면이 Esc · 뒤로 가기로 먼저 끝나도 화면 상태를 맞춘다
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && rv.isConnected && (rv.dataset.fs === "1" || rv.dataset.land === "1")) exitFull(rv);
    });
    // 전체화면 API가 없어 화면만 꽉 채운 경우(아이폰 등) Esc
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && rv.isConnected && rv.classList.contains("full")) exitFull(rv);
    });
  }
}

/** 전체화면 · 가로 보기를 모두 끝내고 작은 세로 화면으로 돌아간다. 방은 그대로 */
async function exitFull(rv, { fromPop = false } = {}) {
  rv.dataset.land = "";
  rv.dataset.fs = "";
  rv.classList.remove("full", "rot");
  document.body.style.overflow = "";
  try {
    screen.orientation?.unlock?.();
  } catch {
    // 고정을 안 했으면 무시
  }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  rv.querySelectorAll(".rv-land").forEach((x) => (x.textContent = "전체화면 · 가로"));
  const pc = rv.querySelector('[data-c="full"]');
  if (pc) pc.textContent = "전체화면";
  if (!fromPop && fsMarker) {
    fsMarker = false;
    fsSkip = true;
    history.back();
  }
}

/** 방을 떠날 때: 쌓아 둔 표시는 건드리지 않고(이미 다른 화면으로 가는 중) 상태만 푼다 */
function forgetFull() {
  fsMarker = false;
  fsSkip = false;
  document.body.style.overflow = "";
}

/**
 * 폰 '전체화면 · 가로': 문서 전체를 전체화면으로 열고 가로로 고정한다(안드로이드).
 * 가로 고정이 안 되면(아이폰 · 자동 회전 꺼짐) 화면을 90도 돌려서 가로로 보여 준다(.rot).
 */
async function toggleLandscape(rv) {
  if (isFull(rv)) return exitFull(rv);
  const root = document.documentElement;
  if (root.requestFullscreen && document.fullscreenEnabled) await root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  let locked = false;
  try {
    await screen.orientation.lock("landscape");
    locked = true;
  } catch {
    locked = false;
  }
  rv.dataset.land = "1";
  rv.classList.add("full");
  if (!locked) rv.classList.add("rot");
  document.body.style.overflow = "hidden";
  rv.querySelectorAll(".rv-land").forEach((x) => (x.textContent = "전체화면 끝내기"));
  markFull(rv);
}

/** PC '전체화면'. 전체화면 API가 없으면 화면을 꽉 채우는 모양으로 */
async function toggleFull(rv) {
  if (isFull(rv)) return exitFull(rv);
  let real = false;
  if (rv.requestFullscreen && document.fullscreenEnabled) {
    real = await rv.requestFullscreen().then(() => true, () => false);
  }
  if (real) rv.dataset.fs = "1";
  else {
    rv.classList.add("full");
    document.body.style.overflow = "hidden";
  }
  const pc = rv.querySelector('[data-c="full"]');
  if (pc) pc.textContent = "전체화면 끝내기";
  markFull(rv);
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

/**
 * 소리 크기 표시: 아래 바에 내 마이크, 상대 이름 옆에 상대 소리. 소리가 안 들린다는 문제를 어느 쪽 탓인지 바로 볼 수 있게.
 * 마이크를 켰는데 20초 동안 내 소리가 전혀 안 잡히면 한 번 알려 준다.
 */
function startMeters(box, room) {
  const mine = box.querySelector("#mlvl b");
  const peer = box.querySelector("#plvl b");
  let silentSince = Date.now();
  let warned = false;
  const bar = (el, v) => {
    // audioLevel은 0~1, 말소리는 보통 0.01~0.3이라 제곱근으로 키워 보여 준다
    el.style.width = `${Math.round(Math.min(1, Math.sqrt(v || 0) * 1.6) * 100)}%`;
  };
  const t = setInterval(() => {
    const lp = room.localParticipant;
    bar(mine, lp.isMicrophoneEnabled ? lp.audioLevel : 0);
    const p = [...room.remoteParticipants.values()][0];
    bar(peer, p?.audioLevel ?? 0);
    if (!lp.isMicrophoneEnabled || lp.audioLevel > 0.002) silentSince = Date.now();
    else if (!warned && Date.now() - silentSince > 20_000) {
      warned = true;
      toast("내 마이크 소리가 잡히지 않아요. 마이크 연결 · 기기 설정의 입력 장치를 확인해 주세요");
    }
  }, 150);
  return () => clearInterval(t);
}

/**
 * 시간 안내(2026-12-10 회의: 칼같이 끊지 않는다): 시작 전엔 'N분 뒤 시작', 시작 뒤엔 경과 시간만 보여 준다.
 * 예정 시간이 지나면 부드럽게 한 번 알리기만 하고 방은 그대로 — 조금 넘기는 건 선생님이 정해요.
 * limit = 서버가 준 { lessonStartsAt, lessonEndsAt, closesAt }. closesAt(토큰 만료 상한)에도 화면이 내보내지 않는다.
 */
function startTimer(box, room, limit) {
  const tm = box.querySelector("#tm");
  const start = Date.parse(limit?.lessonStartsAt ?? "");
  const end = Date.parse(limit?.lessonEndsAt ?? "");
  if (!tm || Number.isNaN(start)) return () => {};
  let told = false;
  const tick = () => {
    const now = Date.now();
    if (now < start) {
      tm.textContent = `${Math.ceil((start - now) / 60_000)}분 뒤 시작`;
      return;
    }
    const over = !Number.isNaN(end) && now >= end;
    tm.textContent = `시작 후 ${Math.floor((now - start) / 60_000)}분 지났어요${over ? " · 예정 시간이 지났어요 · 마무리는 선생님이 정해요" : ""}`;
    if (over && !told) {
      told = true;
      toast("예정 시간이 지났어요. 마무리는 선생님이 정해요");
    }
  };
  const t = setInterval(tick, 1000);
  tick();
  return () => clearInterval(t);
}

function drawLeft(box, o) {
  document.querySelectorAll("body > audio").forEach((m) => m.remove());
  box.innerHTML = String(
    html`<div class="pn"><h3>레슨 방에서 나왔어요</h3><p class="sub">레슨 중에는 물론, 예정 시간이 조금 지나도 다시 들어갈 수 있어요.</p>
      <p style="margin-top:16px;display:flex;gap:8px"><a class="b dk" href="/orders/${o.id}/room" data-re>다시 입장</a><a class="b" href="/orders/${o.id}">레슨 상세</a></p></div>`,
  );
  box.querySelector("[data-re]")?.addEventListener("click", (e) => {
    e.preventDefault();
    drawLobby(box, o);
  });
}
