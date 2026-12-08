import { createRouter } from "./router.js";
import { routes } from "./routes.js";

const config = window.APP_CONFIG ?? {};
if (!config.firebase?.apiKey) {
  console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
}

const outlet = document.getElementById("app");
const router = createRouter(routes, outlet, (el) => {
  el.textContent = "찾을 수 없는 화면이에요.";
});
router.start();
