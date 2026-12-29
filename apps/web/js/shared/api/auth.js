// Firebase 로그인 연결. 원본은 apps/shared/js — 앱 폴더의 js/shared는 복사본이다.
// js/config.js의 firebase 설정이 비어 있으면 SDK를 부르지 않고 '로그인 안 됨'으로 둔다.

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.4.0";

let authPromise = null;
let currentAuth = null; // 준비가 끝난 Auth(동기로 꺼내 쓰기 위해)

/** 설정이 있으면 Firebase Auth를 한 번만 준비한다. 없으면 null. */
export function getFirebaseAuth(config = globalThis.window?.APP_CONFIG?.firebase) {
  if (!config?.apiKey) return Promise.resolve(null);
  authPromise ??= (async () => {
    // 두 파일을 동시에 받는다
    const [{ initializeApp }, { getAuth }] = await Promise.all([
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
    ]);
    // 관리자 웹은 사용자 웹과 같은 도메인(/admin)이라, 같은 Firebase 앱 이름을 쓰면 로그인 상태를 함께 쓴다
    // (한쪽에서 로그인 · 로그아웃하면 다른 쪽도 바뀜). APP_CONFIG.firebaseAppName으로 저장 칸을 나눈다
    const name = globalThis.window?.APP_CONFIG?.firebaseAppName;
    currentAuth = getAuth(name ? initializeApp(config, name) : initializeApp(config));
    return currentAuth;
  })();
  return authPromise;
}

/** API 클라이언트에 넘길 토큰 함수. 로그인 안 했으면 null. */
export async function getIdToken(forceRefresh = false) {
  const auth = await getFirebaseAuth();
  // 저장된 로그인을 되살리기 전에는 currentUser가 비어 있다. 화면이 먼저 열려 바로 API를 불러도 토큰이 붙게 기다린다
  await auth?.authStateReady?.();
  const user = auth?.currentUser;
  return user ? user.getIdToken(forceRefresh) : null;
}

/** 서버가 카카오 · 네이버 토큰을 확인하고 내준 Firebase 커스텀 토큰으로 로그인한다. */
export async function signInWithCustomToken(customToken) {
  const auth = await getFirebaseAuth();
  if (!auth) throw new Error("Firebase 웹 설정이 비어 있어 로그인할 수 없어요 (js/config.js).");
  const mod = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  return mod.signInWithCustomToken(auth, customToken);
}

export async function signOut() {
  const auth = await getFirebaseAuth();
  if (!auth) return;
  const mod = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  await mod.signOut(auth);
}

/** 로그인 상태가 정해지면(처음 한 번 포함) cb(user|null)를 부른다. 설정이 없으면 바로 null. */
export async function onAuthChange(cb) {
  const auth = await getFirebaseAuth();
  if (!auth) {
    cb(null);
    return () => {};
  }
  const mod = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  return mod.onAuthStateChanged(auth, cb);
}

/** 이메일 · 비밀번호 로그인(관리자 웹). 계정은 Firebase 콘솔에서 만들고, 관리자 역할은 서버 DB가 정한다. */
export async function signInWithEmail(email, password) {
  const auth = await getFirebaseAuth();
  if (!auth) throw new Error("Firebase 웹 설정이 비어 있어 로그인할 수 없어요 (js/config.js).");
  const mod = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  return mod.signInWithEmailAndPassword(auth, email, password);
}

/** Google 로그인 전에 SDK를 미리 받아 둔다(로그인 화면을 그릴 때 부른다). */
let authModule = null;
export async function prepareGoogleSignIn() {
  const auth = await getFirebaseAuth();
  if (!auth) return null;
  authModule ??= await import(`${FIREBASE_SDK}/firebase-auth.js`);
  return auth;
}

/**
 * Google 로그인(관리자 웹). 이미 로그인된 계정이 있으면 먼저 로그아웃하고, 매번 계정 선택 창을 띄운다
 * (브라우저에 다른 Google 계정이 로그인돼 있어도 그 계정으로 바로 들어가지 않게).
 * 회사 계정인지는 서버가 토큰으로 다시 확인한다.
 * Safari는 클릭과 팝업 사이에 기다림이 끼면 팝업을 막으므로, SDK를 미리 받아 뒀으면 기다리지 않고 바로 연다.
 */
export function signInWithGoogle() {
  const auth = authModule ? currentAuth : null;
  if (auth && !auth.currentUser) return authModule.signInWithPopup(auth, googleProvider(authModule));
  return (async () => {
    const a = await prepareGoogleSignIn();
    if (!a) throw new Error("Firebase 웹 설정이 비어 있어 로그인할 수 없어요 (js/config.js).");
    if (a.currentUser) await authModule.signOut(a);
    return authModule.signInWithPopup(a, googleProvider(authModule));
  })();
}

function googleProvider(mod) {
  const provider = new mod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}
