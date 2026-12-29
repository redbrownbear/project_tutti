// 회원(어드민 v8) — 학생 · 선생님 두 탭. 이름 · 이메일 · 회원 id로 찾고, 줄을 누르면 고객정보 · 이력 · 이용 정지. 관리자 계정 관리는 운영 설정에 있다.
import { api } from "../api.js";
import { EXPERT_STATUS, GENRE, label, ORDER_STATUS, PROVIDER, ROLE, USER_STATUS } from "../labels.js";
import { session } from "../session.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { EXPERT_CHIP, instruments, openExpert } from "./experts.js";
import { link, mask, mini, onFilter, onTabs, orderNo, phoneText, select, tabsHtml } from "./kit.js";
import { openPanel } from "./panel.js";
import { pagedTable } from "./table.js";

// 관리자는 회사 Google 계정만(서버 ADMIN_EMAIL_DOMAINS와 같게). 버튼을 보일지만 정하고, 판단은 서버가 한다
export const ADMIN_DOMAIN = /@marketmile\.net$/i;
const LOG_ACTION = {
  "user.suspend": "정지",
  "user.activate": "해제",
  "admin.grant": "관리자 지정",
  "admin.revoke": "관리자 해제",
  "admin.invite_accept": "관리자 지정(미리 등록한 이메일로 첫 로그인)",
  "admin.bootstrap_grant": "관리자 지정(첫 관리자)",
};
const TARGET = { expert: "선생님", review: "리뷰", intro_video: "소개 영상", note: "악보", order: "주문", comment: "코멘트", user: "회원", submission: "제출물" };
const isId = (q) => /^[0-9a-f-]{36}$/i.test(q);

export async function usersPage(el, { query }) {
  // 관리자 계정은 이 목록에서 뺀다(운영자 화면에서 본다). 이름 · id로 찾을 때는 그대로 나온다
  const q = query.q ?? "";
  // 선생님 탭에서 id로 왔는데 선생님 프로필이 없으면 회원 상세로 연다
  if (query.tab === "experts") return expertsTab(el, query);
  const status = USER_STATUS[query.status] ? query.status : "";
  const provider = PROVIDER[query.provider] ? query.provider : "";
  el.innerHTML = String(html`${tabsHtml([["users", "학생"], ["experts", "선생님"]], "users")}
    <form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="이름 · 이메일 · 회원 id" aria-label="찾기">
      ${select("status", "상태", [["", "상태 전체"], ...Object.entries(USER_STATUS).map(([k, [n]]) => [k, n])], status)}${select("provider", "가입 방법", [["", "가입 방법 전체"], ...Object.entries(PROVIDER)], provider)}<button class="btn">찾기</button><span class="sp"></span><span class="cnt">가입은 카카오 · 네이버 · Google 간편로그인만</span></form><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/users", { tab: k === "experts" ? k : "" })));
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/users", v)));
  const listEl = el.querySelector("#list");
  const draw = () => pagedTable(listEl, (cursor) => api.users({ status: status || undefined, provider: provider || undefined, q: q || undefined, noAdmin: q ? undefined : "1", cursor }), "users", {
    empty: "찾는 회원이 없어요",
    head: html`<colgroup><col style="width:108px"><col><col style="width:110px"><col style="width:110px"><col style="width:96px"><col style="width:120px"><col style="width:120px"><col style="width:100px"></colgroup>
      <thead><tr><th>회원 번호</th><th>이름(가림)</th><th>가입 방법</th><th>가입일</th><th class="num">신청 건수</th><th class="num">결제액</th><th>보호자 동의</th><th>상태</th></tr></thead>`,
    row: (u) => {
      const [sn, sc] = label(USER_STATUS, u.status);
      return html`<tr data-id="${u.id}"><td class="mono">${orderNo(u.id)}</td><td><b>${mask(u)}</b>${u.roles.filter((r) => r !== "user").map((r) => html` <span class="chip k">${ROLE[r] ?? r}</span>`)}</td>
        <td>${PROVIDER[u.provider] ?? u.provider}</td><td>${dateText(u.createdAt)}</td><td class="num">${u.buyerOrders}건</td><td class="num">${won(u.paidKrw)}</td><td>${u.guardianConsentAt ? "완료" : html`<span class="cnt">해당 없음</span>`}</td><td><span class="chip ${sc}">${sn}</span></td></tr>`;
    },
    onRow: (u) => openUser(u.id, draw),
  });
  await draw();
  // 회원 id로 찾았으면 바로 상세를 연다(주문 상세 → 회원 링크)
  if (isId(q)) openUser(q, draw);
}

async function expertsTab(el, query) {
  const status = EXPERT_STATUS[query.status] ? query.status : "";
  const genre = GENRE[query.genre] ? query.genre : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`${tabsHtml([["users", "학생"], ["experts", "선생님"]], "experts")}
    <form class="bar" id="f"><input type="hidden" name="tab" value="experts"><input class="in q" name="q" value="${q}" placeholder="이름 · 악기" aria-label="찾기">
      ${select("status", "상태", [["", "상태 전체"], ["pending", "심사 대기"], ["approved", "활동"], ["suspended", "자격 해제"]], status)}${select("genre", "장르", [["", "장르 전체"], ...Object.entries(GENRE)], genre)}<button class="btn">찾기</button></form><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/users", { tab: k === "experts" ? k : "" })));
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/users", v)));
  const listEl = el.querySelector("#list");
  let all = [];
  let rows = [];
  const draw = () =>
    view(listEl, () => Promise.all((status ? [status] : ["approved", "pending", "suspended"]).map((s) => api.experts(s))).then((r) => r.flatMap((x) => x.experts)), (list) => {
      all = list;
      const t = q.toLowerCase();
      rows = list.filter((x) => (!genre || x.categories.some((c) => c.genre === genre)) && (!q || x.id === q || (x.displayName ?? "").toLowerCase().includes(t) || x.categories.some((c) => c.name.includes(q))));
      if (!rows.length) return state.empty("찾는 선생님이 없어요");
      return html`<div class="bar"><span class="cnt">${rows.length}명</span></div><div class="tw"><table class="t"><colgroup><col style="width:22%"><col><col style="width:110px"><col style="width:120px"><col style="width:100px"><col style="width:90px"><col style="width:130px"></colgroup>
        <thead><tr><th>선생님</th><th>장르 · 악기</th><th>상태</th><th>리뷰 별점</th><th>평균 회신</th><th>무응답</th><th class="num">누적 정산</th></tr></thead>
        <tbody>${rows.map((x) => {
          const m = x.metrics;
          return html`<tr data-id="${x.id}"><td><b>${x.displayName || "(이름 없음)"}</b>${x.documents?.verified ? html` <span class="chip g">경력 확인됨</span>` : ""}</td><td class="wr">${instruments(x)}</td><td><span class="chip ${EXPERT_CHIP[x.status] ?? ""}">${x.status === "approved" ? "활동" : EXPERT_STATUS[x.status]}</span></td>
            <td>${m?.reviews ? `★ ${m.stars} (${m.reviews})` : "—"}</td><td>${m?.replyDays == null ? "—" : `${m.replyDays}일`}</td><td>${x.noResponseCount ? html`<span class="chip r">${x.noResponseCount}회</span>` : "0회"}</td><td class="num">${won(m?.netKrw)}</td></tr>`;
        })}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = (e) => {
    const x = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (x) openExpert(x, draw);
  };
  if (isId(q)) {
    const x = all.find((r) => r.id === q);
    if (x) openExpert(x, draw);
    else openUser(q, draw);
  }
}

const orNone = (v) => (v == null || v === "" ? html`<span class="cnt">안 적음</span>` : v);

export async function openUser(id, redraw) {
  const p = openPanel();
  await view(p, () => api.user(id), ({ user: u }) => {
    const [sn, sc] = label(USER_STATUS, u.status);
    const canToggle = u.status !== "deleted" && !u.roles.includes("admin");
    // 선생님으로 활동 중이면 '선생님 자격 해제' — 선생님 심사 화면의 자격 해제와 같은 API
    const canRevoke = u.status !== "deleted" && (u.expertStatus === "approved" || u.expertStatus === "suspended");
    // 관리자 지정 · 해제. 회사 Google 계정만 지정할 수 있다(서버가 다시 확인). 자기 자신은 해제하지 않는다
    const isAdminUser = u.roles.includes("admin");
    const canGrantAdmin = u.status === "active" && !isAdminUser && ADMIN_DOMAIN.test(u.email ?? "");
    const canRevokeAdmin = isAdminUser && u.id !== session.me?.id;
    const c = u.customer; // 웹 v17 고객정보. 옛 회원 · 칸이 없는 서버면 비어 있다
    return html`<div class="ph"><div><small>${u.roles.map((r) => ROLE[r] ?? r).join(" · ")}</small><h2>${u.displayName ?? "(이름 없음)"}<span class="chip ${sc}">${sn}</span></h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
      <div class="pb">
        <div class="sec"><h4>회원 정보</h4><dl class="kv"><dt>회원 번호</dt><dd class="mono">${orderNo(u.id)} <small>${u.id}</small></dd><dt>가입일</dt><dd>${dateText(u.createdAt, true)}</dd>
          <dt>가입 방법</dt><dd>${PROVIDER[u.provider] ?? u.provider}</dd><dt>로그인 이메일</dt><dd>${u.email ?? "없음"}</dd>
          <dt>만 14세 미만</dt><dd>${u.guardianConsentAt ? `보호자 동의 ${dateText(u.guardianConsentAt, true)}` : "해당 없음"}</dd>
          ${u.expertStatus ? html`<dt>선생님</dt><dd>${EXPERT_STATUS[u.expertStatus] ?? u.expertStatus} <a href="#/users?tab=experts&q=${u.id}">선생님 정보 열기</a></dd>` : ""}${u.deletedAt ? html`<dt>탈퇴</dt><dd>${dateText(u.deletedAt, true)}</dd>` : ""}</dl></div>
        <div class="sec"><h4>고객정보 <small>가입 질문 1번 · 선생님에게 안 보임</small></h4><dl class="kv">
          <dt>가입한 사람</dt><dd>${orNone({ self: "본인", guardian: "보호자(법정대리인)" }[c?.joinedBy])}</dd>
          <dt>생년월일</dt><dd>${c?.birthDate ? html`${c.birthDate}${c.age != null ? html` <small>만 ${c.age}세</small>` : ""}` : u.birthYear ? html`${u.birthYear}년생 <small>생년월일은 안 적음</small>` : orNone("")}</dd>
          ${c?.guardianName ? html`<dt>보호자 성명</dt><dd>${c.guardianName}</dd>` : ""}<dt>휴대폰 번호</dt><dd>${orNone(phoneText(c?.phone))}</dd><dt>이메일</dt><dd>${orNone(c?.email)}</dd></dl></div>
        <div class="sec"><h4>이름 표기</h4><dl class="kv"><dt>영어 이름</dt><dd>${orNone(u.englishName)}</dd><dt>닉네임</dt><dd>${orNone(u.nickname)}</dd></dl></div>
        <div class="sec"><h4>동의 기록</h4><dl class="kv"><dt>만 14세 확인</dt><dd>${u.ageConfirmedAt ? dateText(u.ageConfirmedAt, true) : "기록 없음"}</dd><dt>혜택 알림(선택)</dt><dd>${u.marketing?.agreed ? `동의 · ${dateText(u.marketing.agreedAt, true)}` : "동의 안 함"}</dd></dl></div>
        <div class="sec"><h4>신청 · 결제 이력 <small>결제 ${won(u.paidKrw)}</small></h4>${mini(["주문번호", "상품", "구분", "상태", ["금액", "num"]], u.recentOrders.map((o) => {
          const [on, oc] = label(ORDER_STATUS, o.status);
          return html`<tr><td class="mono"><a href="#/orders?q=${o.id}">${orderNo(o.id)}</a></td><td>${o.title || "(상품명 없음)"}</td><td>${o.as === "buyer" ? "신청" : "판매"}</td><td><span class="chip ${oc}">${on}</span></td><td class="num">${won(o.amountKrw)}</td></tr>`;
        }))}</div>
        <div class="sec"><h4>환불 이력 (${u.refunds?.length ?? 0}건)</h4>${mini(["시각", "주문번호", "상태", ["환불액", "num"]], (u.refunds ?? []).map((r) => html`<tr><td>${dateText(r.at, true)}</td><td class="mono"><a href="#/orders?q=${r.orderId}">${orderNo(r.orderId)}</a></td><td>${label(ORDER_STATUS, r.status)[0]}</td><td class="num">${won(r.amountKrw)}</td></tr>`))}</div>
        <div class="sec"><h4>문의 (${u.inquiries?.length ?? 0}건)</h4>${mini(["제목", "받은 날", "상태"], (u.inquiries ?? []).map((i) => html`<tr><td>${i.title}</td><td>${dateText(i.createdAt)}</td><td>${i.status === "open" ? "답변 대기" : "답변 완료"}</td></tr>`))}</div>
        <div class="sec"><h4>보낸 신고 (${u.reports?.length ?? 0}건)</h4>${mini(["대상", "사유", "처리"], (u.reports ?? []).map((r) => html`<tr><td>${TARGET[r.targetType] ?? r.targetType}</td><td>${r.reason}</td><td>${{ open: "접수", reviewing: "확인 중", resolved: "조치함", dismissed: "기각" }[r.status] ?? r.status}</td></tr>`))}</div>
        ${u.statusLog.length ? html`<div class="sec"><h4>정지 · 권한 기록</h4><dl class="kv">${u.statusLog.map((l) => html`<dt>${dateText(l.at, true)}</dt><dd>${LOG_ACTION[l.action] ?? l.action}${l.reason ? ` · ${l.reason}` : ""}</dd>`)}</dl></div>` : ""}
      </div>
      <div class="pf">${canGrantAdmin ? html`<button type="button" class="btn" data-act="grant-admin">관리자로 지정</button>` : raw("")}${canRevokeAdmin ? html`<button type="button" class="btn d" data-act="revoke-admin">관리자 해제</button>` : raw("")}${canRevoke ? html`<button type="button" class="btn d" data-act="revoke-expert">선생님 자격 해제</button>` : raw("")}${canToggle
        ? u.status === "suspended"
          ? html`<button type="button" class="btn p" data-act="activate">정지 해제</button>`
          : html`<button type="button" class="btn d" data-act="suspend">이용 정지</button>`
        : raw("")}</div>`;
  });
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
        redraw?.();
      });
      return;
    }
    if (b.dataset.act === "revoke-expert") {
      const r = await confirmDialog({
        title: "선생님 자격 해제",
        body: "선생님 자격을 내려 학생(일반 회원)으로 돌려요. 판매 중인 상품 · 코멘트 노트는 일시 중지되고, 학생으로는 계속 이용할 수 있어요. 본인이 다시 심사를 신청할 수 있어요. 진행 중인 주문이 있으면 해제할 수 없어요. 사유는 본인에게 보여요.",
        fields: [{ key: "reason", label: "사유", type: "textarea", required: true }],
        ok: "선생님 자격 해제",
        danger: true,
      });
      if (!r) return;
      await busy(b, async () => {
        await api.revokeExpert(id, r.reason.trim());
        toast("선생님 자격을 해제했어요");
        openUser(id, redraw);
        redraw?.();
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
      redraw?.();
    });
  });
}
