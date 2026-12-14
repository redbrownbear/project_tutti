// 레슨 방 전체화면 · 가로 보기(room.js에서 씀).
import { t as tr } from "../shared/i18n.js";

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
export async function exitFull(rv, { fromPop = false } = {}) {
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
  rv.querySelectorAll(".rv-land").forEach((x) => (x.textContent = tr("room.076")));
  const pc = rv.querySelector('[data-c="full"]');
  if (pc) pc.textContent = tr("room.075");
  if (!fromPop && fsMarker) {
    fsMarker = false;
    fsSkip = true;
    history.back();
  }
}

/** 방을 떠날 때: 쌓아 둔 표시는 건드리지 않고(이미 다른 화면으로 가는 중) 상태만 푼다 */
export function forgetFull() {
  fsMarker = false;
  fsSkip = false;
  document.body.style.overflow = "";
}

/**
 * 폰 '전체화면 · 가로': 문서 전체를 전체화면으로 열고 가로로 고정한다(안드로이드).
 * 가로 고정이 안 되면(아이폰 · 자동 회전 꺼짐) 화면을 90도 돌려서 가로로 보여 준다(.rot).
 */
export async function toggleLandscape(rv) {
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
  rv.querySelectorAll(".rv-land").forEach((x) => (x.textContent = tr("room.104")));
  markFull(rv);
}

/** PC '전체화면'. 전체화면 API가 없으면 화면을 꽉 채우는 모양으로 */
export async function toggleFull(rv) {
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
  if (pc) pc.textContent = tr("room.104");
  markFull(rv);
}
