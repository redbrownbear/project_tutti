// 거래 열림 여부(관리자 정책 trade_open). 꺼져 있으면 신청 · 구매 버튼을 '오픈 준비 중'으로 바꾼다. 실제로 막는 것은 서버다.
import { api } from "./api.js";
import { html } from "./shared/ui.js";
import { t } from "./shared/i18n.js";

/** 못 물어보면 열린 것으로 본다(막는 것은 서버) */
export const tradeOpen = () => api.tradeStatus().then((r) => r.open !== false, () => true);

/** 신청 · 구매 버튼 자리에 놓는 눌리지 않는 버튼 */
export const closedButton = (cls) => html`<button type="button" class="${cls}" style="opacity:.5;cursor:not-allowed" disabled>${t("trade.soon")}</button>`;
