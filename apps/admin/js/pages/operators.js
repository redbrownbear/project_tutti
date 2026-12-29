// 운영 설정(어드민 v8) — 운영자 계정(회사 Google 계정) · 작업 기록.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { actionName, logDetail, targetName } from "../audit.js";
import { label, USER_STATUS } from "../labels.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { countTabs, downloadCsv, link, onFilter, onTabs, select, tabsHtml } from "./kit.js";
import { pagedTable } from "./table.js";
import { ADMIN_DOMAIN, openUser } from "./users.js";

export async function operatorsPage(el, { query }) {
  const tab = query.tab === "logs" ? "logs" : "accounts";
  el.innerHTML = String(html`${tabsHtml([["accounts", "운영자 계정"], ["logs", "작업 기록"]], tab)}<div id="admins"></div><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = k === "logs" ? "#/operators?tab=logs" : "#/operators"));
  countTabs(el, { accounts: () => api.users({ role: "admin", limit: 50 }) }, "users");
  const listEl = el.querySelector("#list");
  if (tab === "logs") return logsList(listEl, query);
  const draw = () => pagedTable(listEl, (cursor) => api.users({ role: "admin", cursor }), "users", {
    empty: "운영자가 없어요",
    head: html`<colgroup><col style="width:24%"><col><col style="width:130px"><col style="width:120px"><col style="width:100px"></colgroup><thead><tr><th>이름</th><th>이메일</th><th>권한 묶음</th><th>가입일</th><th>상태</th></tr></thead>`,
    row: (u) => html`<tr data-id="${u.id}"><td><b>${u.displayName ?? "(이름 없음)"}</b></td><td>${u.email ?? "-"}</td><td><span class="chip g">전체</span></td><td>${dateText(u.createdAt)}</td><td><span class="chip ${label(USER_STATUS, u.status)[1]}">${u.status === "active" ? "사용 중" : label(USER_STATUS, u.status)[0]}</span></td></tr>`,
    onRow: (u) => openUser(u.id, draw),
  });
  drawInvites(el.querySelector("#admins"), draw);
  await draw();
}

/** 작업 기록: 지울 수 없음. 작업 이름(영문)으로 거른다 */
async function logsList(el, { action = "", q = "" }) {
  const KINDS = [["", "작업 전체"], ["order", "주문 · 환불"], ["expert", "선생님 · 서류"], ["user", "회원 정지"], ["admin", "운영자"], ["note", "악보"], ["settlement", "정산"], ["payout", "지급"], ["setting", "정책"], ["fee_policy", "수수료"], ["report", "신고"], ["review", "리뷰"], ["inquiry", "문의"], ["category", "분야"]];
  const kind = KINDS.some(([v]) => v === action) ? action : "";
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="logs"><input class="in q" name="q" value="${q}" placeholder="작업 · 대상 · 사유 검색" aria-label="작업 · 대상 · 사유 검색">${select("action", "작업", KINDS, kind)}<span class="sp"></span><span class="cnt" id="n"></span><button type="button" class="btn" id="csv">내려받기 (CSV)</button></form><div id="logs"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/operators", v)));
  const box = el.querySelector("#logs");
  let logs = [];
  let next;
  const more = async () => {
    const r = await api.auditLogs({ ...(kind ? { action: kind } : {}), ...(next ? { before: next } : {}) });
    logs = logs.concat(r.logs);
    next = r.nextBefore;
  };
  const who = (l) => l.actor ?? (l.actorId ? `회원 ${l.actorId.slice(0, 8)}` : "시스템");
  const plain = (x) => String(x ?? "").replace(/<[^>]*>/g, "");
  const shown = () => logs.filter((l) => !q || [who(l), actionName(l.action), plain(targetName(l)), plain(logDetail(l))].some((x) => x.includes(q)));
  const body = () => {
    const rows = shown();
    el.querySelector("#n").textContent = `${rows.length}${next ? "+" : ""}줄 · 지울 수 없음`;
    return rows.length || next
      ? html`<div class="tw"><table class="t"><colgroup><col style="width:140px"><col style="width:140px"><col style="width:190px"><col style="width:170px"><col></colgroup><thead><tr><th>시각</th><th>운영자</th><th>작업</th><th>대상</th><th>사유 · 내용</th></tr></thead><tbody>${rows.map(
          (l) => html`<tr><td>${dateText(l.createdAt, true)}</td><td>${who(l)}</td><td title="${l.action}">${actionName(l.action)}</td><td>${targetName(l)}</td><td class="wr">${logDetail(l)}</td></tr>`,
        )}</tbody></table></div>${next ? html`<div class="bar" style="justify-content:center;margin-top:12px"><button type="button" class="btn" data-more>더 보기</button></div>` : ""}`
      : state.empty("기록이 없어요");
  };
  el.querySelector("#csv").addEventListener("click", () => downloadCsv("lessonlink-audit", ["시각", "운영자", "작업", "대상", "사유 · 내용"], shown().map((l) => [dateText(l.createdAt, true), who(l), actionName(l.action), plain(targetName(l)), plain(logDetail(l))])));
  await view(box, more, body);
  box.onclick = (e) => {
    const m = e.target.closest("[data-more]");
    if (m) busy(m, async () => (await more(), (box.innerHTML = String(body()))));
  };
}

// '운영자 초대'(이메일) 버튼과, 아직 로그인하지 않은 등록 이메일 목록
async function drawInvites(box, redrawList) {
  const render = async () => {
    await view(box, () => api.admins(), ({ invites }) => html`<div class="bar">
        <span class="cnt" style="flex:1;white-space:normal">회사 Google 계정(@marketmile.net)만 운영자가 될 수 있어요</span>
        <button type="button" class="btn p" data-add>+ 운영자 초대</button></div>
      ${invites.length
        ? html`<div class="tw" style="margin-bottom:12px"><table class="t"><thead><tr><th>로그인 기다리는 이메일</th><th style="width:16%">등록일</th><th style="width:12%"></th></tr></thead><tbody>${invites.map(
            (i) => html`<tr><td>${i.email}</td><td>${dateText(i.createdAt)}</td><td><button type="button" class="btn s d" data-cancel="${i.email}">취소</button></td></tr>`,
          )}</tbody></table></div>`
        : ""}`);
  };
  box.addEventListener("click", async (e) => {
    const add = e.target.closest("[data-add]");
    const cancel = e.target.closest("[data-cancel]");
    if (add) {
      const r = await confirmDialog({
        title: "운영자 초대",
        body: "회사 Google 계정 이메일을 넣어 주세요. 이미 가입한 회원이면 바로 관리자가 되고, 아니면 처음 로그인할 때 관리자가 돼요.",
        fields: [{ key: "email", label: "이메일", type: "email", required: true, placeholder: "name@marketmile.net" }],
        ok: "추가",
        validate: (v) => (ADMIN_DOMAIN.test(v.email?.trim() ?? "") ? null : "@marketmile.net 이메일만 추가할 수 있어요."),
      });
      if (!r) return;
      await busy(add, async () => {
        const res = await api.addAdmin(r.email.trim());
        toast(res.result === "granted" ? "관리자로 지정했어요" : "등록했어요. 처음 로그인할 때 관리자가 돼요");
        await render();
        redrawList();
      });
    } else if (cancel) {
      const email = cancel.dataset.cancel;
      if (!(await confirmDialog({ title: "등록 취소", body: `${esc(email)} 등록을 지울까요?`, ok: "취소하기", cancel: "닫기", danger: true }))) return;
      await busy(cancel, async () => {
        await api.cancelAdminInvite(email);
        toast("등록을 지웠어요");
        await render();
      });
    }
  });
  await render();
}
