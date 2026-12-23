// DEV 전용: 테스트 선생님 계정(아직 선생님이 아니면 신청 · 승인부터)으로 악보마켓에 테스트 악보 한 편을 올리고, DEV 관리자 테스트 계정으로 검수 승인까지 한다.
// 실행: Actions > dev-seed-note(수동). 비밀번호는 실행할 때 입력값으로 받고 저장소에 두지 않는다.
//   API_BASE=<DEV API> FIREBASE_API_KEY=<DEV 웹 키> SEED_PASSWORD=<비밀번호> node scripts/dev-seed-note.mjs
// 로컬 확인용: LOCAL_FAKE=1 이면 토큰을 'ok:<아이디>'로 만든다(backend/api/tests/local-web/server.mts).
// 악보는 저작권이 끝난 곡(페촐트 미뉴에트 G장조)을 직접 그린 것이다(scripts/dev-seed-note/minuet.ly → page-*.jpg).
import { readFile } from "node:fs/promises";

const API = process.env.API_BASE?.replace(/\/$/, "");
const KEY = process.env.FIREBASE_API_KEY;
const PW = process.env.SEED_PASSWORD;
// 관리자 테스트 계정의 비밀번호가 다르면 따로 받는다
const ADMIN_PW = process.env.ADMIN_PASSWORD || PW;
const FAKE = process.env.LOCAL_FAKE === "1";
const TEACHER = process.env.TEACHER_ID || "teacher011";
const ADMIN = process.env.ADMIN_ID;
if (!API || (!FAKE && (!KEY || !PW))) throw new Error("API_BASE · FIREBASE_API_KEY · SEED_PASSWORD가 필요해요.");
if (!FAKE && !/project-masters-dev|280254626815/.test(API)) throw new Error("DEV API에서만 돌려요.");

const NOTE = {
  kind: "annotated",
  title: "미뉴에트 G장조 (테스트 악보)",
  composer: "C. Petzold",
  description: "악보마켓 확인용 테스트 악보예요. 손가락 번호와 프레이즈 메모가 들어 있어요.",
  tagline: "처음 치는 바로크 — 손가락 번호 · 프레이즈 메모",
  includes: ["손가락 번호", "프레이즈 메모"],
  previewBars: 8,
};
const PAGES = ["page-1.jpg", "page-2.jpg"];

async function idToken(id, password = PW) {
  if (FAKE) return `ok:${id}`;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://project-masters-dev.web.app/" },
    body: JSON.stringify({ email: `${id}@lesson-link.co`, password, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`${id} 로그인 실패: ${j.error?.message}`);
  return j.idToken;
}

async function call(token, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
async function must(token, method, path, body) {
  const r = await call(token, method, path, body);
  if (r.status >= 300) throw new Error(`${method} ${path} 실패 ${r.status} ${JSON.stringify(r.body?.error ?? r.body)}`);
  return r.body;
}

const t = await idToken(TEACHER);
const NAME = process.env.TEACHER_NAME || "테스트선생님011";
let profile = (await call(t, "GET", "/experts/profile")).body?.profile;
// 아직 선생님이 아니면 프로필을 만들어 심사 신청하고, DEV 관리자 테스트 계정으로 승인한다
if (profile?.status !== "approved") {
  if (!profile || ["draft", "rejected"].includes(profile.status)) {
    await must(t, "PATCH", "/me", { displayName: NAME });
    const all = (await must(t, "GET", "/categories")).categories ?? [];
    const piano = all.find((c) => c.slug === "music-piano" && c.isOpen !== false) ?? all.find((c) => c.parentId && c.isOpen !== false && !all.some((x) => x.parentId === c.id));
    if (!piano) throw new Error("열려 있는 분야가 없어요.");
    await must(t, profile ? "PATCH" : "POST", "/experts/profile", { displayName: NAME, headline: `${piano.name} 테스트 선생님`, categoryIds: [piano.id], lessonGoals: ["hobby", "major"], lessonModes: ["comment"] });
    await must(t, "POST", "/experts/profile/submit");
    console.log(`${TEACHER}: 선생님 신청(${piano.name})`);
  }
  if (!ADMIN) {
    console.log(`${TEACHER}: 선생님 승인을 기다려요. DEV 관리자 화면에서 승인한 뒤 다시 돌려 주세요.`);
    process.exit(0);
  }
  const at = await idToken(ADMIN, ADMIN_PW);
  const me = await must(t, "GET", "/auth/me");
  const pending = (await must(at, "GET", "/admin/experts?status=pending")).experts ?? [];
  const mine = pending.find((e) => e.id === me?.id || e.userId === me?.id || e.displayName === NAME);
  if (mine) await must(at, "POST", `/admin/experts/${mine.id}/approve`, {});
  profile = (await must(t, "GET", "/experts/profile")).profile;
  if (profile?.status !== "approved") throw new Error(`${TEACHER}: 승인하지 못했어요(${profile?.status}).`);
  console.log(`${TEACHER}: 선생님 승인`);
}
const cat = profile.categories?.[0];
if (!cat) throw new Error(`${TEACHER}: 가르치는 분야가 없어요.`);

// 같은 제목의 악보가 이미 있으면 그것을 이어서 쓴다(두 번 돌려도 한 편만)
let note = ((await must(t, "GET", "/notes/mine")).notes ?? []).find((n) => n.title === NOTE.title);
if (note && !["draft", "rejected"].includes(note.status)) {
  console.log(`이미 있어요: ${note.id} (${note.status})`);
} else {
  if (!note) {
    const price = (await must(t, "GET", "/policies/notes")).priceRange?.min ?? 5000;
    note = (await must(t, "POST", "/notes", { categoryId: cat.id, kind: NOTE.kind, title: NOTE.title, composer: NOTE.composer, description: NOTE.description, priceKrw: price, previewBars: NOTE.previewBars, copyrightConfirmed: true })).note;
    console.log(`악보 만들기: ${note.id} (${cat.name} · ${price}원)`);
  }
  for (const [i, name] of PAGES.entries()) {
    const bytes = await readFile(new URL(`./dev-seed-note/${name}`, import.meta.url));
    const pre = await must(t, "POST", "/uploads/presign", { purpose: "note_page", fileName: name, mimeType: "image/jpeg", sizeBytes: bytes.length });
    const put = await fetch(pre.upload.url, { method: pre.upload.method || "PUT", headers: pre.upload.headers ?? {}, body: bytes });
    if (!put.ok) throw new Error(`${name} 올리기 실패 ${put.status}`);
    const { media } = await must(t, "POST", "/uploads/complete", { mediaId: pre.mediaId });
    await must(t, "PUT", `/notes/${note.id}/pages/${i + 1}`, { fileId: media.id });
    console.log(`쪽 ${i + 1} 올림`);
  }
  await must(t, "PUT", `/notes/${note.id}/market`, { tagline: NOTE.tagline, includes: NOTE.includes });
  note = (await must(t, "POST", `/notes/${note.id}/submit`)).note;
  console.log(`판매 신청: ${note.status}`);
}

// 관리자 테스트 계정(DEV 전용, DEV_ADMIN_ACCOUNTS)으로 검수 승인
if (ADMIN && note.status === "pending") {
  const at = await idToken(ADMIN, ADMIN_PW);
  note = (await must(at, "POST", `/admin/notes/${note.id}/approve`, {})).note;
  console.log(`검수 승인: ${note.status}`);
}
console.log(note.status === "pending" ? `판매 신청까지 했어요. DEV 관리자 화면에서 악보 검수를 승인하면 보여요: /market/${note.id}` : `끝: /market/${note.id} (${note.status})`);
