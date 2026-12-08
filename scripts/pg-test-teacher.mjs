// PG 심사용 테스트 선생님을 실제 API로 만든다(코멘트 · 1:1 레슨 상품까지). 여러 번 돌려도 이미 있는 건 건너뛴다.
// 사용: node scripts/pg-test-teacher.mjs <이메일> <비밀번호>
//  - 계정은 Firebase 이메일/비밀번호 사용자이고, 서버 TEST_LOGIN_EMAILS에 들어 있어야 한다.
//  - 처음 돌리면 선생님 신청 · 검토 요청까지 하고 멈춘다 → 관리자(/admin)에서 승인한 뒤 한 번 더 돌리면 상품을 만든다.
import { readFileSync } from "node:fs";

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error("사용: node scripts/pg-test-teacher.mjs <이메일> <비밀번호>");
  process.exit(1);
}
const config = readFileSync(new URL("../apps/web/js/config.js", import.meta.url), "utf8");
const apiKey = config.match(/apiKey:\s*"([^"]+)"/)[1];
const base = process.env.API_BASE ?? config.match(/apiBaseUrl:\s*"([^"]+)"/)[1];

const login = process.env.ID_TOKEN ? { idToken: process.env.ID_TOKEN } : await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, password, returnSecureToken: true }),
}).then((r) => r.json());
if (!login.idToken) throw new Error(`로그인 실패: ${JSON.stringify(login.error ?? login)}`);

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${login.idToken}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}
function must(r, what) {
  if (r.status >= 300) throw new Error(`${what} 실패 (${r.status}): ${JSON.stringify(r.json)}`);
  return r.json;
}

must(await call("GET", "/auth/me"), "내 정보");

const { categories } = must(await call("GET", "/categories"), "분야 목록");
const open = new Set(categories.filter((c) => !c.parentId && c.isOpen).map((c) => c.id));
const leaves = categories.filter((c) => c.parentId && open.has(c.parentId) && c.isOpen !== false);
const cat = leaves.find((c) => c.name === "피아노") ?? leaves[0];
if (!cat) throw new Error("열린 분야가 없어요. 관리자에서 분야를 먼저 열어 주세요.");

let r = await call("GET", "/experts/profile");
if (r.status === 404) {
  r = await call("POST", "/experts/profile", {
    displayName: "테스트 선생님",
    headline: "PG 결제 심사용 테스트 선생님이에요",
    bio: "결제 심사를 위해 만든 테스트 계정이에요. 실제 레슨 · 코멘트는 진행되지 않아요.",
    categoryIds: [cat.id],
  });
  must(r, "선생님 신청");
  console.log("선생님 프로필 만듦");
}
let profile = must(await call("GET", "/experts/profile"), "프로필").profile;
if (profile.status === "draft" || profile.status === "rejected") {
  profile = must(await call("POST", "/experts/profile/submit"), "검토 요청").profile;
  console.log("검토 요청함");
}
if (profile.status !== "approved") {
  console.log(`지금 상태: ${profile.status} → 관리자(/admin 선생님 심사)에서 '테스트 선생님'을 승인한 뒤 다시 실행하세요.`);
  process.exit(0);
}

const { services } = must(await call("GET", "/experts/profile/services"), "상품 목록");
const has = (kind) => services.some((s) => s.kind === kind && s.status !== "deleted");
if (!has("crit")) {
  must(
    await call("POST", "/expert-services", {
      categoryId: cat.id,
      kind: "crit",
      title: "연주 영상 코멘트 (테스트)",
      description: "결제 심사용 테스트 상품이에요.",
      mediaType: "video",
      priceKrw: 10000,
    }),
    "코멘트 상품",
  );
  console.log("코멘트 상품 만듦 (10,000원)");
}
if (!has("lesson")) {
  must(
    await call("POST", "/expert-services", {
      categoryId: cat.id,
      kind: "lesson",
      title: "1:1 온라인 레슨 30분 (테스트)",
      description: "결제 심사용 테스트 상품이에요.",
      mediaType: "other",
      priceKrw: 10000,
      lessonOptions: { durationMin: 30, weekdays: [0, 1, 2, 3, 4, 5, 6], online: { priceKrw: 10000 }, timeNote: "아무 때나" },
    }),
    "레슨 상품",
  );
  console.log("레슨 상품 만듦 (10,000원)");
}
const intake = must(await call("PUT", "/experts/profile/intake", { weeklyLimit: null, paused: false }), "접수 설정");
console.log("완료:", { expertId: profile.id ?? profile.userId, category: cat.name, accepting: intake.intake?.accepting });
