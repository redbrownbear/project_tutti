// 선생님 심사(어드민 v8) — 상태별 목록, 줄을 누르면 가입 7단계와 같은 칸 이름의 상세에서 서류를 확인하고 승인 · 반려 · 자격 해제한다.
// 같은 상세를 회원 > 선생님 탭도 쓴다(openExpert).
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { AGE, bankName, BIZ, DEGREE, EXPERT_STATUS, GENDER, GENRE, GOAL, KIND, label, ORDER_STATUS, SCHOOL_STATUS, TEACHING_ROLE } from "../labels.js";
import { busy, confirmDialog, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { dday, fillCounts, link, maxText, mini, onFilter, onTabs, orderNo, phoneText, reasonFields, reasonText, select, tabsHtml } from "./kit.js";
import { closePanel, openPanel } from "./panel.js";

const TABS = [["pending", "심사 대기"], ["approved", "승인"], ["rejected", "반려"], ["suspended", "자격 해제"], ["draft", "작성 중"], ["all", "전체"]];
export const EXPERT_CHIP = { pending: "a", approved: "g", rejected: "r", suspended: "k", draft: "" };
const DOC = { education: "학력", employment: "재직 · 경력", award: "입상 · 출연", other: "그 밖" };

/** 자격 해제 사유(어드민 시안 v8 「자격 정지」) — 회원 상세도 같이 쓴다 */
export const REVOKE_WHY = ["허위 경력 · 서류", "서비스 밖 거래 유도 반복", "분쟁 · 기한 초과 반복", "본인 요청", "기타"];
const REJECT_WHY = ["서류와 신청 내용이 다름", "서류를 알아볼 수 없음", "학력 · 재직 · 입상을 확인할 수 없음", "경력을 확인할 수 없음", "운영하지 않는 분야", "기타"];
const HIDE_WHY = ["기한 초과 반복", "분쟁 다수", "서비스 밖 거래 유도", "인증 서류 재확인 필요", "기타"];

/** 인증 서류 열기: 열람 사유를 고르면 작업 기록에 남기고 새 창으로 연다 */
export async function openDocument(b, id, title) {
  const v = await confirmDialog({ title: "서류 열어 보기", body: `${title ? `${esc(title)}<br>` : ""}인증 서류에는 개인 정보가 있어 열람 사유를 남겨요.`, fields: reasonFields(["가입 · 인증 심사", "프로필 수정 검수", "재확인 요청"], { label: "열람 사유", note: "" }), ok: "열기" });
  if (v) await busy(b, async () => window.open((await api.expertDocumentFile(id, v.why)).url, "_blank", "noopener"));
}

/** 운영 메모 창 — 학생 · 선생님 상세가 같이 쓴다. 저장하면 글(비웠으면 ""), 닫으면 null */
export async function editMemo(id, name, memo) {
  const v = await confirmDialog({ title: `${name} 메모`, body: "운영자끼리만 보는 메모예요. 비우고 저장하면 지워져요.", fields: [{ key: "memo", label: "메모", type: "textarea", value: memo ?? "" }], ok: "저장", validate: maxText(1000, (x) => x.memo) });
  if (!v) return null;
  await api.saveUserMemo(id, v.memo);
  toast("메모를 저장했어요");
  return v.memo;
}

/** 상태 이름표. 활동 중이어도 노출을 중지했으면 「노출 중지」 */
export const statusChip = (x) => (x.hiddenAt ? html`<span class="chip k" title="${x.hiddenReason ?? ""}">노출 중지</span>` : html`<span class="chip ${EXPERT_CHIP[x.status] ?? ""}">${EXPERT_STATUS[x.status] ?? x.status}</span>`);

export const instruments = (x) => {
  const g = [...new Set((x.categories ?? []).map((c) => GENRE[c.genre]).filter(Boolean))].join(" · ");
  return html`${g ? html`<small>${g}</small> ` : ""}${(x.categories ?? []).map((c) => c.name).join(" · ") || "-"}`;
};

export async function expertsPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.status) ? query.status : "pending";
  const pre = query.pre === "1" ? "1" : "";
  const genre = GENRE[query.genre] ? query.genre : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`${tabsHtml(TABS, tab)}
    <form class="bar" id="f"><input type="hidden" name="status" value="${tab}"><input class="in q" name="q" value="${q}" placeholder="이름 · 장르 · 악기 검색" aria-label="이름 · 장르 · 악기 검색">${select("pre", "구분", [["", "구분 전체"], ["1", "사전 등록만"]], pre)}${select("genre", "장르", [["", "장르 전체"], ...Object.entries(GENRE)], genre)}<span class="sp"></span><span class="cnt" id="n"></span></form>
    <p class="note"><b>확인할 증빙</b> 출신 학교 · 최종 학력 = 졸업 · 학위 증명서 / 출강 학교 · 교수 형태 = 재직 증명서 · 위촉장 / 입상 경력 = 입상 증빙. 가입 심사를 승인하면 선생님 화면이 열리고, <b>악보 코멘트 상품 · 정산 계좌</b>(필수 2가지)를 등록해야 주문을 받을 수 있어요. 가격은 가입에서 받지 않아요.</p>
    <div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/experts", { status: k, genre, pre, q })));
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/experts", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  // 탭마다 개수를 보이려고 상태별 목록을 한 번에 받는다
  const states = TABS.filter(([k]) => k !== "all").map(([k]) => k);
  const draw = () =>
    view(listEl, () => Promise.all(states.map((s) => api.experts(s, !!pre))), (all) => {
      const lists = Object.fromEntries(states.map((s, i) => [s, all[i].experts]));
      lists.all = states.flatMap((s) => lists[s]);
      fillCounts(el, Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.length])));
      const t = q.toLowerCase();
      rows = lists[tab].filter((x) => (!genre || x.categories.some((c) => c.genre === genre)) && (!q || (x.displayName ?? "").toLowerCase().includes(t) || x.categories.some((c) => c.name.includes(q) || (GENRE[c.genre] ?? "").includes(q))));
      el.querySelector("#n").textContent = `${rows.length}건`;
      if (!rows.length) return state.empty(tab === "all" ? "선생님이 없어요" : `${TABS.find(([k]) => k === tab)[1]} 선생님이 없어요`);
      return html`<div class="tw"><table class="t"><colgroup><col style="width:110px"><col style="width:22%"><col><col style="width:120px"><col style="width:120px"><col style="width:140px"><col style="width:170px"></colgroup>
        <thead><tr><th>구분</th><th>신청자</th><th>장르 · 악기</th><th>제출 서류</th><th>인증 확인</th><th>${tab === "draft" ? "바뀐 날" : "신청일"}</th><th>상태</th></tr></thead>
        <tbody>${rows.map((x) => html`<tr data-id="${x.id}"><td><span class="chip ${x.preregistered ? "" : "k"}">${x.preregistered ? "사전 등록" : "가입 심사"}</span></td><td><b>${x.displayName || "(이름 없음)"}</b></td><td class="wr">${instruments(x)}</td>
          <td>${x.documents?.total ? `${x.documents.total}개` : html`<span class="cnt">없음</span>`}</td><td>${x.documents?.total ? html`${x.documents.verified} <small>/ ${x.documents.total}개</small>` : "—"}</td><td>${stampText(x.updatedAt)}</td>
          <td>${statusChip(x)}${x.noResponseCount ? html` <span class="chip r" title="수락 · 도착 기한을 넘겨 자동 환불된 주문 수">무응답 ${x.noResponseCount}</span>` : ""}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = (e) => {
    const x = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (x) openExpert(x, draw);
  };
}

const none = html`<span class="cnt">안 적음</span>`;
const line = (k, v) => html`<dt>${k}</dt><dd>${v == null || v === "" ? none : v}</dd>`;
const list = (a, f = (x) => x) => (Array.isArray(a) ? a.map(f).filter(Boolean).join("\n") : "");

export function openExpert(x, redraw) {
  const p = openPanel();
  const o = x.onboarding ?? {};
  const f = x.profileFields ?? {};
  const c = o.career ?? {};
  const edu = (lv) => list((c.education ?? []).filter((e) => e.level === lv), (e) => [e.school, e.major, SCHOOL_STATUS[e.status]].filter(Boolean).join(" · "));
  const goals = f.lessonGoals ?? [];
  // 레슨 대상 순서대로
  const levels = Object.keys(GOAL).flatMap((g) => o.lessonLevels?.[g] ?? []).join(" · ");
  const degree = c.degree ?? ["dr", "ms", "un", "hs"].find((d) => (c.education ?? []).some((e) => e.level === d));
  const otherSchools = (f.schools ?? []).filter((s) => ![...(c.education ?? []), ...(c.teaching ?? [])].some((e) => e.school === s.name));
  p.innerHTML = String(html`<div class="ph"><div><small>${x.status === "pending" ? "선생님 심사 · 가입 심사" : "선생님"}${x.categories?.length ? ` · ${[...new Set(x.categories.map((k) => k.name))].join(" · ")}` : ""}${x.preregistered ? " · 사전 등록" : ""}</small><h2>${x.displayName || "(이름 없음)"}${statusChip(x)}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      <div class="sec"><h4>추천인</h4><dl class="kv"><dt>적은 추천인</dt><dd>${x.referrer ? html`<a href="#/users?q=${x.referrer.id}">${x.referrer.displayName || x.referrer.email || "(이름 없음)"}</a>` : "없음"}</dd></dl></div>
      ${x.status === "approved" ? html`<div class="sec"><h4>시작 준비 3단계 <small>승인 뒤</small></h4><div id="setup"><p class="cnt">불러오는 중…</p></div></div>` : ""}
      ${x.status === "approved" ? raw('<div id="cedit"></div>') : ""}
      ${x.reviewNote ? html`<div class="sec"><h4>심사 메모</h4><div class="quote">${x.reviewNote}</div></div>` : ""}
      <div class="sec"><h4>${x.status === "pending" ? "신청서" : "가입 항목"} <small>웹 선생님 가입 7단계와 같은 칸</small></h4>
        <h5 class="ob8">1 기본 정보</h5><dl class="kv">
          ${line("프로필 사진", html`${o.hasPhoto ? html`<button type="button" class="btn s" id="photo">사진 보기</button>` : "없음"} <small>랜딩 사용 ${o.landingPhoto ? "동의" : "동의 안 함"}</small>`)}
          ${line("이름 · 영문", `${x.displayName || "-"} · ${o.englishName || "—"}`)}
          ${line("성별 · 출생연도", o.gender || o.birthYear ? `${GENDER[o.gender] ?? "—"} · ${o.birthYear ? `${o.birthYear}년` : "—"}` : "")}
          ${line("휴대폰 · 이메일", html`${phoneText(o.contact?.phone) || "—"} · ${o.contact?.email || x.email || "—"} <small>운영팀만 봄${o.contact?.emailPublic ? " · 이메일은 공개" : ""}</small>`)}
          <dt>이름 가리기</dt><dd id="anon">—</dd></dl>
        <h5 class="ob8">2 가르치는 분야</h5><dl class="kv">${line("장르", [...new Set((x.categories ?? []).map((k) => GENRE[k.genre]).filter(Boolean))].join(" · "))}${line("악기", (x.categories ?? []).map((k) => k.name).join(" · "))}</dl>
        <h5 class="ob8">3 가르치는 학생</h5><dl class="kv">
          ${line("레슨 대상", goals.map((g) => GOAL[g] ?? g).join(" · "))}${line("잘 가르치는 단계", levels)}${line("학생 나이", (f.teachAges ?? []).map((a) => AGE[a] ?? a).join(" · "))}</dl>
        <h5 class="ob8">4 학력</h5><dl class="kv">
          ${line("최종 학위", DEGREE[degree] ?? degree)}${line("대학교 (학사)", edu("un"))}${line("석사", edu("ms"))}${line("박사", edu("dr"))}${line("고등학교", edu("hs"))}${line("추가 학력", list(c.extraEducation, (e) => (e.course ? `${e.course} · ${e.school}` : e.school)))}
          ${otherSchools.length ? line("그 밖의 학교", list(otherSchools, (s) => `${s.name} · ${s.relation === "alumni" ? "출신" : "출강"}${s.status ? ` · ${SCHOOL_STATUS[s.status] ?? s.status}` : ""}`)) : ""}</dl>
        <h5 class="ob8">5 경력 · 수상</h5><dl class="kv">
          ${line("재직 · 출강 학교", list(c.teaching, (e) => `${e.school} · ${TEACHING_ROLE[e.role] ?? e.role}`))}${line("입상 경력", list(c.awards, (e) => `${e.title}${e.year ? ` (${e.year})` : ""}${e.intl ? " · 국제" : ""}`))}
          ${line("연주 활동 · 소속", list(c.performing))}${c.judging?.length ? line("심사 경력", list(c.judging)) : ""}${line("소속사 · 매니지먼트", c.management)}</dl>
        <h5 class="ob8">6 내 소개</h5><dl class="kv">
          ${line("한 줄 소개", x.headline)}<dt>악보마켓 이름 옆 경력</dt><dd id="cl">—</dd>${line("전문 분야", (o.specialties ?? []).join(" · "))}
          ${line("자기소개 · 가르치는 방식", [x.bio, o.teachingStyle].filter(Boolean).join("\n\n"))}<dt>소개 영상</dt><dd id="vids">—</dd></dl>
        <h5 class="ob8">7 증명 서류</h5><div id="docs"></div>
        ${x.business ? html`<dl class="kv" style="margin-top:8px">${line("사업자등록", `${x.business.name} · ${x.business.number}`)}</dl>` : ""}
        <p class="ob8n">학력 증명은 필수, 경력 · 입상 증명은 적은 경우에만 필수예요. 가격은 가입에서 받지 않고 승인 뒤 「시작 준비」에서 정해요. 서류를 확인하면 프로필에 「경력 확인됨」이 붙어요.</p></div>
      ${x.hiddenAt ? html`<div class="sec"><h4>노출 중지</h4><dl class="kv"><dt>중지한 때</dt><dd>${dateText(x.hiddenAt, true)}</dd><dt>사유</dt><dd>${x.hiddenReason || "-"}</dd></dl></div>` : ""}
      <div class="sec" id="memo" hidden></div>
      <div class="sec"><h4>신청 정보</h4><dl class="kv">${line("가입 · 수정", `${dateText(x.createdAt, true)} · ${dateText(x.updatedAt, true)}`)}
        ${x.preregistered ? line("사전 등록", dateText(x.preregisteredAt, true)) : ""}
        ${line("무응답 자동 환불", x.noResponseCount ? `${x.noResponseCount}건` : "없음")}${line("회원 정보", html`<a href="#/users?q=${x.id}">회원 상세 열기</a>`)}</dl></div>
      <div id="act"></div>
    </div>
    <div class="pf">${x.status === "pending" ? html`<button type="button" class="btn p" data-act="approve">승인</button><button type="button" class="btn d" data-act="reject">반려</button>` : x.status === "approved" ? html`<button type="button" class="btn${x.hiddenAt ? " p" : ""}" data-act="${x.hiddenAt ? "show" : "hide"}">${x.hiddenAt ? "노출 다시 켜기" : "노출 중지"}</button>` : ""}${x.status === "approved" || x.status === "suspended" ? html`<button type="button" class="btn d" data-act="revoke">선생님 자격 해제</button>` : ""}<button type="button" class="btn" data-act="memo">메모</button></div>`);

  const $ = (s) => p.querySelector(s);
  // 그 사이 다른 상세로 바꿨으면 그리지 않는다
  const mark = $(".pb");
  const alive = () => mark.isConnected;
  const drawDocs = () =>
    view($("#docs"), () => Promise.all(["pending", "verified", "rejected"].map((s) => api.expertDocuments(s, x.id))).then((r) => r.flatMap((y) => y.documents)), (docs) =>
      mini(["종류", "서류", "상태", ""], docs.map((d) => html`<tr><td>${DOC[d.kind] ?? d.kind}</td><td>${d.title}${d.reviewNote ? html` <small>사유: ${d.reviewNote}</small>` : ""}</td><td>${docChip(d.status)}</td>
        <td class="num"><button type="button" class="btn s" data-file="${d.id}" data-title="${d.title}">열어 보기</button>${d.status === "pending" ? html` <button type="button" class="btn s p" data-ok="${d.id}">확인</button> <button type="button" class="btn s d" data-no="${d.id}">반려</button>` : ""}</td></tr>`), "올린 서류가 없어요"));
  drawDocs();
  let memo = null;
  const drawMemo = (t) => {
    memo = t || null;
    $("#memo").hidden = !memo;
    $("#memo").innerHTML = String(html`<h4>운영 메모 <small>운영자만 봄</small></h4><div class="quote pre">${memo ?? ""}</div>`);
  };
  const drawOrders = () =>
    view($("#orders"), () => api.orders({ expertId: x.id, limit: 20 }), ({ orders, nextCursor }) =>
      html`${mini(["주문번호", "상품", "상태", "마감", ["금액", "num"]], orders.map((o) => {
        const [n, c] = label(ORDER_STATUS, o.status);
        return html`<tr><td class="mono"><a href="#/orders?q=${o.id}">${orderNo(o.id)}</a></td><td>${KIND[o.kind] ?? o.kind}</td><td><span class="chip ${c}">${n}</span></td><td>${["submitted", "in_review"].includes(o.status) ? dday(o.dueAt) : "—"}</td><td class="num">${won(o.amountKrw)}</td></tr>`;
      }), "받은 주문이 없어요")}${nextCursor ? html`<p class="cnt" style="margin-top:6px">최근 20건만 보여요</p>` : ""}`);
  api.expertVideos(x.id).then(({ media = [] }) => {
    if (alive()) $("#vids").innerHTML = String(media.length ? html`${media.map((v) => html`<div>${docChip(v.hiddenAt ? "hidden" : v.status)} <a href="${v.url}" target="_blank" rel="noopener">${v.title || "제목 없음"}</a></div>`)}${media.some((v) => v.status === "pending") ? html`<a href="#/videos">소개 영상 검수로 가기</a>` : ""}` : none);
  }, () => {});
  // 아래 가입 항목은 지금 학생에게 보이는 내용이라, 고친 내용이 따로 기다리고 있으면 알려 준다
  if (x.status === "approved")
    api.careerEdits(x.id).then(({ edits: [r] }) => {
      if (!r || !alive()) return;
      $("#cedit").innerHTML = String(html`<div class="sec"><h4>고친 학력 · 경력 <span class="chip ${r.note ? "r" : "a"}">${r.note ? "되돌려 보냄" : "확인 대기"}</span></h4><div class="quote">${r.note ? `사유: ${r.note}` : html`확인하기 전까지 학생 화면에는 아래 내용이 보여요. <a href="#/documents">경력 서류 확인에서 보기</a>`}</div></div>`);
    }, () => {});
  api.expertSummary(x.id).then((s) => {
    if (!alive()) return;
    $("#anon").textContent = { pending: "신청함 · 심사 대기", approved: "가리는 중", rejected: "신청 반려", revoked: "실명으로 되돌림" }[s.anonStatus] ?? "공개(신청 없음)";
    $("#cl").innerHTML = String(s.careerLine ? html`${s.careerLine} <small>${{ verified: "서류로 확인됨", fix_requested: "수정 요청함" }[s.careerLineStatus] ?? "확인 필요"}</small>` : none);
    if ($("#setup")) $("#setup").innerHTML = String(setupHtml(s));
    $("#act").innerHTML = String(activityHtml(s));
    drawMemo(s.adminMemo);
    if (x.status === "approved" || x.status === "suspended") drawOrders();
  }, () => {
    if (alive() && $("#setup")) $("#setup").textContent = "불러오지 못했어요. 다시 열어 주세요.";
  });

  mark.addEventListener("click", async (e) => {
    const b = e.target.closest("#photo,[data-file],[data-ok],[data-no]");
    if (!b) return;
    if (b.id === "photo") return busy(b, async () => window.open((await api.expertPhoto(x.id)).url, "_blank", "noopener"));
    if (b.dataset.file) return openDocument(b, b.dataset.file, b.dataset.title);
    if (b.dataset.ok) return busy(b, async () => (await api.verifyDocument(b.dataset.ok), toast("서류를 확인했어요"), drawDocs(), redraw?.()));
    const v = await confirmDialog({ title: "서류 반려", body: "사유는 선생님에게 알림으로 가요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "반려", danger: true });
    if (v) await busy(b, async () => (await api.rejectDocument(b.dataset.no, v.reason), toast("반려했어요"), drawDocs(), redraw?.()));
  });
  $(".pf").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const name = esc(x.displayName || "이 선생님");
    const act = b.dataset.act;
    if (act === "memo") {
      const t = await editMemo(x.id, x.displayName || "이 선생님", memo);
      if (t !== null && alive()) drawMemo(t);
      return;
    }
    if (act === "show" || act === "hide") {
      const h = act === "hide" && (await confirmDialog({
        title: "노출 중지",
        body: `${name} 선생님이 학생 앱 · 웹의 목록 · 검색 · 악보마켓에서 보이지 않고 새 주문을 받지 않아요. 진행 중인 주문은 그대로 진행되고, 선생님은 받은 요청을 마칠 수 있어요. 사유는 선생님에게 알림으로 가요.`,
        fields: reasonFields(HIDE_WHY, { note: "" }),
        ok: "노출 중지",
        danger: true,
      }));
      if (act === "hide" && !h) return;
      return busy(b, async () => {
        const r = await (h ? api.hideExpert(x.id, h.why) : api.showExpert(x.id));
        toast(h ? "노출을 중지했어요" : "다시 노출해요");
        openExpert({ ...x, ...r }, redraw);
        redraw?.();
      });
    }
    const v = await confirmDialog(
      act === "approve"
        ? { title: `${x.displayName || "이 선생님"} 승인`, body: "승인하면 바로 선생님 모드를 쓸 수 있어요.", fields: [{ key: "reason", label: "메모(선택)", type: "textarea" }], ok: "승인" }
        : act === "reject"
          ? { title: `${x.displayName || "이 선생님"} 반려`, body: "고칠 곳을 적어 주세요. 사유는 선생님에게 그대로 보이고, 고쳐서 다시 신청할 수 있어요.", fields: reasonFields(REJECT_WHY, { label: "사유 선택", required: true, placeholder: "신청자에게 보이는 글입니다" }), ok: "반려", danger: true, validate: maxText(500) }
          : { title: "선생님 자격 해제", body: `${name} 선생님을 학생(일반 회원)으로 돌려요. 판매 중인 상품 · 악보는 일시 중지되고, 본인이 다시 심사를 신청할 수 있어요. 진행 중인 주문이 있으면 해제할 수 없어요. 사유는 본인에게 보여요.`, fields: reasonFields(REVOKE_WHY, { label: "해제 사유" }), ok: "해제", danger: true, validate: maxText(500) },
    );
    if (!v) return;
    await busy(b, async () => {
      const why = act === "approve" ? v.reason?.trim() : reasonText(v);
      if (act === "approve") await api.approveExpert(x.id, why || undefined);
      else if (act === "reject") await api.rejectExpert(x.id, why);
      else await api.revokeExpert(x.id, why);
      toast({ approve: "승인했어요", reject: "반려했어요", revoke: "선생님 자격을 해제했어요" }[act]);
      closePanel();
      redraw?.();
    });
  });
}

const docChip = (s) => html`<span class="chip ${["verified", "approved"].includes(s) ? "g" : s === "rejected" ? "r" : s === "hidden" ? "k" : "a"}">${{ pending: "확인 대기", verified: "확인함", approved: "공개", hidden: "숨김", rejected: "반려" }[s] ?? s}</span>`;
const SVC = { active: "판매 중", paused: "쉬는 중", draft: "작성 중" };

function setupHtml(s) {
  const crit = s.services.filter((v) => v.kind === "crit");
  const a = s.account;
  return html`<dl class="kv">
    <dt>1 코멘트 상품(가격)</dt><dd>${crit.length ? crit.map((v) => html`<div>${v.category} · ${won(v.priceKrw)}${v.perMinuteKrw ? ` · 길면 1분마다 ${won(v.perMinuteKrw)}` : ""} <small>${SVC[v.status] ?? v.status}</small></div>`) : html`<span class="chip a">아직</span>`}</dd>
    <dt>2 정산 계좌</dt><dd>${a ? html`${bankName(a.bankCode)} ${a.masked} <small>${BIZ[a.businessType] ?? "개인"}${a.verified ? " · 예금주 확인됨" : " · 확인 전"}</small>` : html`<span class="chip a">아직</span>`}</dd>
    <dt>3 악보마켓 올리기</dt><dd>${s.notesOnSale ? `${s.notesOnSale}개 판매 중` : "없음"} <small>선택</small></dd></dl>`;
}

function activityHtml(s) {
  const m = s.metrics;
  const others = s.services.filter((v) => v.kind !== "crit");
  return html`<div class="sec"><h4>활동</h4><dl class="kv">
      <dt>리뷰 별점</dt><dd>${m?.reviews ? `★ ${m.stars} · 리뷰 ${m.reviews}건` : "아직 없음"}</dd><dt>평균 회신</dt><dd>${m?.replyDays == null ? "아직 없음" : `${m.replyDays}일`}</dd><dt>누적 정산</dt><dd>${won(m?.netKrw)}</dd>
      <dt>새 코멘트 접수</dt><dd>${s.intakePaused ? "잠시 막음 · 학생에게 「접수 마감」으로 보임" : "받는 중"}${s.weeklyLimit ? ` · 한 주 ${s.weeklyLimit}건까지` : ""}</dd>
      ${others.length ? html`<dt>${KIND.lesson} 상품</dt><dd>${others.map((v) => html`<div>${v.title || v.category} · ${won(v.priceKrw)} <small>${SVC[v.status] ?? v.status}</small></div>`)}</dd>` : ""}</dl></div>
    <div class="sec"><h4>주문</h4><div id="orders"></div></div>
    <div class="sec"><h4>정산</h4>${mini(["정산 묶음", ["건수", "num"], ["정산액", "num"], "상태"], s.settlements.map((v) => html`<tr data-href="#/settlements?month=${v.month}"><td>${v.month}</td><td class="num">${v.count}건</td><td class="num">${won(v.netKrw)}</td><td>${v.open ? "지급 전 있음" : "지급 완료"}</td></tr>`))}</div>
    <div class="sec"><h4>리뷰 <small>최근 10건</small></h4>${mini(["별점", "내용", "쓴 날"], s.reviews.map((r) => html`<tr><td>★ ${r.stars}</td><td>${r.body || "—"}${r.isHidden ? html` <span class="chip">숨김</span>` : ""}</td><td>${dateText(r.createdAt)}</td></tr>`))}</div>`;
}
