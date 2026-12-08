// Firebase 웹 설정과 API 주소. 값은 Firebase 콘솔에서 웹 앱을 등록한 뒤 채운다.
// Firebase 웹 설정은 공개 값이라 저장소에 둬도 되지만, 서버 비밀 값(서비스 계정 · 결제 시크릿 키)은 절대 넣지 않는다.
window.APP_CONFIG = {
  firebase: {
    apiKey: "AIzaSyCz7grBN0ASSA0a3FSkU6rvXU2qhyMe9y4",
    authDomain: "project-masters-dev.firebaseapp.com",
    projectId: "project-masters-dev",
    appId: "1:280254626815:web:00638bc8919bc96d4f05ca",
    messagingSenderId: "280254626815",
  },
  // 사용자 웹(같은 도메인)과 로그인 상태를 나눈다 — 웹에서 다른 계정으로 로그인해도 관리자는 로그아웃되지 않게
  firebaseAppName: "admin",
  apiBaseUrl: "https://lessonnote-api-280254626815.asia-northeast3.run.app",
  // 관리자 로그인 Google 계정 선택 창을 이 도메인으로 좁힌다(실제 확인은 서버)
  adminGoogleDomain: "marketmile.net",
};
