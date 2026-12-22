// 유튜브 링크 → 영상 id, 그리고 페이지 안 재생기(IFrame API). 서버 lib/youtube.ts와 같은 규칙.
import { t } from "./shared/i18n.js";

/** watch?v= · youtu.be/ · shorts/ · embed/ · live/ 주소에서 11자 id. 아니면 null */
export function youtubeIdOf(raw) {
  let u;
  try {
    u = new URL(String(raw ?? "").trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else id = /^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname)?.[2] ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

let apiReady = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiReady ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      apiReady = null;
      reject(new Error(t("youtube.load_failed")));
    };
    document.head.append(s);
  });
  return apiReady;
}

/**
 * box 안에 유튜브 재생기를 만들고, <video>처럼 쓸 수 있는 객체(currentTime · play)를 돌려준다.
 * 시간 코멘트 · 시간 눌러 이동이 파일 영상과 똑같이 동작한다.
 */
export async function mountYoutube(box, id) {
  box.innerHTML = `<div class="yt" style="position:relative;aspect-ratio:16/9;background:#000"><div></div></div>`;
  const YT = await loadApi();
  const target = box.querySelector(".yt > div");
  const player = await new Promise((resolve) => {
    const p = new YT.Player(target, {
      host: "https://www.youtube-nocookie.com",
      videoId: id,
      width: "100%",
      height: "100%",
      playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
      events: { onReady: () => resolve(p), onError: () => resolve(p) },
    });
  });
  const frame = box.querySelector("iframe");
  if (frame) frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
  return {
    get currentTime() {
      return player.getCurrentTime?.() ?? 0;
    },
    set currentTime(sec) {
      player.seekTo?.(sec, true);
    },
    play() {
      player.playVideo?.();
      return Promise.resolve();
    },
  };
}

/** 미리보기용 간단한 임베드(재생기 조작이 필요 없을 때) */
export function youtubeEmbed(id, title = t("youtube.video")) {
  return `<div style="position:relative;aspect-ratio:16/9;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${title.replace(/"/g, "&quot;")}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>`;
}

/**
 * 유튜브 영상 길이(초)를 재생기로 잰다(시안 v16 — 링크를 넣으면 길이를 재서 금액을 계산).
 * 화면 밖에 재생기를 잠깐 만들고 지운다. 못 재면(차단 · 비공개 · 시간 초과) null.
 */
export async function youtubeDuration(id) {
  const holder = document.createElement("div");
  holder.style.cssText = "position:absolute;left:-9999px;top:0;width:200px;height:120px;overflow:hidden";
  holder.innerHTML = "<div></div>";
  document.body.append(holder);
  let player = null;
  try {
    const YT = await loadApi();
    const ok = await new Promise((resolve) => {
      player = new YT.Player(holder.firstElementChild, {
        host: "https://www.youtube-nocookie.com",
        videoId: id,
        width: "200",
        height: "120",
        events: { onReady: () => resolve(true), onError: () => resolve(false) },
      });
      setTimeout(() => resolve(false), 8000);
    });
    if (!ok) return null;
    for (let i = 0; i < 20; i++) {
      const sec = Math.round(player.getDuration?.() ?? 0);
      if (sec > 0) return sec;
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      player?.destroy?.();
    } catch {
      /* 이미 지워졌으면 그대로 둔다 */
    }
    holder.remove();
  }
}
