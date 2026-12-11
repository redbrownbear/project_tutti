// 회원 — 이름 · 이메일 · id로 찾고, 줄을 누르면 상세(최근 주문 · 정지 기록)와 이용 정지 · 해제.
import { api } from "../api.js";
import { EXPERT_STATUS, label, ORDER_STATUS, PROVIDER, ROLE, USER_STATUS } from "../labels.js";
import { session } from "../session.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { panelEl } from "./panel.js";
import { pagedTable } from "./table.js";

// 관리자는 회사 Google 계정만(서버 ADMIN_EMAIL_DOMAINS와 같게). 버튼을 보일지만 정하고, 판단은 서버가 한다
const ADMIN_DOMAIN = /@marketmile\.net$/i;
const LOG_ACTION = {
  "user.suspend": "정지",
  "user.activate": "해제",
  "admin.grant": "관리자 지정",
  "admin.revoke": "관리자 해제",
  "admin.invite_accept": "관리자 지정(미리 등록한 이메일로 첫 로그인)",
  "admin.bootstrap_grant": "관리자 지정(첫 관리자)",
};

const ROLE_TABS = [["", "전체"], ["user", "수강생"], ["expert", "선생님"], ["admin", "관리자"]];

export async function usersPage(el, { query }) {
  const role = ROLE[query.role] ? query.role : "";
  const status = USER_STATUS[query.status] ? query.status : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`<div class="tabs">${ROLE_TABS.map(([k, n]) => html`<button type="button" class="${k === role ? "on" : ""}" data-role="${k}">${n}</button>`)}</div>
    <form class="bar" id="f"><input class="in" name="q" value="${q}" placeholder="이름 · 이메일 · 회원 id" style="flex:1;min-width:200px">
      <select class="sel" name="status"><option value="">모든 상태</option>${Object.entries(USER_STATUS).map(([k, [n]]) => html`<option value="${k}" ${k === status ? raw("selected") : ""}>${n}</option>`)}</select>
      <button class="btn">찾기</button></form>${role === "admin" ? html`<div id="admins"></div>` : ""}<div id="list"></div>`);
  const go = (next) => {
    const p = new URLSearchParams(Object.entries({ role, status, q, ...next }).filter(([, v]) => v));
    location.hash = `#/users${p.size ? `?${p}` : ""}`;
  };
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-role]");
    if (b) go({ role: b.dataset.role });
  });
  el.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    go({ q: String(f.get("q")).trim(), status: String(f.get("status")) });
  });

  const listEl = el.querySelector("#list");
  const filter = { role: role || undefined, status: status || undefined, q: q || undefined };
  const draw = () => pagedTable(listEl, (cursor) => api.users({ ...filter, cursor }), "users", {
    empty: "찾는 회원이 없어요",
    head: html`<colgroup><col><col style="width:14%"><col style="width:12%"><col style="width:10%"><col style="width:10%"><col style="width:12%"></colgroup>
      <thead><tr><th>이름 · 이메일</th><th>역할</th><th>로그인</th><th>주문</th><th>상태</th><th>가입일</th></tr></thead>`,
    row: (u) => {
      const [sn, sc] = label(USER_STATUS, u.status);
      return html`<tr data-id="${u.id}"><td><b>${u.displayName ?? "(이름 없음)"}</b><br><span class="cnt">${u.email ?? `이메일 없음(${PROVIDER[u.provider] ?? u.provider})`}</span></td>
        <td>${u.roles.map((r) => ROLE[r] ?? r).join(" · ")}</td><td>${PROVIDER[u.provider] ?? u.provider}</td><td>${u.expertOrders ? `구매 ${u.buyerOrders} · 판매 ${u.expertOrders}` : `${u.buyerOrders}건`}</td>
        <td><span class="chip ${sc}">${sn}</span></td><td>${dateText(u.createdAt)}</td></tr>`;
    },
    onRow: (u) => openUser(u.id, draw),
  });
  if (role === "admin") drawInvites(el.querySelector("#admins"), draw);
  await draw();
  // 회원 id로 찾았으면 바로 상세를 연다(주문 상세 → 회원 링크)
  if (/^[0-9a-f-]{36}$/i.test(q)) openUser(q, draw);
}

async function openUser(id, redraw) {
  const p = panelEl();
  p.classList.add("on");
  await view(p, () => api.user(id), ({ user: u }) => {
    const [sn, sc] = label(USER_STATUS, u.status);
    const canToggle = u.status !== "deleted" && !u.roles.includes("admin");
    // 선생님으로 활동 중(승인 · 선생님 정지 상태)이면 '선생님 자격 해제' — 선생님 심사 화면의 자격 해제와 같은 API
    const canRevoke = u.status !== "deleted" && (u.expertStatus === "approved" || u.expertStatus === "suspended");
    // 관리자 지정 · 해제. 회사 Google 계정만 지정할 수 있다(서버가 다시 확인). 자기 자신은 해제하지 않는다
    const isAdminUser = u.roles.includes("admin");
    const canGrantAdmin = u.status === "active" && !isAdminUser && ADMIN_DOMAIN.test(u.email ?? "");
    const canRevokeAdmin = isAdminUser && u.id !== session.me?.id;
    return html`<div class="ph"><div><small>회원 · <span class="chip ${sc}">${sn}</span></small><h2>${u.displayName ?? "(이름 없음)"}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
      <div class="pb">
        <div class="sec"><h4>정보</h4><dl class="kv"><dt>이메일</dt><dd>${u.email ?? "-"}</dd><dt>회원 id</dt><dd>${u.id}</dd>
          <dt>로그인</dt><dd>${PROVIDER[u.provider] ?? u.provider}</dd><dt>역할</dt><dd>${u.roles.map((r) => ROLE[r] ?? r).join(" · ")}</dd>
          ${u.expertStatus ? html`<dt>선생님 심사</dt><dd>${EXPERT_STATUS[u.expertStatus] ?? u.expertStatus}</dd>` : ""}<dt>가입</dt><dd>${dateText(u.createdAt, true)}</dd></dl></div>
        <div class="sec"><h4>최근 주문</h4>${u.recentOrders.length
          ? html`<div class="tw"><table class="t"><tbody>${u.recentOrders.map((o) => {
              const [on, oc] = label(ORDER_STATUS, o.status);
              return html`<tr><td><a href="#/orders?q=${o.id}">${o.title || "(상품명 없음)"}</a><br><span class="cnt">${o.as === "buyer" ? "구매" : "판매"} · ${dateText(o.createdAt)}</span></td><td>${won(o.amountKrw)}</td><td><span class="chip ${oc}">${on}</span></td></tr>`;
            })}</tbody></table></div>`
          : state.empty("주문이 없어요")}</div>
        ${u.statusLog.length ? html`<div class="sec"><h4>정지 · 권한 기록</h4><dl class="kv">${u.statusLog.map((l) => html`<dt>${dateText(l.at, true)}</dt><dd>${LOG_ACTION[l.action] ?? l.action}${l.reason ? ` · ${l.reason}` : ""}</dd>`)}</dl></div>` : ""}
      </div>
      <div class="pf"><span class="sp"></span>${canGrantAdmin ? html`<button type="button" class="btn" data-act="grant-admin">관리자로 지정</button>` : raw("")}${canRevokeAdmin ? html`<button type="button" class="btn d" data-act="revoke-admin">관리자 해제</button>` : raw("")}${canRevoke ? html`<button type="button" class="btn d" data-act="revoke-expert">선생님 자격 해제</button>` : raw("")}${canToggle
        ? u.status === "suspended"
          ? html`<button type="button" class="btn p" data-act="activate">정지 해제</button>`
          : html`<button type="button" class="btn d" data-act="suspend">이용 정지</button>`
        : raw("")}</div>`;
  });
  p.querySelector(".x")?.addEventListener("click", () => p.classList.remove("on"));
  p.querySelector(".pf")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "grant-admin" || b.dataset.act === "revoke-admin") {
      const grant = b.dataset.act === "grant-admin";
      const r = await confirmDialog(
        grant
          ? { title: "관리자로 지정", body: "이 회원이 관리자 웹의 모든 메뉴(회원 · 주문 · 정산 · 정책 등)를 쓸 수 있게 돼요. 회사 Google 계정으로 로그인해야 들어올 수 있어요.", ok: "관리자로 지정" }
          : { title: "관리자 해제", body: "다음 요청부터 관리자 웹을 쓸 수 없어요. 회원 계정은 그대로예요.", fields: [{ key: "reason", label: "메모(선택)", type: "textarea" }], ok: "관리자 해제", danger: true },
      );
      if (!r) return;
      await busy(b, async () => {
        if (grant) await api.grantAdmin(id);
        else await api.revokeAdmin(id, r.reason?.trim() || undefined);
        toast(grant ? "관리자로 지정했어요" : "관리자에서 해제했어요");
        openUser(id, redraw);
        redraw();
      });
      return;
    }
    if (b.dataset.act === "revoke-expert") {
      const r = await confirmDialog({
        title: "선생님 자격 해제",
        body: "선생님 자격을 내려 학생(일반 회원)으로 돌려요. 판매 중인 상품 · 코멘트 노트는 일시 중지되고, 수강생으로는 계속 이용할 수 있어요. 본인이 다시 심사를 신청할 수 있어요. 진행 중인 주문이 있으면 정지할 수 없어요. 사유는 본인에게 보여요.",
        fields: [{ key: "reason", label: "사유", type: "textarea", required: true }],
        ok: "선생님 자격 해제",
        danger: true,
      });
      if (!r) return;
      await busy(b, async () => {
        await api.revokeExpert(id, r.reason.trim());
        toast("선생님 활동을 정지했어요");
        openUser(id, redraw);
        redraw();
      });
      return;
    }
    const suspend = b.dataset.act === "suspend";
    const v = await confirmDialog(
      suspend
        ? { title: "이용 정지", body: "정지하면 바로 로그인 · 주문 · 코멘트 작성이 모두 막혀요.", fields: [{ key: "reason", label: "사유(기록에 남아요)", type: "textarea", required: true }], ok: "정지", danger: true }
        : { title: "정지 해제", body: "다시 서비스를 쓸 수 있게 돼요.", fields: [{ key: "reason", label: "메모(선택)", type: "textarea" }], ok: "해제" },
    );
    if (!v) return;
    await busy(b, async () => {
      if (suspend) await api.suspendUser(id, v.reason.trim());
      else await api.activateUser(id, v.reason?.trim() || undefined);
      toast(suspend ? "이용을 정지했어요" : "정지를 풀었어요");
      openUser(id, redraw);
      redraw();
    });
  });
}

// 관리자 탭 위: '관리자 추가'(이메일) 버튼과, 아직 로그인하지 않은 등록 이메일 목록
async function drawInvites(box, redrawList) {
  const render = async () => {
    await view(box, () => api.admins(), ({ invites }) => html`<div class="bar" style="align-items:center">
        <span class="cnt" style="flex:1">회사 Google 계정(@marketmile.net)만 관리자가 될 수 있어요. 아직 가입 전이면 이메일을 등록해 두면, 그 계정으로 관리자 웹에 처음 로그인할 때 관리자가 돼요.</span>
        <button type="button" class="btn p" data-add>관리자 추가</button></div>
      ${invites.length
        ? html`<div class="tw" style="margin-bottom:12px"><table class="t"><thead><tr><th>로그인 기다리는 이메일</th><th style="width:16%">등록일</th><th style="width:12%"></th></tr></thead><tbody>${invites.map(
            (i) => html`<tr><td>${i.email}</td><td>${dateText(i.createdAt)}</td><td><button type="button" class="btn d" data-cancel="${i.email}">취소</button></td></tr>`,
          )}</tbody></table></div>`
        : ""}`);
  };
  box.addEventListener("click", async (e) => {
    const add = e.target.closest("[data-add]");
    const cancel = e.target.closest("[data-cancel]");
    if (add) {
      const r = await confirmDialog({
        title: "관리자 추가",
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
      if (!(await confirmDialog({ title: "등록 취소", body: `${email} 등록을 지울까요?`, ok: "취소하기", cancel: "닫기", danger: true }))) return;
      await busy(cancel, async () => {
        await api.cancelAdminInvite(email);
        toast("등록을 지웠어요");
        await render();
      });
    }
  });
  await render();
}
