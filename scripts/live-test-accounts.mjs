// LIVE PG 심사용 테스트 계정: pg-review(학생) · pg-teacher(선생님)를 만들고, 선생님은 신청 → 승인 → 상품을 올린다.
// pg-teacher는 서버가 신청하자마자 승인한다(TEST_AUTO_APPROVE_EMAILS · deploy-live.yml). 아니면 관리자 승인 뒤 다시 돌린다.
// 실행: Actions > live-test-accounts(수동, main). 비밀번호는 실행할 때 입력값으로 받고 저장소에 두지 않는다.
// 다시 돌려도 된다: 있는 계정은 로그인만, 이미 신청했으면 건너뛰고, 승인된 선생님에게 상품이 없을 때만 올린다.
// ADD_PAY_CHECK=1이면 실제 결제 확인용 100원 코멘트 상품을 하나 더 올린다(2026-12-30 사용자). 서버 가격 규칙(1천 원부터 · 1천 원 단위)은
// 그대로 지키므로, 돌리기 전에 관리자 정책 두 개를 잠깐 100으로 낮추고 끝나면 되돌린다. 확인이 끝나면 선생님 화면에서 상품을 내린다.
// 로그인 주소: https://lesson-link.co/login/test (서버는 TEST_LOGIN_EMAILS에 있는 이메일만 받는다 · deploy-live.yml)
const API = process.env.API_BASE?.replace(/\/$/, "");
const KEY = process.env.FIREBASE_API_KEY;
const PW = process.env.SEED_PASSWORD;
const ORIGIN = process.env.WEB_ORIGIN ?? "https://lesson-link.co/";
if (!API || !KEY || !PW) throw new Error("API_BASE · FIREBASE_API_KEY · SEED_PASSWORD가 필요해요.");
if (PW.length < 8) throw new Error("비밀번호는 8자 이상으로 넣어 주세요.");

const STUDENT = { id: "pg-review", name: "심사용학생" };
const TEACHER = { id: "pg-teacher", name: "심사용선생님" };

async function identity(op, id) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${op}?key=${KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: ORIGIN },
    body: JSON.stringify({ email: `${id}@lesson-link.co`, password: PW, returnSecureToken: true }),
  });
  return r.json();
}

/** 있으면 로그인, 없으면 만든다 */
async function idToken(id) {
  const a = await identity("signInWithPassword", id);
  if (a.idToken) return a.idToken;
  const code = a.error?.message ?? "";
  if (code === "PASSWORD_LOGIN_DISABLED") throw new Error("LIVE Firebase 인증에서 이메일/비밀번호 로그인을 켜 주세요(Firebase 콘솔 → Authentication → Sign-in method).");
  if (!/EMAIL_NOT_FOUND|INVALID_LOGIN_CREDENTIALS/.test(code)) throw new Error(`${id} 로그인 실패: ${code}`);
  const b = await identity("signUp", id);
  if (b.idToken) {
    console.log(`${id}: 계정 만듦`);
    return b.idToken;
  }
  const why = b.error?.message ?? "";
  if (why === "EMAIL_EXISTS") throw new Error(`${id}: 이미 있는 계정인데 비밀번호가 달라요. 처음 만들 때 쓴 비밀번호로 다시 돌려 주세요.`);
  if (why === "OPERATION_NOT_ALLOWED") throw new Error("LIVE Firebase 인증에서 이메일/비밀번호 로그인을 켜 주세요(Firebase 콘솔 → Authentication → Sign-in method).");
  throw new Error(`${id} 계정 만들기 실패: ${why}`);
}

async function call(token, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text.slice(0, 200) };
  }
  return { status: r.status, body: parsed };
}
const must = (res, what) => {
  if (res.status >= 300) throw new Error(`${what} 실패 ${res.status} ${JSON.stringify(res.body?.error ?? res.body)}`);
  return res.body;
};

async function account(who) {
  const t = await idToken(who.id);
  must(await call(t, "GET", "/auth/me"), `${who.id} 접속`);
  await call(t, "PATCH", "/me", { displayName: who.name });
  // 가입 안내(나이 확인)가 다시 뜨지 않게 성인으로 확인해 둔다
  await call(t, "PUT", "/me/age", { birthYear: 1990 });
  return t;
}

const all = (await (await fetch(`${API}/categories`)).json()).categories ?? [];
const leaf = all.filter((c) => c.parentId && !all.some((x) => x.parentId === c.id) && c.isOpen !== false);
const cat = leaf.find((c) => c.slug === "music-piano") ?? leaf[0];
if (!cat) throw new Error("열려 있는 분야가 없어요.");

await account(STUDENT);
console.log(`${STUDENT.id}: 준비됨(학생)`);

const t = await account(TEACHER);
let profile = must(await call(t, "GET", "/experts/profile"), "선생님 프로필 확인").profile;
if (!profile || profile.status === "draft" || profile.status === "rejected") {
  const body = {
    displayName: TEACHER.name,
    headline: `${cat.name} 레슨 · 코멘트`,
    bio: "토스페이먼츠 심사용 테스트 선생님 계정입니다.",
    categoryIds: [cat.id],
    lessonGoals: ["hobby", "major"],
    teachAges: ["adult"],
    lessonModes: ["comment", "online"],
  };
  let saved = await call(t, profile ? "PATCH" : "POST", "/experts/profile", body);
  if (saved.status === 400) {
    // 항목 이름이 바뀌었으면 필수 항목만으로 다시
    delete body.teachAges;
    saved = await call(t, profile ? "PATCH" : "POST", "/experts/profile", body);
  }
  must(saved, "선생님 프로필 저장");
  profile = must(await call(t, "POST", "/experts/profile/submit"), "선생님 심사 신청").profile;
  console.log(`${TEACHER.id}: 선생님 심사 신청함(${cat.name}) → ${profile.status}`);
}
if (profile.status === "pending") {
  console.log(`${TEACHER.id}: 승인 대기 — LIVE 관리자 화면(선생님 심사)에서 '${TEACHER.name}'을 승인한 뒤 이 작업을 한 번 더 돌리면 상품을 올려요.`);
} else if (profile.status === "approved") {
  const own = must(await call(t, "GET", "/experts/profile/services"), "상품 목록").services ?? [];
  const live = own.filter((s) => s.status !== "deleted");
  if (live.length) {
    console.log(`${TEACHER.id}: 상품이 이미 ${live.length}개 있어요 — 건너뜀`);
  } else {
    const products = [
      { categoryId: cat.id, kind: "crit", title: "연주 영상 코멘트", description: "연주 영상을 올리면 선생님이 구간별로 코멘트를 남겨 드려요.", mediaType: "video", priceKrw: 30000 },
      { categoryId: cat.id, kind: "crit", title: "연주 녹음 코멘트", description: "연주 녹음을 올리면 선생님이 코멘트를 남겨 드려요.", mediaType: "audio", priceKrw: 20000 },
      {
        categoryId: cat.id,
        kind: "lesson",
        title: "1:1 온라인 레슨(60분)",
        description: "화상으로 진행하는 1:1 레슨이에요.",
        mediaType: "other",
        priceKrw: 50000,
        lessonOptions: { online: { priceKrw: 50000 }, durationMin: 60, weekdays: [1, 2, 3, 4, 5], timeNote: "평일 오후" },
      },
    ];
    for (const p of products) {
      const r = await call(t, "POST", "/expert-services", p);
      console.log(`상품 '${p.title}': ${r.status < 300 ? "올림" : "실패 " + r.status + " " + JSON.stringify(r.body?.error)}`);
    }
  }
  if (process.env.ADD_PAY_CHECK === "1") {
    const title = "결제 확인용 코멘트(100원)";
    if (live.some((s) => s.title === title)) {
      console.log(`상품 '${title}': 이미 있어요 — 건너뜀`);
    } else {
      const r = await call(t, "POST", "/expert-services", {
        categoryId: cat.id,
        kind: "crit",
        title,
        description: "운영 결제를 확인하는 상품이에요. 실제 코멘트는 제공하지 않아요.",
        mediaType: "audio",
        priceKrw: 100,
      });
      const code = r.body?.error?.code;
      if (code === "service.price_range" || code === "service.price_unit") {
        throw new Error("가격 정책에 막혔어요. LIVE 관리자 정책에서 상품 가격 범위의 최저를 100, 코멘트 가격 단위를 100으로 낮춘 뒤 다시 돌려 주세요.");
      }
      must(r, `상품 '${title}' 올리기`);
      console.log(`상품 '${title}': 올림. 이제 가격 정책을 1000 · 1000으로 되돌려 주세요.`);
    }
  }
} else {
  console.log(`${TEACHER.id}: 선생님 상태 ${profile.status}`);
}
