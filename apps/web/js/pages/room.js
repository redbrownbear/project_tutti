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
      <div class="rv-pre"><video id="pv" autoplay muted playsinline></video><p class="sub" id="pvmsg">카메라 · 마이크를 확인하고 있어요…</p></div></div></div>
    <aside class="stick"><div class="pn">
      <label class="pure"><input type="checkbox" id="pure" ${pure ? "checked" : ""}/> <b>원음 모드</b></label>
      <p class="note">잡음 제거 · 에코 제거 · 자동 음량을 끄고 악기 소리를 고음질 스테레오로 그대로 보내요.</p>
      <p class="alert gd" id="pureNote" style="margin-top:10px;${pure ? "" : "display:none"}">원음 모드에서는 꼭 <b>이어폰</b>을 써 주세요. 스피커로 들으면 상대 소리가 다시 들어가 울려요.</p>
      <div style="margin-top:20px;display:grid;gap:8px"><button type="button" class="b dk w" id="enter" ${st.ok ? "" : "disabled"}>레슨 입장</button>
      ${st.text ? html`<p class="note">${st.text}</p>` : ""}</div>
    </div></aside></div>`);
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
      permissionDialog("denied", startPreview);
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
    else permissionDialog(st, startPreview);
  });
  const stopPreview = () => preview?.getTracks().forEach((t) => t.stop());
  box.querySelector("#pure").addEventListener("change", (e) => {
    pure = e.target.checked;
    localStorage.setItem(PURE_KEY, pure ? "1" : "0");
    box.querySelector("#pureNote").style.display = pure ? "" : "none";
  });
  box.querySelector("#enter").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!preview && !checked) {
        const st = await mediaPermission();
        if (st !== "granted") return permissionDialog(st, startPreview);
      }
      const [lk, join] = await Promise.all([loadSdk(), api.lessonRoom(o.id)]);
      stopPreview();
      await enterRoom(box, o, lk, join, pure);
    }),
  );
  watchLeave(box, stopPreview);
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
function permissionDialog(kind, retry) {
  document.querySelector(".dialog-ov.perm")?.remove();
  const ov = document.createElement("div");
  ov.className = "dialog-ov perm";
  ov.innerHTML = String(
    kind === "prompt"
      ? html`<div class="dialog" role="dialog" aria-modal="true"><h3>카메라 · 마이크를 켜 주세요</h3>
          <p class="sub">화상 레슨에서 얼굴과 연주 소리를 전하려면 카메라 · 마이크가 필요해요. '허용하기'를 누른 뒤 브라우저가 묻는 창에서 <b>허용</b>을 눌러 주세요.</p>
          <div class="acts" style="margin-top:20px"><button type="button" class="b" data-x>나중에</button><button type="button" class="b dk" data-ok>허용하기</button></div></div>`
      : html`<div class="dialog" role="dialog" aria-modal="true"><h3>카메라 · 마이크가 막혀 있어요</h3>
          <p class="sub">예전에 '차단'을 눌러서 브라우저가 다시 묻지 않아요. 아래처럼 풀어 주세요.</p>
          <ol style="margin:12px 0 0 18px;font-size:14px;line-height:1.9;color:var(--sub)"><li>주소창 왼쪽의 자물쇠(또는 설정) 아이콘을 눌러요</li><li>카메라 · 마이크를 <b>허용</b>으로 바꿔요</li><li>아래 '다시 확인'을 눌러요(안 되면 새로고침)</li></ol>
          <div class="acts" style="margin-top:20px"><button type="button" class="b" data-x>닫기</button><button type="button" class="b dk" data-ok>다시 확인</button></div></div>`,
  );
  document.body.append(ov);
  const close = () => ov.remove();
  ov.querySelector("[data-x]").addEventListener("click", close);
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

async function enterRoom(box, o, lk, join, pure) {
  const room = new lk.Room({ adaptiveStream: true, dynacast: true });
  const peerName = o.myRole === "expert" ? "수강생" : "선생님";
  box.innerHTML = String(html`<div class="rv">
      <div class="rv-grid" data-me="mini">
        <div class="rv-tile" id="remote"><p class="rv-wait" id="wait">${peerName}을 기다리고 있어요…</p><span class="rv-name">${peerName}</span><button type="button" class="rv-fs" data-c="land" aria-label="전체화면 · 가로로 보기">⛶</button></div>
        <div class="rv-tile me" id="local" data-c="me-toggle" title="눌러서 나란히 보기 / 작게"><p class="rv-wait" id="lwait">카메라가 꺼져 있어요</p><span class="rv-name">나</span></div>
      </div>
      <div class="rv-bar">
        <button type="button" class="b sm" data-c="mic">마이크 끄기</button>
        <button type="button" class="b sm" data-c="cam">카메라 끄기</button>
        <label class="pure sm"><input type="checkbox" id="rpure" ${pure ? "checked" : ""}/> 원음 모드</label>
        <span class="rv-q" id="q"></span>
        <span class="rv-seg" role="group" aria-label="내 화면">
          <button type="button" class="b sm" data-me="side">나란히</button><button type="button" class="b sm on" data-me="mini">내 화면 작게</button><button type="button" class="b sm" data-me="hidden">내 화면 숨기기</button>
        </span>
        <button type="button" class="b sm rv-pc" data-c="full">전체화면</button>
        <button type="button" class="b sm rv-land" data-c="land">전체화면 · 가로</button>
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
    })
    .on(lk.RoomEvent.TrackUnsubscribed, (track) => {
      // SDK가 먼저 떼어 낸 경우도 있어서 붙일 때 단 표시(data-sid)로도 찾아 지운다
      track.detach().forEach((m) => m.remove());
      if (track.sid) document.querySelectorAll(`[data-sid="${track.sid}"]`).forEach((m) => m.remove());
      refreshPeer();
    })
    .on(lk.RoomEvent.ParticipantConnected, refreshPeer)
    .on(lk.RoomEvent.TrackPublished, refreshPeer)
    .on(lk.RoomEvent.TrackUnpublished, refreshPeer)
    .on(lk.RoomEvent.TrackMuted, (_pub, p) => !p.isLocal && refreshPeer())
    .on(lk.RoomEvent.TrackUnmuted, (_pub, p) => !p.isLocal && refreshPeer())
    .on(lk.RoomEvent.ParticipantDisconnected, () => {
      peerLeft = true;
      refreshPeer();
    })
    .on(lk.RoomEvent.LocalTrackPublished, (pub) => {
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
      }
    }),
  );
  refreshPeer();

  const bar = box.querySelector(".rv");
  // 내 화면: 작게(왼쪽 아래) · 나란히 · 숨기기. 작은 창을 누르면 나란히, 나란히에서 누르면 다시 작게
  const grid = box.querySelector(".rv-grid");
  const setMe = (mode) => {
    grid.dataset.me = mode;
    box.querySelectorAll(".rv-seg [data-me]").forEach((x) => x.classList.toggle("on", x.dataset.me === mode));
  };
  bar.addEventListener("click", (e) => {
    const seg = e.target.closest(".rv-seg [data-me]");
    if (seg) return setMe(seg.dataset.me);
    if (e.target.closest('[data-c="me-toggle"]')) return setMe(grid.dataset.me === "mini" ? "side" : "mini");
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
      } else if (b.dataset.c === "leave") {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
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
    document.body.style.overflow = "";
    room.disconnect();
  });
}

/**
 * 전체화면 켜고 끄기. 브라우저 전체화면(Fullscreen API)을 쓰고, 지원하지 않으면(아이폰 Safari) 화면을 꽉 채우는 모양으로.
 * 버튼 글자는 상태에 맞춰 바꾼다.
 */
/**
 * 폰 · 태블릿의 '전체화면 · 가로': 페이지 전체를 전체화면으로 열고 화면을 가로로 고정한다.
 * 가로 고정이 안 되면(삼성 인터넷 일부 · 자동 회전 꺼짐 · 아이폰) 화상 화면 자체를 90도 돌려 가로로 보여 준다.
 * (화상 화면만 전체화면으로 열면 브라우저가 돌리기를 막아서 페이지 전체를 연다.) 끝내면 세로로 돌아온다.
 */
async function toggleLandscape(rv) {
  const label = (t) => rv.querySelectorAll(".rv-land").forEach((x) => (x.textContent = t));
  const off = async () => {
    rv.dataset.land = "";
    rv.classList.remove("full", "rot");
    document.body.style.overflow = "";
    try {
      screen.orientation?.unlock?.();
    } catch {
      // 고정을 안 했으면 무시
    }
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    label("전체화면 · 가로");
  };
  if (rv.dataset.land === "1") return off();
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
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
  label("전체화면 끝내기");
  // 뒤로 가기 · Esc로 전체화면이 끝나면 가로 보기도 끝낸다
  if (document.fullscreenElement) {
    const done = () => {
      if (document.fullscreenElement) return;
      document.removeEventListener("fullscreenchange", done);
      if (rv.dataset.land === "1") off();
    };
    document.addEventListener("fullscreenchange", done);
  }
}

async function toggleFull(rv) {
  const btn = rv.querySelector('[data-c="full"]');
  const sync = () => {
    const on = document.fullscreenElement === rv || rv.classList.contains("full");
    btn.textContent = on ? "전체화면 끝내기" : "전체화면";
  };
  if (!rv.dataset.fsWatch) {
    rv.dataset.fsWatch = "1";
    document.addEventListener("fullscreenchange", sync);
  }
  if (rv.requestFullscreen && document.fullscreenEnabled) {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await rv.requestFullscreen();
  } else {
    rv.classList.toggle("full");
    document.body.style.overflow = rv.classList.contains("full") ? "hidden" : "";
  }
  sync();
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
