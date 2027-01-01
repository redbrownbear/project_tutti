// 인기 순서(선생님 찾기 · 큐레이션) — 인기 선생님을 정하는 변수 · 점수(합계 100) · 거르는 기준. 저장하면 서버가 악기마다 다시 계산한다.
// 서버에 이 기능이 아직 없으면(404) 처음 값을 눌러 볼 수만 있고 저장은 막는다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { GENRE } from "../labels.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { mini, select } from "./kit.js";

// [이름, 설명, 만점 기준 단위(없으면 자동), 처음 만점 기준]
const VARS = {
  recent: ["최근 신청한 학생", "최근 신청 기간에 코멘트를 결제한 학생 수 · 환불 제외 · 같은 학생은 한 번만", "명", 20],
  rating: ["만족도", "별점 평균을 후기 수로 보정 · 후기 1개 만점이 후기 많은 선생님을 이기지 않게"],
  keep: ["약속 지키기", "신청에 답하고 기한 안에 보낸 비율"],
  again: ["다시 찾는 학생", "받은 뒤 다시 신청한 학생 비율", "%", 40],
  heart: ["하트 수", "지금 찜한 학생 수 · 학생 한 명이 하트 하나", "개", 300],
  speed: ["코멘트 속도", "신청부터 도착까지 평균 시간 · 짧을수록 높음", "시간 안", 24],
  review: ["후기 수", "공개된 후기 수", "개", 50],
  total: ["누적 코멘트", "지금까지 끝낸 코멘트 수", "건", 200],
  accept: ["수락 속도", "신청부터 수락까지 평균 시간 · 짧을수록 높음", "시간 안", 6],
  nofix: ["보완 요청 적음", "학생이 보완을 요청하지 않은 코멘트 비율"],
  sheet: ["악보 판매", "최근 신청 기간에 악보마켓에서 팔린 수", "건", 20],
};
const DEFAULTS = {
  enabled: true,
  recentDays: 30,
  vars: [["recent", 25], ["rating", 25], ["keep", 25], ["again", 10], ["heart", 10], ["speed", 5]].map(([key, weight]) => ({ key, weight, ...(VARS[key][3] ? { cap: VARS[key][3] } : {}) })),
  exclude: { days: 90, count: 2 },
  newExpert: { every: 5, maxDays: 90, maxComments: 5 },
  start: { minComments: 3, minExperts: 5 },
};
// [이름, [[값 위치, 단위, 가장 작은 값, 가장 큰 값]]] — 서버 검사 범위와 같다
const RULES = [
  ["최근 신청 기간", [["recentDays", "일", 1, 365]]],
  ["답 안 한 신청을 세는 기간", [["exclude.days", "일", 1, 365]]],
  ["인기 순서 맨 뒤로 보내기", [["exclude.count", "건부터", 1, 100]]],
  ["새 선생님 자리 (0이면 안 씀)", [["newExpert.every", "명마다 1자리", 0, 50]]],
  ["새 선생님 기준: 승인된 지", [["newExpert.maxDays", "일 안", 1, 365]]],
  ["새 선생님 기준: 끝낸 코멘트", [["newExpert.maxComments", "건 미만", 1, 1000]]],
  ["점수를 쓰기 시작하는 때", [["start.minComments", "건 끝낸 선생님이", 0, 1000], ["start.minExperts", "명부터", 0, 1000]]],
];
const OUT = { paused: () => "접수를 멈춤", no_response: (x) => `답 안 한 신청 ${x.noResponses}건` };
const copy = (x) => JSON.parse(JSON.stringify(x));
const summary = (c) => (c?.enabled ? c.vars.map((v) => `${VARS[v.key]?.[0] ?? v.key} ${v.weight}`).join(" · ") : "점수 끔 · 최근 30일 신청 많은 순");
const num = (path, value, unit, label, min, max) => html`<label class="rkn"><input class="in" type="number" inputmode="numeric" min="${min}" max="${max}" data-rk="${path}" value="${value}" aria-label="${label}"><span>${unit}</span></label>`;

export async function rankingTab(el, { cats, category }) {
  let missing = false;
  let saved = null; // 서버에 저장된 값(한 번도 안 정했으면 null)
  let defaults = DEFAULTS;
  let cfg = copy(DEFAULTS);
  let history = [];
  let calculatedAt = null;
  let seq = 0;
  let cur = cats.find((c) => c.id === category) ?? cats.find((c) => c.expertCount) ?? cats[0];
  const read = (r) => {
    missing = !!r.missing;
    saved = r.config ?? null;
    defaults = r.defaults ?? DEFAULTS;
    history = r.history ?? [];
    calculatedAt = r.calculatedAt ?? null;
    cfg = copy(saved ?? defaults);
  };
  const total = () => cfg.vars.reduce((a, v) => a + v.weight, 0);
  const dirty = () => JSON.stringify(cfg) !== JSON.stringify(saved);
  const at = (path) => path.split(".").reduce((o, k) => o[k], cfg);

  const body = () => {
    const sum = total();
    const canSave = !missing && dirty() && sum === 100;
    return html`${missing ? html`<p class="note"><b>서버 준비 중</b> 아직 서버에 인기 순서 계산이 없어서 저장할 수 없어요. 아래 값은 눌러 볼 수만 있고, 학생 화면은 지금처럼 <b>최근 30일 신청 많은 순</b>이에요.</p>` : ""}
      <div class="bar"><label class="rks"><input type="checkbox" data-rk="enabled"${cfg.enabled ? html` checked` : ""}> 점수로 순서 정하기</label><span class="cnt rkc">${missing ? "점수와 기준은 제안값이에요" : saved ? html`하루 한 번 계산해요${calculatedAt ? ` · 마지막 ${dateText(calculatedAt, true)}` : ""}` : "아직 저장하지 않아 최근 30일 신청 많은 순으로 보여요"}</span><span class="sp"></span>
        ${missing ? html`<span class="chip a">서버 준비 중</span>` : dirty() ? html`<span class="chip a">저장 안 함</span>` : html`<span class="chip g">저장됨</span>`}
        <button type="button" class="btn" data-def>처음 값으로</button><button type="button" class="btn" data-undo${dirty() && saved ? "" : html` disabled`}>되돌리기</button><button type="button" class="btn p" data-save${canSave ? "" : html` disabled`}>저장</button></div>
      <div class="rkg">
        <div class="card"><h3>변수와 점수 <button type="button" class="btn tx" data-add>+ 변수 추가</button></h3><div>
          <div class="rkr rkh"><span>변수</span><span>만점 기준</span><span>점수</span><span></span></div>
          ${cfg.vars.map((v, i) => {
            const [name, desc, unit] = VARS[v.key] ?? [v.key, ""];
            return html`<div class="rkr"><div><b>${name}</b><small>${desc}</small></div><div>${unit ? num(`cap|${i}`, v.cap, unit, `${name} 만점 기준`, 1, 100000) : html`<small>자동</small>`}</div><div>${num(`w|${i}`, v.weight, "점", `${name} 점수`, 0, 100)}</div><div><button type="button" class="btn s d" data-del="${i}" aria-label="${name} 삭제"${cfg.vars.length > 1 ? "" : html` disabled`}>삭제</button></div></div>`;
          })}
          <div class="rkf"><span>합계 <b${sum === 100 ? "" : html` class="bad"`}>${sum}점</b>${sum === 100 ? "" : html` <small>100점이 되어야 저장할 수 있어요</small>`}</span><button type="button" class="btn s" data-fit${sum === 100 || !sum ? html` disabled` : ""}>100점으로 맞추기</button></div></div></div>
        <div class="card"><h3>거르기와 새 선생님 자리</h3><div>${RULES.map(([name, fields]) => html`<div class="rkl"><b>${name}</b><span>${fields.map(([p, unit, min, max]) => num(p, at(p), unit, `${name} ${unit}`, min, max))}</span></div>`)}
          <p class="rkm">시작하는 때는 악기마다 따로 봐요. 그 전에는 신청할 수 있는 선생님을 매일 섞어 보여 줘요. 접수를 멈춘 선생님은 맨 뒤로 가요. 답 안 한 신청이 쌓이면 접수를 멈추는 건수는 <a href="#/policies">정책</a>에서 정해요.</p></div></div>
      </div>
      ${missing ? "" : html`<div class="card"><h3>미리 보기 <small>저장하기 전에 순서가 어떻게 바뀌는지 봐요</small></h3><div><div class="bar">${select("category", "악기", cats.map((c) => [c.id, `${GENRE[c.genre] ? `${GENRE[c.genre]} · ` : ""}${c.name}${c.expertCount ? ` (${c.expertCount})` : ""}`]), cur.id)}</div><div id="pv"></div></div></div>
      <div class="card"><h3>바꾼 기록 <small>최근 20개</small></h3><div>${history.length ? mini(["언제", "누가", "까닭", "점수", ""], history.map((h, i) => [dateText(h.at, true), h.by ?? "-", h.reason, summary(h.config), html`<button type="button" class="btn s" data-old="${i}">불러오기</button>`])) : state.empty("아직 바꾼 기록이 없어요")}</div></div>`}`;
  };

  async function preview() {
    const box = el.querySelector("#pv");
    if (!box) return;
    const my = ++seq;
    if (!cfg.enabled || total() !== 100) return void (box.innerHTML = String(state.empty(cfg.enabled ? "점수 합계를 100점으로 맞추면 보여요" : "점수를 끄면 최근 30일 신청 많은 순이에요")));
    try {
      const r = await api.previewRanking(cfg, cur.id);
      if (my !== seq || !box.isConnected) return;
      const move = (x) => {
        const d = x.currentPosition ? x.currentPosition - x.position : 0;
        return d > 0 ? html`<b class="rku">▲ ${d}</b>` : d < 0 ? html`<b class="rkd">▼ ${-d}</b>` : html`<small>그대로</small>`;
      };
      box.innerHTML = String(r.experts.length
        ? html`${r.ready ? "" : html`<p class="note"><b>아직 매일 섞어서 보여요.</b> ${cur.name}에서 코멘트를 ${cfg.start.minComments}건 이상 끝낸 선생님이 ${r.experienced}명이에요. ${cfg.start.minExperts}명부터 점수를 써요.</p>`}<div class="tw"><table class="t"><thead><tr><th style="width:60px">순위</th><th>선생님</th><th style="width:80px">변화</th>${cfg.vars.map((v) => html`<th class="num">${VARS[v.key]?.[0] ?? v.key}</th>`)}<th class="num">점수</th></tr></thead>
            <tbody>${r.experts.map((x) => html`<tr><td><b>${x.position}</b></td><td class="wr"><b>${x.displayName || "(이름 없음)"}</b>${x.newSlot ? html` <span class="chip a">새 선생님 자리</span>` : ""}${x.excluded ? html` <span class="chip r">${OUT[x.excluded]?.(x) ?? "맨 뒤"}</span>` : ""}</td><td>${move(x)}</td>${cfg.vars.map((v) => html`<td class="num">${(x.parts[v.key] ?? 0).toFixed(1)}${v.key === "heart" ? html`<br><small>♥ ${x.hearts}</small>` : ""}</td>`)}<td class="num"><b>${x.score == null ? "—" : x.score.toFixed(1)}</b></td></tr>`)}</tbody></table></div>`
        : state.empty(`${cur.name}에 공개된 선생님이 없어요`));
    } catch (e) {
      if (my === seq && box.isConnected) box.innerHTML = String(state.error(e));
    }
  }
  const paint = () => {
    const y = scrollY;
    el.innerHTML = String(body());
    scrollTo(0, y);
    preview();
  };
  await view(el, () => api.ranking().catch((e) => (e?.status === 404 ? { missing: true } : Promise.reject(e))), (r) => {
    read(r);
    return body();
  });
  preview();

  el.onchange = (e) => {
    if (e.target.matches("[name=category]")) return void ((cur = cats.find((c) => c.id === e.target.value) ?? cur), preview());
    const k = e.target.dataset.rk;
    if (!k) return;
    if (k === "enabled") cfg.enabled = e.target.checked;
    else {
      const n = Math.min(Number(e.target.max), Math.max(Number(e.target.min), Math.round(Number(e.target.value) || 0)));
      const [kind, i] = k.split("|");
      if (kind === "w") cfg.vars[i].weight = n;
      else if (kind === "cap") cfg.vars[i].cap = n;
      else if (k === "recentDays") cfg.recentDays = n;
      else {
        const [a, b] = k.split(".");
        cfg[a][b] = k === "newExpert.every" && n === 1 ? 2 : n; // 1명마다 1자리는 모두 새 선생님이 되어 쓰지 않는다
      }
    }
    const focus = `[data-rk="${k}"]`;
    paint();
    el.querySelector(focus)?.focus({ preventScroll: true });
  };
  el.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if ("del" in d) {
      const [v] = cfg.vars.splice(Number(d.del), 1);
      paint();
      toast(`${VARS[v.key]?.[0] ?? v.key} 변수를 뺐어요`);
    } else if ("add" in d) {
      const left = Object.keys(VARS).filter((k) => !cfg.vars.some((v) => v.key === k));
      if (!left.length) return toast("넣을 수 있는 변수를 모두 쓰고 있어요");
      const v = await confirmDialog({
        title: "변수 추가",
        body: "서버가 이미 모으고 있는 기록 중에서 골라요. 0점으로 들어가니 점수를 나눠 주세요.<br>목록에 없는 변수는 계산식이 필요해 개발자가 먼저 만들어야 해요.",
        fields: [{ key: "key", label: "변수", type: "select", value: left[0], options: left.map((k) => [k, `${VARS[k][0]} — ${VARS[k][1]}`]) }],
        ok: "추가",
      });
      if (!v) return;
      cfg.vars.push({ key: v.key, weight: 0, ...(VARS[v.key][3] ? { cap: VARS[v.key][3] } : {}) });
      paint();
    } else if ("fit" in d) {
      const sum = total();
      cfg.vars.forEach((v) => (v.weight = Math.round((v.weight * 100) / sum)));
      cfg.vars.reduce((a, v) => (v.weight > a.weight ? v : a)).weight += 100 - total();
      paint();
    } else if ("def" in d) {
      cfg = copy(defaults);
      paint();
      toast(missing ? "처음 값으로 돌렸어요" : "처음 값을 불러왔어요. 저장해야 반영돼요");
    } else if ("undo" in d) {
      cfg = copy(saved);
      paint();
    } else if ("old" in d) {
      cfg = copy(history[Number(d.old)].config);
      paint();
      toast("그때 값을 불러왔어요. 저장해야 반영돼요");
    } else if ("save" in d) {
      const v = await confirmDialog({ title: "인기 순서 저장", body: `<b>${esc(summary(cfg))}</b><br>저장하면 모든 악기를 바로 다시 계산해 학생 화면에 반영해요.`, fields: [{ key: "reason", label: "바꾼 까닭", required: true, placeholder: "예: 하트 수를 더 크게 반영" }], ok: "저장" });
      if (!v) return;
      await busy(b, async () => {
        read(await api.saveRanking(cfg, v.reason.trim()));
        toast("저장하고 순서를 다시 계산했어요");
        paint();
      });
    }
  };
}
