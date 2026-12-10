// 화상 레슨 녹화 · 녹음(사용자 결정 2026-12-10: 브라우저에서 녹화해 내 기기에 저장, 서버 보관 없음).
// 녹화: 상대 화면을 크게, 내 화면을 오른쪽 아래 작게 한 장면으로 그려(canvas) 두 사람 소리와 함께 담는다.
// 녹음: 두 사람 소리만. 소리는 Web Audio로 섞는다(내 마이크 + 상대 소리).
// 끝나면 파일을 바로 내려받는다. 녹화 시작 · 끝은 상대에게 알린다(데이터 메시지 'rec').

// H.264 mp4가 되면 그것(어디서나 재생). 안 되면 webm — 그냥 'video/mp4'는 브라우저에 따라 VP9가 들어가 재생 못 하는 곳이 있어 마지막
const VIDEO_TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1.42E01F,opus", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
const AUDIO_TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
const W = 1280;
const H = 720;

/** 이 브라우저가 녹화 · 녹음을 할 수 있는지 */
export function canRecord() {
  return typeof window.MediaRecorder === "function" && typeof HTMLCanvasElement.prototype.captureStream === "function" && !!(window.AudioContext || window.webkitAudioContext);
}

function pickType(list) {
  return list.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
}

/** 파일 이름: lessonlink-video-20261210-1943.mp4 — 한글 이름은 일부 브라우저가 무시하고 "download"로 저장해서 영문으로 */
export function recordingName(kind, mime, at = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}`;
  const ext = mime.includes("mp4") ? (kind === "audio" ? "m4a" : "mp4") : "webm";
  return `lessonlink-${kind === "audio" ? "audio" : "video"}-${stamp}.${ext}`;
}

/**
 * 녹화기를 만든다. room: LiveKit Room, box: 방 화면(#remote · #local 안의 video를 그린다).
 * start(kind)는 사용자가 누른 버튼 처리 안에서 불러야 한다(AudioContext가 소리를 내려면 사용자 동작이 필요).
 */
export function createRecorder(room, box) {
  let rec = null; // { kind, recorder, chunks, ctx, dest, sources, draw, startedAt, mime }

  /** 지금 방에 있는 소리 트랙(내 마이크 + 상대)을 모두 섞는 쪽에 다시 잇는다. 트랙이 바뀔 때마다 부른다 */
  function wireAudio() {
    if (!rec) return;
    rec.sources.forEach((s) => s.disconnect());
    rec.sources = [];
    const tracks = [];
    room.localParticipant.audioTrackPublications?.forEach((pub) => pub.track?.mediaStreamTrack && !pub.isMuted && tracks.push(pub.track.mediaStreamTrack));
    room.remoteParticipants.forEach((p) =>
      p.audioTrackPublications?.forEach((pub) => pub.track?.mediaStreamTrack && tracks.push(pub.track.mediaStreamTrack)),
    );
    for (const t of tracks) {
      if (t.readyState !== "live") continue;
      const src = rec.ctx.createMediaStreamSource(new MediaStream([t]));
      src.connect(rec.dest);
      rec.sources.push(src);
    }
  }

  /** 상대 화면을 꽉 차게(비율 유지, 남는 곳은 검정), 내 화면을 오른쪽 아래 작게 그린다 */
  function drawFrame(g) {
    g.fillStyle = "#14120f";
    g.fillRect(0, 0, W, H);
    const fit = (v, x, y, w, h) => {
      if (!v || v.readyState < 2 || !v.videoWidth) return false;
      const s = Math.min(w / v.videoWidth, h / v.videoHeight);
      const dw = v.videoWidth * s;
      const dh = v.videoHeight * s;
      g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      return true;
    };
    fit(box.querySelector("#remote video"), 0, 0, W, H);
    const me = box.querySelector("#local video");
    if (me && me.videoWidth) {
      const w = 320;
      const h = Math.round((w * me.videoHeight) / me.videoWidth);
      const x = W - w - 20;
      const y = H - h - 20;
      g.fillStyle = "#000";
      g.fillRect(x - 2, y - 2, w + 4, h + 4);
      fit(me, x, y, w, h);
    }
  }

  async function start(kind) {
    if (rec) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    await ctx.resume().catch(() => {});
    const dest = ctx.createMediaStreamDestination();
    const tracks = [...dest.stream.getAudioTracks()];
    let draw = null;
    if (kind === "video") {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext("2d");
      drawFrame(g);
      // 탭이 뒤로 가도 멈추지 않게 requestAnimationFrame 대신 타이머로 그린다(뒤로 가면 브라우저가 느리게 돌린다)
      draw = setInterval(() => drawFrame(g), 1000 / 30);
      tracks.push(...canvas.captureStream(30).getVideoTracks());
    }
    const mime = pickType(kind === "video" ? VIDEO_TYPES : AUDIO_TYPES);
    const recorder = new MediaRecorder(new MediaStream(tracks), {
      ...(mime ? { mimeType: mime } : {}),
      audioBitsPerSecond: 128_000,
      ...(kind === "video" ? { videoBitsPerSecond: 1_500_000 } : {}),
    });
    rec = { kind, recorder, chunks: [], ctx, dest, sources: [], draw, startedAt: Date.now(), mime: recorder.mimeType || mime || (kind === "video" ? "video/webm" : "audio/webm") };
    const mine = rec;
    recorder.ondataavailable = (e) => e.data.size && mine.chunks.push(e.data);
    wireAudio();
    recorder.start(1000); // 1초마다 조각을 받아 둔다(중간에 끊겨도 그때까지는 남게)
  }

  /** 녹화를 끝내고 파일을 내려받는다. 저장한 파일 이름을 돌려준다(녹화 중이 아니면 null) */
  async function stop() {
    if (!rec) return null;
    const r = rec;
    rec = null;
    if (r.recorder.state !== "inactive") {
      await new Promise((resolve) => {
        r.recorder.onstop = resolve;
        r.recorder.stop();
      });
    }
    clearInterval(r.draw);
    r.sources.forEach((s) => s.disconnect());
    r.ctx.close().catch(() => {});
    const blob = new Blob(r.chunks, { type: r.mime.split(";")[0] });
    const name = recordingName(r.kind, r.mime);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { name, size: blob.size };
  }

  return {
    start,
    stop,
    wireAudio,
    get active() {
      return rec ? { kind: rec.kind, startedAt: rec.startedAt } : null;
    },
  };
}
