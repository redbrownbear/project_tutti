// Firebase 웹 설정과 API 주소. 값은 Firebase 콘솔에서 웹 앱을 등록한 뒤 채운다.
// Firebase 웹 설정은 공개 값이라 저장소에 둬도 되지만, 서버 비밀 값(서비스 계정 · 결제 시크릿 키)은 절대 넣지 않는다.
window.APP_CONFIG = {
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "project-masters-dev",
    appId: "",
    messagingSenderId: "",
  },
  apiBaseUrl: "https://lessonnote-api-280254626815.asia-northeast3.run.app",
};
