// 관리자 로그인 상태. 관리자인지는 GET /admin/me가 통과했는지로만 본다(서버가 정한 값).
import { api } from "./api.js";
import { onAuthChange, signOut } from "./shared/api/auth.js";

export const session = { ready: false, user: null, me: null, meError: null };

let readyResolve;
const readyPromise = new Promise((r) => (readyResolve = r));
const listeners = new Set();

export const whenReady = () => readyPromise;
export const onSession = (cb) => (listeners.add(cb), () => listeners.delete(cb));
export const isAdmin = () => !!session.me?.roles?.includes("admin");

export async function refreshMe() {
  session.meError = null;
  session.me = session.user
    ? await api.me().catch((e) => {
        session.meError = e?.code ?? "error";
        return null;
      })
    : null;
  for (const cb of listeners) cb(session);
}

export async function logout() {
  await signOut();
  session.user = null;
  await refreshMe();
  location.hash = "#/login";
}

onAuthChange(async (user) => {
  session.user = user ?? null;
  await refreshMe();
  if (!session.ready) {
    session.ready = true;
    readyResolve();
  }
});
