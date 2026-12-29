// tests/local-web/server.mts 와 같이 쓰는 Playwright 도우미.
// Firebase SDK · 토스 결제창을 가짜로 바꾸고, localStorage.fakeUid 로 로그인한 사용자를 정한다.
//   import { open } from './tests/local-web/browser.mjs';
//   const { page, close } = await open({ uid: 'w-buyer', width: 390 });
//   await page.goto('http://127.0.0.1:5173/');
import { createRequire } from 'node:module';

// 전역 설치된 playwright(NODE_PATH)도 찾도록 require 로 부른다
const { chromium } = createRequire(import.meta.url)('playwright');

const FAKE_APP = `export const initializeApp = (config, name) => ({ name: name ?? '[DEFAULT]', options: config });`;

// 로그인 사용자 = localStorage.fakeUid. 토큰 = "ok:<uid>"(로컬 서버의 가짜 검증과 맞춤)
const FAKE_AUTH = `
const listeners = new Set();
function user() {
  const uid = localStorage.getItem('fakeUid');
  return uid ? { uid, email: uid + '@local.test', displayName: uid, providerData: [{ providerId: 'google.com' }], getIdToken: async () => 'ok:' + uid } : null;
}
// 실제 SDK처럼 저장된 로그인을 되살리는 데 시간이 걸리게 할 수 있다(localStorage.fakeAuthDelay, ms)
let up = false;
const ready = new Promise((r) => setTimeout(() => { up = true; r(); }, Number(localStorage.getItem('fakeAuthDelay') ?? 0)));
const auth = { get currentUser() { return up ? user() : null; }, authStateReady: () => ready };
const emit = () => { for (const cb of listeners) cb(user()); };
export const getAuth = () => auth;
export function onAuthStateChanged(_a, cb) { listeners.add(cb); ready.then(() => cb(user())); return () => listeners.delete(cb); }
export async function signInWithCustomToken(_a, token) { localStorage.setItem('fakeUid', String(token).replace(/^custom:/, '')); emit(); return { user: user() }; }
export async function signInWithEmailAndPassword(_a, email) { localStorage.setItem('fakeUid', email.split('@')[0]); emit(); return { user: user() }; }
export async function signInWithPopup() { localStorage.setItem('fakeUid', localStorage.getItem('fakeGoogleUid') ?? 'w-google'); emit(); return { user: user() }; }
export async function signOut() { localStorage.removeItem('fakeUid'); emit(); }
export class GoogleAuthProvider { setCustomParameters() {} }
`;

const FAKE_MESSAGING = `export const getMessaging = () => ({}); export const getToken = async () => null; export const onMessage = () => () => {}; export const isSupported = async () => false;`;

// 토스 결제창: 곧바로 성공 주소로 돌아간다(paymentKey = local_<주문번호>)
const FAKE_TOSS = `window.TossPayments = Object.assign((ck) => ({
  payment: () => ({
    requestPayment: async (o) => {
      const u = new URL(o.successUrl);
      u.searchParams.set('paymentKey', 'local_' + o.orderId);
      u.searchParams.set('orderId', o.orderId);
      u.searchParams.set('amount', String(o.amount.value));
      location.href = u.toString();
    },
  }),
}), { ANONYMOUS: 'ANONYMOUS' });`;

export async function routeFakes(context) {
  const js = (body) => ({ status: 200, contentType: 'text/javascript', body });
  await context.route(/gstatic\.com\/firebasejs\/.*\/firebase-app\.js/, (r) => r.fulfill(js(FAKE_APP)));
  await context.route(/gstatic\.com\/firebasejs\/.*\/firebase-auth\.js/, (r) => r.fulfill(js(FAKE_AUTH)));
  await context.route(/gstatic\.com\/firebasejs\/.*\/firebase-messaging\.js/, (r) => r.fulfill(js(FAKE_MESSAGING)));
  await context.route(/js\.tosspayments\.com/, (r) => r.fulfill(js(FAKE_TOSS)));
  // 글꼴 · 그 밖의 바깥 주소는 막혀 있을 수 있어 빈 응답으로(화면이 멈추지 않게)
  await context.route(/fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net\/gh/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
}

/** 브라우저를 열고 uid 로 로그인한 상태의 page 를 준다. uid 가 없으면 로그아웃 상태 */
export async function open({ uid, width = 1280, height = 900 } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await routeFakes(context);
  if (uid) await context.addInitScript((u) => localStorage.getItem('fakeUid') ?? localStorage.setItem('fakeUid', u), uid);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return { browser, context, page, errors, close: () => browser.close() };
}
