// 웹 푸시(FCM). 이 브라우저의 기기 토큰을 서버에 등록해 두면, 서버 예약 작업이 알림함의 알림을 푸시로 보낸다.
// 알림 권한은 사용자가 알림 설정에서 켤 때만 묻는다. 이미 허용했으면 로그인할 때 토큰을 조용히 새로 등록한다.
import { api } from "./api.js";
import { getFirebaseAuth } from "./shared/api/auth.js";

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.4.0";
const SW_URL = "/push-sw.js";
const STORE_KEY = "lessonlink.pushToken";

const vapidKey = () => window.APP_CONFIG?.firebase?.vapidKey ?? "";

/** 이 브라우저가 웹 푸시를 받을 수 있는지(아이폰 사파리는 홈 화면에 추가한 경우만) */
export function pushSupported() {
  return !!vapidKey() && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function pushPermission() {
  return pushSupported() ? Notification.permission : "unsupported";
}

async function messagingToken() {
  const auth = await getFirebaseAuth();
  if (!auth) throw new Error("firebase not configured");
  const reg = await navigator.serviceWorker.register(SW_URL);
  await navigator.serviceWorker.ready;
  const m = await import(`${FIREBASE_SDK}/firebase-messaging.js`);
  return m.getToken(m.getMessaging(auth.app), { vapidKey: vapidKey(), serviceWorkerRegistration: reg });
}

/**
 * 푸시를 켠다. ask가 true면(사용자가 버튼을 눌렀을 때만) 권한을 묻는다.
 * 돌려주는 값: 'granted' | 'denied' | 'default' | 'unsupported'
 */
export async function enablePush({ ask = false } = {}) {
  if (!pushSupported()) return "unsupported";
  let p = Notification.permission;
  if (p === "default" && ask) p = await Notification.requestPermission();
  if (p !== "granted") return p;
  const token = await messagingToken();
  if (!token) return "default";
  await api.registerPushToken(token);
  localStorage.setItem(STORE_KEY, token);
  return "granted";
}

/** 로그아웃 전에 부른다: 서버에서 이 기기 토큰을 지워 다음 사람에게 앞사람 알림이 가지 않게 한다. */
export async function disablePush() {
  const token = localStorage.getItem(STORE_KEY);
  if (!token) return;
  localStorage.removeItem(STORE_KEY);
  await api.removePushToken(token).catch(() => {});
}
