// 환경(DEV / LIVE)별 웹 · 관리자 설정. build-hosting.mjs가 고른 환경의 값을 config.js 끝에 덧붙인다.
// apps/web/js/config.js · apps/admin/js/config.js에는 DEV 값이 들어 있다(로컬 실행도 DEV).
// 여기 값은 모두 공개 값이다(Firebase 웹 설정 · API 주소). 비밀값은 절대 넣지 않는다.
export const hostingEnvs = {
  dev: {
    project: "project-masters-dev",
    // 검색엔진에 노출하지 않는다(robots.txt Disallow + noindex)
    index: false,
    // 들어오자마자 로그인(로그인 화면 · 약관만 예외). 허가 여부는 서버 DEV_ACCESS가 정한다
    requireLogin: true,
    // 이 주소로 들어오면 '준비 중' 화면만 보여 준다(2026-12-14 사용자: lesson-link.co는 닫고 개발용만 열기).
    // lesson-link.co를 LIVE로 옮기면 여기서 뺀다
    closedHosts: ["lesson-link.co", "www.lesson-link.co"],
    // 닫은 주소에서도 열어 두는 화면(PG사 심사가 보는 약관 · 개인정보 처리방침 · 환불 정책, 2026-12-14 사용자)
    closedOpenPaths: ["/terms", "/privacy", "/refund"],
    overrides: null, // config.js 값 그대로
  },
  live: {
    project: "project-masters-live",
    // 공개 전까지 닫아 둔다(2026-12-15 사용자: LIVE는 도메인만 연결하고 실제로는 닫아 두기).
    // 열 때: index를 true로, closedHosts · closedOpenPaths를 []로 바꾸고 live에 병합한다
    index: false,
    requireLogin: false,
    closedHosts: [
      "lesson-link.co",
      "www.lesson-link.co",
      "project-masters-live.web.app",
      "project-masters-live.firebaseapp.com",
    ],
    closedOpenPaths: ["/terms", "/privacy", "/refund"],
    // LIVE 프로젝트(2026-12-15 생성)의 Firebase 웹 앱 설정과 Cloud Run 주소. 비어 있으면 LIVE 빌드를 멈춘다
    // 비어 있어도 빌드를 멈추지 않는 값
    optionalKeys: ["webVapidKey"],
    overrides: {
      apiBaseUrl: "https://lessonnote-api-855772049370.asia-northeast3.run.app",
      firebase: {
        apiKey: "AIzaSyCnGIQHhATVDbrN_rtX5Y0sz9UczMeZajA",
        authDomain: "project-masters-live.firebaseapp.com",
        projectId: "project-masters-live",
        appId: "1:855772049370:web:0897b7c2eb744c2e669ae3",
        messagingSenderId: "855772049370",
      },
      // 웹 푸시 키(웹만 씀). Firebase 콘솔 → 프로젝트 설정 → 클라우드 메시징 → 웹 푸시 인증서.
      // 비어 있으면 빌드는 되고 웹 푸시만 꺼진다(optionalKeys)
      webVapidKey: "",
    },
  },
};

/** 환경 이름 고르기: APP_ENV가 있으면 그것, 없으면 firebase deploy가 넘기는 GCLOUD_PROJECT로. 둘이 어긋나면 멈춘다 */
export function pickHostingEnv(env = process.env) {
  const byProject = Object.entries(hostingEnvs).find(([, v]) => v.project === env.GCLOUD_PROJECT)?.[0];
  const name = env.APP_ENV || byProject || "dev";
  if (!hostingEnvs[name]) throw new Error(`APP_ENV=${name}: dev 또는 live만 쓸 수 있어요.`);
  if (env.GCLOUD_PROJECT && byProject && byProject !== name) {
    throw new Error(`APP_ENV=${name}인데 배포 대상 프로젝트는 ${env.GCLOUD_PROJECT}예요. 둘을 맞춰 주세요.`);
  }
  if (env.GCLOUD_PROJECT && !byProject) {
    throw new Error(`알 수 없는 배포 대상 프로젝트: ${env.GCLOUD_PROJECT}`);
  }
  return name;
}

/** 비어 있는 값의 경로 목록(LIVE 설정을 다 채웠는지 확인용) */
export function emptyPaths(obj, prefix = "") {
  return Object.entries(obj ?? {}).flatMap(([k, v]) =>
    v && typeof v === "object" ? emptyPaths(v, `${prefix}${k}.`) : v === "" || v == null ? [`${prefix}${k}`] : [],
  );
}
