// DEV 전용: 테스트 계정 teacher001~010을 선생님 신청 상태로 만든다(승인은 관리자가 DEV 관리자 화면에서).
// 실행: Actions > dev-seed-teachers(수동). 비밀번호는 실행할 때 입력값으로 받고 저장소에 두지 않는다.
//   API_BASE=<DEV API> FIREBASE_API_KEY=<DEV 웹 키> SEED_PASSWORD=<비밀번호> node scripts/dev-seed-teachers.mjs
// 로컬 확인용: LOCAL_FAKE=1 이면 토큰을 'ok:<아이디>'로 만든다(backend/api/tests/local-web/server.mts).
const API = process.env.API_BASE?.replace(/\/$/, "");
const KEY = process.env.FIREBASE_API_KEY;
const PW = process.env.SEED_PASSWORD;
const FAKE = process.env.LOCAL_FAKE === "1";
if (!API || (!FAKE && (!KEY || !PW))) throw new Error("API_BASE · FIREBASE_API_KEY · SEED_PASSWORD가 필요해요.");
if (!FAKE && !/project-masters-dev|280254626815/.test(API)) throw new Error("DEV API에서만 돌려요.");

async function idToken(id) {
  if (FAKE) return `ok:${id}`;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://project-masters-dev.web.app/" },
    body: JSON.stringify({ email: `${id}@lesson-link.co`, password: PW, returnSecureToken: true }),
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

// 하위 분야(피아노 · 성악 등)만 고르고, 열려 있는 분야를 앞에
const all = (await (await fetch(`${API}/categories`)).json()).categories ?? [];
const leaf = all.filter((c) => c.parentId && !all.some((x) => x.parentId === c.id));
const cats = [...leaf.filter((c) => c.isOpen !== false), ...leaf.filter((c) => c.isOpen === false)];
if (!cats.length) throw new Error("카테고리가 없어요.");
for (let i = 1; i <= 10; i++) {
  const id = `teacher${String(i).padStart(3, "0")}`;
  const t = await idToken(id);
  const me = await call(t, "GET", "/auth/me");
  if (me.status !== 200) {
    console.log(`${id}: 접속 실패 ${me.status} ${me.body?.error?.code ?? ""}`);
    continue;
  }
  await call(t, "PATCH", "/me", { displayName: `테스트선생님${String(i).padStart(3, "0")}` });
  const cur = await call(t, "GET", "/experts/profile");
  const status = cur.body?.profile?.status;
  if (status && status !== "draft" && status !== "rejected") {
    console.log(`${id}: 이미 ${status}`);
    continue;
  }
  const cat = cats[(i - 1) % cats.length];
  const body = {
    displayName: `테스트선생님${String(i).padStart(3, "0")}`,
    headline: `${cat.name} 테스트 선생님`,
    categoryIds: [cat.id],
    lessonGoals: ["hobby", "major"],
    lessonModes: ["comment", "online"],
  };
  const saved = await call(t, status ? "PATCH" : "POST", "/experts/profile", body);
  if (saved.status >= 300) {
    console.log(`${id}: 프로필 저장 실패 ${saved.status} ${JSON.stringify(saved.body?.error)}`);
    continue;
  }
  const sub = await call(t, "POST", "/experts/profile/submit");
  console.log(`${id}: ${sub.status < 300 ? "신청 완료(" + cat.name + ")" : "신청 실패 " + sub.status + " " + JSON.stringify(sub.body?.error)}`);
}

// 관리자 테스트 계정(DEV 전용, DEV_ADMIN_ACCOUNTS)으로 테스트 선생님 신청을 승인한다
const ADMIN = process.env.ADMIN_ID;
if (ADMIN) {
  const at = await idToken(ADMIN);
  const list = await call(at, "GET", "/admin/experts?status=pending");
  if (list.status !== 200) throw new Error(`관리자 접속 실패 ${list.status} ${JSON.stringify(list.body?.error)}`);
  const mine = (list.body.experts ?? []).filter((e) => JSON.stringify(e).includes("테스트선생님"));
  for (const e of mine) {
    const r = await call(at, "POST", `/admin/experts/${e.id}/approve`, {});
    console.log(`승인 ${e.displayName ?? e.id}: ${r.status < 300 ? "완료" : r.status + " " + JSON.stringify(r.body?.error)}`);
  }
  if (!mine.length) console.log("승인할 테스트 선생님 신청이 없어요.");
}
