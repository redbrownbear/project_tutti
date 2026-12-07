const config = window.APP_CONFIG ?? {};

function start() {
  if (!config.firebase?.apiKey) {
    console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
  }
}

start();
