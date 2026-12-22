// 초대는 코드로만 한다(2026-12-22 사용자). 예전에 나간 초대 링크(?ref=코드)로 들어오면 선생님 가입의 초대코드 칸을 미리 채워 준다.
// 주소창에서는 ref만 지운다(다른 값 — 로그인 · 결제에서 돌아온 값 — 은 그대로).
const KEY = "lessonlink.ref";
const CODE = /^[A-Za-z0-9]{4,16}$/;

export function captureRef() {
  const url = new URL(location.href);
  const ref = url.searchParams.get("ref");
  if (ref === null) return;
  if (CODE.test(ref.trim())) {
    try {
      localStorage.setItem(KEY, ref.trim().toUpperCase());
    } catch {
      // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 넘어간다
    }
  }
  url.searchParams.delete("ref");
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function storedRef() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function clearRef() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 위와 같음
  }
}
