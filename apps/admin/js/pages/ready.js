// 서버 API가 아직 없는 메뉴. 가짜 목록 대신 '준비 중'과 필요한 API를 보여 준다.
import { view } from "../shared/ui.js";

export const readyPage = (m) => (el) => view(el, m.load, () => null);
