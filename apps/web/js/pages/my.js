// 마이 — 마이 홈 · 내 정보 · 결제 내역 · 찜 · 알림 · 내 파일 · 설정 · 고객센터. 모두 서버(/me/*)에서 받은 값만 그린다.
import { api } from "../api.js";
import { markReprompt } from "../login-flow.js";
import { enablePush, pushPermission } from "../push.js";
import { isTeacher, logout, refreshMe, session, whenReady } from "../session.js";
import { busy, bytesText, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { EXPERT_STATUS, MEDIA_TYPE, statusChip } from "../labels.js";

const MENU = [
  ["home", "#/my", "마이 홈"],
  ["profile", "#/my/profile", "내 정보"],
  ["payments", "#/my/payments", "결제 내역"],
  ["favorites", "#/my/favorites", "찜한 선생님"],
  ["notifications", "#/my/notifications", "알림"],
  ["files", "#/my/files", "내 파일 관리"],
  ["settings", "#/my/settings", "설정"],
  ["help", "#/help", "고객센터"],
];
const TITLE = { home: ["마이", "My Page"], profile: ["내 정보", "Profile"], payments: ["결제 내역", "Payments"], favorites: ["찜한 선생님", "Favorites"], notifications: ["알림", "Notifications"], files: ["내 파일 관리", "Files"], settings: ["설정", "Settings"], help: ["고객센터", "Help"] };

// 화면에서 고르는 보기(서버는 글자로 저장한다). 목록은 정해지면 바꾼다
const GOALS = ["입시", "콩쿠르", "오디션", "전공 실기", "연주회 준비", "취미"];
const LEVELS = ["입문", "취미", "입시생", "전공생", "전문 연주자"];
const PAY_STATUS = { done: ["결제 완료", "g"], canceled: ["환불 완료", "m"], partial_canceled: ["부분 환불", "y"] };
const INQ_CAT = [["order", "주문 · 코멘트"], ["payment", "결제 · 환불"], ["account", "계정"], ["teacher", "선생님"], ["etc", "기타"]];
const INQ_STATUS = { open: ["답변 기다리는 중", "y"], answered: ["답변 완료", "g"], closed: ["닫힘", "m"] };

export function myPage(key) {
  return async (el) => {
    await whenReady();
    const logged = !!session.user;
    const name = session.me?.displayName || session.me?.email || "";
    el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">${TITLE[key][1]}</div><h1>${TITLE[key][0]}</h1></div>
      ${logged
        ? html`<div class="cols l"><aside class="side stick"><div class="me"><b>${name ? `${name} 님` : "내 계정"}</b><small>${session.me?.email ?? ""}</small></div>
            <nav>${MENU.map((m) => html`<a href="${m[1]}" class="${m[0] === key ? "on" : ""}">${m[2]}</a>`)}</nav></aside><div id="body"></div></div>`
        : html`<div id="body" style="padding-bottom:80px"></div>`}</div>`);
    await BODY[key](el.querySelector("#body"));
  };
}

/** 커서로 이어 받는 목록. load(cursor) → { [key]: [], nextCursor } */
async function paged(el, load, key, render, empty) {
  let items = [];
  let cursor;
  const draw = () =>
    items.length
      ? html`${render(items)}${cursor ? html`<p style="text-align:center;margin-top:14px"><button type="button" class="b sm" data-more>더 보기</button></p>` : ""}`
      : empty;
  const more = async () => {
    const r = await load(cursor);
    items = items.concat(r[key]);
    cursor = r.nextCursor ?? undefined;
    return r;
  };
  await view(el, more, draw);
  el.onclick = async (e) => {
    const b = e.target.closest("[data-more]");
    if (b) await busy(b, async () => (await more(), (el.innerHTML = String(draw()))));
  };
  return () => items;
}

const BODY = {
  async home(el) {
    el.innerHTML = String(html`<div class="pn"><h3>최근 신청</h3><div id="recent"></div><p style="margin-top:12px"><a class="lnk" href="#/orders">전체 보기</a></p></div>
      <div class="pn"><h3>새 알림</h3><div id="noti"></div><p style="margin-top:12px"><a class="lnk" href="#/my/notifications">알림 모두 보기</a></p></div><div id="tban"></div>`);
    view(el.querySelector("#recent"), () => api.orders({ role: "buyer", limit: 3 }), ({ orders }) =>
      orders.length
        ? html`<div class="lst">${orders.map((o) => html`<a href="#/orders/${o.id}">${raw(statusChip(o.status))}<div class="gr"><b>${o.service?.title ?? "코멘트"}</b><small>${o.service?.expertDisplayName ?? ""} 선생님 · ${dateText(o.createdAt)} 신청</small></div><span class="chev"></span></a>`)}</div>`
        : state.empty("아직 신청이 없어요", "", html`<a class="b" href="#/">선생님 찾기</a>`),
    );
    view(el.querySelector("#noti"), () => api.notifications({ limit: 3 }), ({ notifications, unread }) =>
      notifications.length
        ? html`${unread ? html`<p class="note" style="margin-bottom:6px">읽지 않은 알림 ${unread}개</p>` : ""}${notiList(notifications)}`
        : state.empty("새 알림이 없어요"),
    );
    const ex = session.expert;
    el.querySelector("#tban").innerHTML = String(
      isTeacher()
        ? html`<div class="tban"><div><h3>선생님 심사가 승인됐어요</h3><p>‘선생님 모드’에서 받은 요청과 상품을 관리할 수 있어요.</p></div><a class="b" href="#/pro">선생님 모드로</a></div>`
        : ex
          ? html`<div class="tban"><div><h3>선생님 신청 상태: ${EXPERT_STATUS[ex.status]?.[0] ?? ex.status}</h3><p>${ex.reviewNote ?? "운영팀이 확인하고 있어요."}</p></div><a class="b" href="#/join">신청 내용 보기</a></div>`
          : html`<div class="tban"><div><h3>가르치는 분이신가요?</h3><p>선생님으로 가입하고 코멘트로 수익을 만들 수 있어요.</p></div><a class="b" href="#/join">선생님 가입하기</a></div>`,
    );
  },

  async profile(el) {
    const data = await view(
      el,
      () => Promise.all([api.myProfile(), api.categories()]),
      ([{ profile: p }, { categories }]) => {
        const cats = new Set(p.student.categoryIds);
        const goals = new Set(p.student.goals);
        const genres = categories.filter((c) => !c.parentId);
        return html`<div class="pn"><p class="note">선생님이 코멘트할 때 참고해요. 이름은 선생님에게만 보여요.</p>
          <label class="lab">이름</label><input class="inp" id="nm" maxlength="50" value="${p.displayName ?? ""}">
          <label class="lab">이메일 <small class="note">문의 답변 등을 받을 주소예요. 카카오 · 네이버에서 받아 오고, 비어 있으면 직접 넣을 수 있어요</small></label><input class="inp" id="em" type="email" maxlength="254" autocomplete="email" placeholder="example@email.com" value="${p.email ?? ""}"></div>
          <div class="pn"><h3>악기 · 분야 <small>10개까지</small></h3>${genres.map((g) => {
            const kids = categories.filter((c) => c.parentId === g.id);
            const list = kids.length ? kids : [g];
            return html`<span class="lab">${g.name}</span><div class="chips" data-group="cat">${list.map((c) => html`<button type="button" class="chip${cats.has(c.id) ? " on" : ""}" data-v="${c.id}">${c.name}</button>`)}</div>`;
          })}</div>
          <div class="pn"><h3>목표</h3><div class="chips" data-group="goal">${[...new Set([...GOALS, ...goals])].map((g) => html`<button type="button" class="chip${goals.has(g) ? " on" : ""}" data-v="${g}">${g}</button>`)}</div>
            <h3 style="margin-top:22px">수준</h3><div class="chips" data-group="level" data-one>${[...new Set([...LEVELS, ...(p.student.level ? [p.student.level] : [])])].map((l) => html`<button type="button" class="chip${l === p.student.level ? " on" : ""}" data-v="${l}">${l}</button>`)}</div>
            <p style="margin-top:20px;text-align:right"><button type="button" class="b dk" id="save">저장하기</button></p></div>`;
      },
    );
    if (!data) return;
    el.addEventListener("click", (e) => {
      const c = e.target.closest(".chips .chip");
      if (!c) return;
      const g = c.closest(".chips");
      if (g.hasAttribute("data-one")) for (const o of g.querySelectorAll(".chip")) if (o !== c) o.classList.remove("on");
      c.classList.toggle("on");
    });
    el.querySelector("#save").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const on = (grp) => [...el.querySelectorAll(`[data-group="${grp}"] .chip.on`)].map((b) => b.dataset.v);
        const name = el.querySelector("#nm").value.trim();
        const em = el.querySelector("#em");
        const email = em.value.trim();
        if (email && !em.checkValidity()) throw new Error("이메일 주소를 확인해 주세요.");
        await api.updateMe({ ...(name ? { displayName: name } : {}), email: email || null, categoryIds: on("cat"), goals: on("goal"), level: on("level")[0] ?? null });
        await refreshMe();
        toast("저장했어요");
      }),
    );
  },

  async payments(el) {
    el.innerHTML = '<div class="pn"><div id="pl"></div></div>';
    await paged(
      el.querySelector("#pl"),
      (cursor) => api.payments({ cursor }),
      "payments",
      (items) =>
        html`<div class="lst">${items.map((p) => {
          const [n, c] = PAY_STATUS[p.status] ?? [p.status, "m"];
          return html`<a href="#/orders/${p.orderId}"><span class="st ${c}">${n}</span><div class="gr"><b>${p.orderTitle || "코멘트"}</b><small>${p.expertDisplayName ?? ""} 선생님 · ${dateText(p.approvedAt ?? p.createdAt, true)}</small></div>
            <span style="text-align:right">${won(p.amountKrw)}${p.canceledKrw ? html`<br><small>환불 ${won(p.canceledKrw)}</small>` : ""}</span><span class="chev"></span></a>`;
        })}</div>`,
      state.empty("결제 내역이 없어요"),
    );
  },

  async favorites(el) {
    el.innerHTML = '<div class="pn"><div id="fl"></div></div>';
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.favorites(), ({ experts }) =>
        experts.length
          ? html`<div class="lst">${experts.map((t) => html`<div><a class="gr" href="#/teachers/${t.id}" style="text-decoration:none"><b>${t.displayName ?? "선생님"}</b><small>${(t.categories ?? []).map((c) => c.name).join(" · ")}${t.headline ? ` · ${t.headline}` : ""}</small></a><button type="button" class="b sm" data-unfav="${t.id}">찜 해제</button></div>`)}</div>`
          : state.empty("찜한 선생님이 없어요", "선생님 프로필에서 찜하면 여기에 모여요.", html`<a class="b" href="#/">선생님 찾기</a>`),
      );
    await draw();
    listEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-unfav]");
      if (b) busy(b, async () => (await api.setFavorite(b.dataset.unfav, false), toast("찜을 해제했어요"), draw()));
    });
  },

  async notifications(el) {
    el.innerHTML = '<div class="pn"><p style="text-align:right;margin-bottom:6px"><button type="button" class="b sm" id="all">모두 읽음</button></p><div id="nl"></div></div>';
    const listEl = el.querySelector("#nl");
    const draw = () => paged(listEl, (cursor) => api.notifications({ cursor }), "notifications", (items) => notiList(items), state.empty("알림이 없어요"));
    await draw();
    el.querySelector("#all").addEventListener("click", (e) => busy(e.currentTarget, async () => (await api.readNotifications(), draw())));
  },

  async files(el) {
    el.innerHTML = '<div class="pn"><p class="note" style="margin-bottom:8px">연주 · 악보 파일이에요. 진행 중인 주문에 낸 파일은 주문이 끝난 뒤에 지울 수 있어요.</p><div id="fl"></div></div>';
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.myFiles(), ({ files }) =>
        files.length
          ? html`<div class="lst">${files.map((f) => html`<div><span class="st">${MEDIA_TYPE[f.fileType] ?? f.fileType}</span><div class="gr"><b>${f.order ? f.order.title || "코멘트" : "주문에 내지 않은 파일"}</b><small>${bytesText(f.fileSize)} · ${dateText(f.uploadedAt)} 올림${f.expiresAt ? ` · ${dateText(f.expiresAt)} 만료` : ""}</small></div>
              ${f.deletable ? html`<button type="button" class="b sm rd" data-del="${f.id}">삭제</button>` : html`<small class="note">진행 중</small>`}</div>`)}</div>`
          : state.empty("올린 파일이 없어요"),
      );
    await draw();
    listEl.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-del]");
      if (!b || !(await confirmDialog({ title: "파일 삭제", body: "지운 파일은 되살릴 수 없어요.", ok: "삭제", danger: true }))) return;
      busy(b, async () => {
        const r = await api.deleteMyFile(b.dataset.del);
        toast(r.status === "deleted" ? "삭제했어요" : "삭제를 접수했어요. 곧 지워져요");
        draw();
      });
    });
  },

  async settings(el) {
    el.innerHTML = String(html`<div class="pn"><h3>알림</h3><div id="noti"></div></div>
      <div class="pn"><h3>약관 · 정보</h3><div class="lst"><a href="#/terms"><div class="gr">서비스 이용약관</div><span class="chev"></span></a><a href="#/privacy"><div class="gr">개인정보 처리방침</div><span class="chev"></span></a><a href="#/refund"><div class="gr">환불 정책</div><span class="chev"></span></a></div></div>
      <div class="pn"><h3>계정</h3><div class="lst"><button type="button" id="out"><div class="gr">로그아웃</div><span class="chev"></span></button><button type="button" id="leave"><div class="gr" style="color:var(--red)">회원 탈퇴</div><span class="chev"></span></button></div></div>`);
    const ROWS = [
      ["browser", "브라우저 알림", "코멘트 도착 · 자료 요청 · 결제 알림"],
      ["alimtalk", "카카오 알림톡", "주문 진행 상황을 알림톡으로 받아요"],
      ["marketing", "마케팅 정보 받기", "이벤트 · 할인 소식(선택)"],
      ["night", "야간 알림 받기", "밤 9시 ~ 아침 8시에도 받아요(선택)"],
    ];
    const notiEl = el.querySelector("#noti");
    await view(notiEl, () => api.notificationSettings(), ({ settings: s }) =>
      html`<div class="lst">${ROWS.map(([k, t, d]) => html`<label style="cursor:pointer"><div class="gr"><b>${t}</b><small>${d}${(k === "marketing" && s.marketingAgreedAt) || (k === "night" && s.nightAgreedAt) ? ` · ${dateText(s[`${k}AgreedAt`])} 동의` : ""}</small></div><input type="checkbox" data-k="${k}" ${s[k] ? raw("checked") : ""} style="width:20px;height:20px"></label>`)}</div>`,
    );
    // 이 브라우저의 푸시 권한. 계정 설정(브라우저 알림)과 따로라서, 켜져 있어도 이 기기가 허용하지 않았으면 안내한다
    const deviceEl = document.createElement("div");
    notiEl.after(deviceEl);
    const PUSH_TEXT = {
      granted: "이 브라우저에서 알림을 받고 있어요.",
      denied: "이 브라우저가 알림을 막아 두었어요. 주소창 왼쪽 자물쇠 → 알림 허용으로 바꿔 주세요.",
      unsupported: "이 브라우저는 알림을 받을 수 없어요. 아이폰은 사파리 공유 → 홈 화면에 추가한 뒤 열어 주세요.",
    };
    const drawDevice = () => {
      const p = pushPermission();
      deviceEl.innerHTML = String(
        p === "default"
          ? html`<p class="note">이 브라우저에서는 아직 알림을 허용하지 않았어요. <button type="button" class="b sm" id="pushOn">이 브라우저에서 알림 받기</button></p>`
          : html`<p class="note">${PUSH_TEXT[p] ?? ""}</p>`,
      );
    };
    drawDevice();
    deviceEl.addEventListener("click", (e) => {
      const b = e.target.closest("#pushOn");
      if (b) busy(b, async () => {
        const r = await enablePush({ ask: true });
        if (r === "granted") toast("이 브라우저에서 알림을 받아요");
        drawDevice();
      });
    });
    notiEl.addEventListener("change", async (e) => {
      const c = e.target.closest("[data-k]");
      if (!c) return;
      c.disabled = true;
      try {
        await api.updateNotificationSettings({ [c.dataset.k]: c.checked });
        toast("알림 설정을 바꿨어요");
        if (c.dataset.k === "browser" && c.checked && pushPermission() === "default") {
          await enablePush({ ask: true }).catch(() => {});
          drawDevice();
        }
      } catch (err) {
        c.checked = !c.checked;
        toast(err?.message ?? "바꾸지 못했어요");
      } finally {
        c.disabled = false;
      }
    });
    el.querySelector("#out").addEventListener("click", (e) => busy(e.currentTarget, logout));
    el.querySelector("#leave").addEventListener("click", async (e) => {
      const v = await confirmDialog({
        title: "회원 탈퇴",
        body: `<b>탈퇴하면 되돌릴 수 없어요.</b> 진행 중인 주문이 있으면 끝나거나 취소한 뒤에 탈퇴할 수 있어요.<br><br>
          <b>바로 지워지는 것</b><br>· 이름(별명) · 이메일 · 찜한 선생님 · 알림 받을 기기<br>· 선생님으로 활동 중이었다면 프로필과 상품은 더 이상 보이지 않아요<br><br>
          <b>법에 따라 보관되는 것</b><br>· 주문 · 결제 · 환불 기록: 전자상거래법에 따라 5년 동안 보관해요. 이 기록은 분쟁 처리와 법에서 정한 경우에만 써요.<br>
          · 남기신 리뷰 · 질문은 이름 없이 ‘탈퇴한 회원’으로 남아요.<br><br>
          <b>다시 가입하면</b><br>· 같은 카카오 · 네이버 계정으로 다시 로그인하면 <b>새 회원</b>으로 시작해요. 이전 주문 · 코멘트 · 리뷰는 이어지지 않아요.`,
        fields: [{ key: "reason", label: "떠나시는 이유(선택)", type: "textarea" }],
        ok: "탈퇴",
        danger: true,
      });
      if (!v) return;
      busy(e.currentTarget, async () => {
        await api.withdraw(v.reason?.trim() || undefined);
        markReprompt();
        toast("탈퇴했어요. 그동안 이용해 주셔서 고마워요");
        await logout();
      });
    });
  },

  async help(el) {
    const logged = !!session.user;
    el.innerHTML = String(html`<div class="pn"><h3>자주 묻는 질문</h3><div id="faq"></div></div>
      <div class="pn"><h3>1:1 문의 ${logged ? html`<button type="button" class="b sm" id="ask" style="margin-left:auto">문의하기</button>` : ""}</h3><div id="inq"></div></div>
      <div class="pn"><h3>신고</h3><p class="note">선생님 · 리뷰 · 소개 영상에 문제가 있으면 그 선생님 프로필의 ‘신고하기’를 눌러 주세요. 운영팀이 확인하고 처리해요.</p></div>`);
    view(el.querySelector("#faq"), () => api.faqs(), ({ faqs }) =>
      faqs.length
        ? html`${faqs.map((f) => html`<details style="border-bottom:1px solid var(--line);padding:12px 0"><summary style="cursor:pointer;font-weight:600">${f.question}</summary><p style="margin-top:8px;white-space:pre-line;color:var(--sub)">${f.answer}</p></details>`)}`
        : state.empty("등록된 질문이 아직 없어요", "궁금한 점은 1:1 문의로 남겨 주세요."),
    );
    const inqEl = el.querySelector("#inq");
    const drawInq = () =>
      logged
        ? view(inqEl, () => api.inquiries(), ({ inquiries }) =>
            inquiries.length
              ? html`${inquiries.map((q) => {
                  const [n, c] = INQ_STATUS[q.status] ?? [q.status, "m"];
                  return html`<details style="border-bottom:1px solid var(--line);padding:12px 0"><summary style="cursor:pointer"><span class="st ${c}">${n}</span> <b>${q.title}</b> <small class="note">${dateText(q.createdAt)}</small></summary>
                    <p style="margin-top:8px;white-space:pre-line">${q.body}</p>${q.answer ? html`<div class="alert gd" style="margin-top:10px"><b>답변</b> <small class="note">${dateText(q.answeredAt, true)}</small><p style="margin-top:6px;white-space:pre-line">${q.answer}</p></div>` : ""}</details>`;
                })}`
              : state.empty("남긴 문의가 없어요"),
          )
        : (inqEl.innerHTML = String(state.empty("로그인하면 1:1 문의를 남길 수 있어요", "", html`<a class="b" href="#/login?next=/help">로그인</a>`)));
    drawInq();
    el.querySelector("#ask")?.addEventListener("click", (e) => askInquiry(e.currentTarget, drawInq));
  },
};

function notiList(items) {
  return html`<div class="lst">${items.map((n) => html`<a href="${n.link ?? "#/my/notifications"}" data-noti="${n.id}" style="${n.readAt ? "" : "font-weight:600"}">${n.readAt ? "" : html`<span class="st y">새 알림</span>`}<div class="gr"><b>${n.title}</b><small>${n.body ? `${n.body} · ` : ""}${dateText(n.createdAt, true)}</small></div><span class="chev"></span></a>`)}</div>`;
}

// 알림을 누르면 읽음으로 바꾸고 그 화면으로 간다(실패해도 이동은 한다)
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-noti]");
  if (a) api.readNotifications([a.dataset.noti]).catch(() => {});
});

/** 1:1 문의 쓰기. orderId를 주면 그 주문에 대한 문의 */
export async function askInquiry(btn, after, { orderId, category = "etc", title = "" } = {}) {
  const v = await confirmDialog({
    title: "1:1 문의",
    body: "운영팀이 확인하고 답변하면 알림으로 알려 드려요.",
    fields: [
      { key: "category", label: "종류", type: "select", options: INQ_CAT, value: category },
      { key: "title", label: "제목", required: true, value: title },
      { key: "body", label: "내용", type: "textarea", required: true },
    ],
    ok: "보내기",
  });
  if (!v) return;
  await busy(btn, async () => {
    await api.createInquiry({ category: v.category, title: v.title.trim(), body: v.body.trim(), ...(orderId ? { orderId } : {}) });
    toast("문의를 남겼어요");
    after?.();
  });
}
