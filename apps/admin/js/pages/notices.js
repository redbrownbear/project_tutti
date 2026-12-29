// 공지(문의 · 공지의 「공지」 탭) — 써 두고(작성 중) 발송을 눌러야 나간다. 받는 사람의 알림함에 들어가고, 앱 푸시는 예약 작업이 이어서 보낸다.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { orderNo } from "./kit.js";
import { closePanel, openPanel } from "./panel.js";

const TARGET = { all: "전체", students: "학생", teachers: "선생님" };
const chip = (n) => (n.sentAt ? html`<span class="chip g">발송 완료</span>` : html`<span class="chip a">작성 중</span>`);

export async function noticeList(el, onCount) {
  let rows = [];
  const draw = () =>
    view(el, () => api.notices(), ({ notices }) => {
      rows = notices;
      onCount(rows.length);
      return html`<div class="bar"><span class="cnt">발송하면 받는 사람의 알림함에 「공지」로 들어가요 · 보낸 뒤에는 고칠 수 없어요</span><span class="sp"></span><button type="button" class="btn p" data-new>+ 공지 쓰기</button></div>
        ${rows.length
          ? html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col style="width:92px"><col><col style="width:110px"><col style="width:120px"><col style="width:100px"><col style="width:110px"></colgroup>
              <thead><tr><th>번호</th><th>대상</th><th>제목</th><th>작성</th><th>발송</th><th class="num">받은 사람</th><th>상태</th></tr></thead>
              <tbody>${rows.map((n) => html`<tr data-id="${n.id}"><td class="mono">${orderNo(n.id)}</td><td><span class="chip">${TARGET[n.target]}</span></td><td class="wr"><b>${n.title}</b> <small>${n.body}</small></td><td>${n.author ?? "-"}</td><td>${n.sentAt ? stampText(n.sentAt) : "—"}</td><td class="num">${n.sentAt ? `${n.sentCount.toLocaleString("ko-KR")}명` : "—"}</td><td>${chip(n)}</td></tr>`)}</tbody></table></div>`
          : state.empty("아직 쓴 공지가 없어요")}`;
    });
  await draw();
  el.onclick = async (e) => {
    if (e.target.closest("[data-new]")) {
      const n = await write();
      if (n) (await draw(), open(n, draw));
      return;
    }
    const n = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (n) open(n, draw);
  };
}

/** 공지 쓰기 · 고치기. 저장한 공지를 돌려준다(닫으면 null) */
async function write(n) {
  let saved = null;
  await confirmDialog({
    title: n ? "공지 수정" : "공지 쓰기",
    body: "운영에 필요한 안내만 써 주세요. 광고 · 이벤트는 마케팅 수신에 동의한 사람에게만 보낼 수 있어요.",
    fields: [
      { key: "target", label: "대상", type: "select", options: Object.entries(TARGET), value: n?.target ?? "all" },
      { key: "title", label: "제목", required: true, value: n?.title ?? "" },
      { key: "body", label: "내용", type: "textarea", required: true, value: n?.body ?? "" },
    ],
    ok: "저장(작성 중)",
    validate: async (v) => {
      const body = { target: v.target, title: v.title.trim(), body: v.body.trim() };
      saved = (n ? await api.updateNotice(n.id, body) : await api.createNotice(body)).notice;
      return null;
    },
  });
  if (saved) toast("저장했어요 · 발송을 눌러야 나가요");
  return saved;
}

function open(n, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>공지 · ${TARGET[n.target]}</small><h2>${n.title}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="sec"><h4>공지</h4><dl class="kv"><dt>번호</dt><dd class="mono">${orderNo(n.id)}</dd><dt>대상</dt><dd>${TARGET[n.target]}</dd><dt>작성</dt><dd>${n.author ?? "-"} <small>${dateText(n.createdAt, true)}</small></dd>
      <dt>발송</dt><dd>${n.sentAt ? html`${dateText(n.sentAt, true)} <small>${n.sentCount.toLocaleString("ko-KR")}명</small>` : "아직 보내지 않았어요"}</dd><dt>상태</dt><dd>${chip(n)}</dd></dl></div>
      <div class="sec"><h4>내용</h4><div class="quote">${n.body}</div></div></div>
    ${n.sentAt ? "" : html`<div class="pf"><button type="button" class="btn p" data-send>발송</button><button type="button" class="btn" data-edit>수정</button><button type="button" class="btn" data-del>지우기</button></div>`}`);
  p.querySelector("[data-send]")?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    if (!(await confirmDialog({ title: "공지를 보낼까요?", body: `「${esc(n.title)}」을(를) <b>${TARGET[n.target]}</b>에게 보내요. 보낸 뒤에는 고치거나 되돌릴 수 없어요.`, ok: "발송" }))) return;
    await busy(b, async () => {
      const { notice } = await api.sendNotice(n.id);
      toast(`${notice.sentCount.toLocaleString("ko-KR")}명에게 보냈어요`);
      open(notice, redraw);
      redraw();
    });
  });
  p.querySelector("[data-edit]")?.addEventListener("click", async () => {
    const next = await write(n);
    if (next) (open(next, redraw), redraw());
  });
  p.querySelector("[data-del]")?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    if (!(await confirmDialog({ title: "작성 중인 공지를 지울까요?", body: "되돌릴 수 없어요.", ok: "지우기", danger: true }))) return;
    await busy(b, async () => {
      await api.deleteNotice(n.id);
      toast("지웠어요");
      closePanel();
      redraw();
    });
  });
}
