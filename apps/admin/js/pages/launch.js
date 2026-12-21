// 오픈 점검 — 결제사 키만 넣으면 열 수 있는지. 서버(/admin/launch-check)가 이 환경의 설정 · 정책값을 보고,
// 웹 사업자 정보(통신판매업 신고번호)는 같은 주소의 웹 config.js에서 읽는다. 값은 바꾸지 않는다.
import { api } from "../api.js";
import { html, view } from "../shared/ui.js";

const CHIP = { ok: ["준비됨", "g"], warn: ["확인", "a"], todo: ["할 일", "r"] };

/** 웹 config.js의 통신판매업 신고번호(숫자가 있어야 신고 완료로 본다) */
async function webBusinessCheck() {
  try {
    const text = await (await fetch("/js/config.js", { cache: "no-store" })).text();
    const no = /mailOrderNo:\s*"([^"]*)"/.exec(text)?.[1] ?? "";
    const done = /\d/.test(no);
    return { group: "운영", key: "web.mail_order", label: "통신판매업 신고번호", status: done ? "ok" : "todo", detail: no || "없음", fix: done ? null : "구청 신고 후 apps/web/js/config.js business.mailOrderNo" };
  } catch {
    return { group: "운영", key: "web.mail_order", label: "통신판매업 신고번호", status: "warn", detail: "웹 설정을 읽지 못했어요", fix: null };
  }
}

export async function launchPage(el) {
  await view(
    el,
    async () => {
      const [{ checks }, biz] = await Promise.all([api.launchCheck(), webBusinessCheck()]);
      return [...checks, biz];
    },
    (checks) => {
      const groups = [...new Set(checks.map((c) => c.group))];
      const n = (st) => checks.filter((c) => c.status === st).length;
      return html`<div class="kpis">
          <div class="kpi"><span>할 일</span><b>${n("todo")}</b><i>오픈 전에 꼭</i></div>
          <div class="kpi"><span>확인</span><b>${n("warn")}</b><i>오픈할 때 바꾸거나 콘솔에서 확인</i></div>
          <div class="kpi"><span>준비됨</span><b>${n("ok")}</b><i>${checks.length}개 중</i></div>
        </div>
        <div class="note" style="margin:10px 0 16px">이 화면은 지금 보고 있는 환경(DEV 또는 LIVE)의 값을 보여 줘요. 순서는 docs/architecture/launch.md에 있어요.</div>
        ${groups.map(
          (g) => html`<div class="sec"><h4>${g}</h4><div class="tw"><table class="t"><colgroup><col style="width:22%"><col style="width:10%"><col><col style="width:34%"></colgroup>
            <thead><tr><th>항목</th><th>상태</th><th>지금</th><th>할 일</th></tr></thead>
            <tbody>${checks.filter((c) => c.group === g).map((c) => html`<tr><td><b>${c.label}</b></td><td><span class="chip ${CHIP[c.status][1]}">${CHIP[c.status][0]}</span></td><td style="white-space:normal">${c.detail}</td><td class="cnt" style="white-space:normal;word-break:break-all">${c.fix ?? "-"}</td></tr>`)}</tbody></table></div></div>`,
        )}`;
    },
  );
}
