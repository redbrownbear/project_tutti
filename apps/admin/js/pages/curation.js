// 선생님 찾기 · 큐레이션(어드민 v8) — 찾기 화면 구성 · 내 맞춤 필터(안내) · 선생님 기본 순서(악기마다 정해 저장) · 인기 순서(변수 · 점수).
import { api } from "../api.js";
import { GENRE } from "../labels.js";
import { busy, html, state, toast, view } from "../shared/ui.js";
import { fillCounts, link, onTabs, select, tabsHtml } from "./kit.js";
import { rankingTab } from "./ranking.js";

const SECTIONS = [
  ["①", "내 맞춤 선생님", "필터에 맞는 선생님", "나에게 맞는 순", "필터만 · 정렬 없음"],
  ["②", "인기 선생님", "고른 악기의 선생님 모두", "「인기 순서」에서 정한 점수 순 · 저장하기 전에는 최근 30일 신청 많은 순", "「모두 보기」에서 정렬"],
  ["③", "최근 등록한 선생님", "고른 악기의 선생님 · 최대 8명", "최신 등록 순", "없음"],
  ["검색했을 때", "검색 결과", "고른 악기의 모든 선생님에서", "선생님 기본 순서 (이 메뉴에서 정함)", "정렬: 인기 많은 순 · 후기 많은 순 · 최신 등록 순"],
];
const FILTERS = [
  ["목적", "전공 레슨 · 취미 초보 · 취미 심화", "가입 「레슨 대상」", "가입할 때 고른 값이 미리 골라짐"],
  ["단계", "완전 처음 · 기초는 있음", "가입 「특히 잘 가르치는 단계」", "취미 초보를 고를 때만 나옴"],
  ["음악 (실용음악 취미)", "악기마다 다른 음악 목록 · 직접 입력", "선생님 경력 · 입상 · 소개 글", "걸러내지 않고 경력이 맞는 선생님을 앞으로"],
  ["배우고 싶은 것 (실용음악 취미)", "악기마다 다른 목록 (예: 발성 · 고음)", "—", "걸러내지 않음"],
  ["최종 학위", "학사 · 석사 · 박사", "가입 「최종 학위」", "여러 개 고르면 하나라도 맞으면 나옴"],
  ["경력", "교수 · 음대 · 예고 출강 · 현역 연주자", "가입 「재직 · 출강」 「연주 활동」", "—"],
  ["나이대", "20대 · 30대 · 40대 · 50대 이상", "가입 「출생연도」", "—"],
  ["성별", "여성 · 남성", "가입 「성별」", "—"],
  ["코멘트 가격", "3만 원 이하 · 3만~5만 · 5만~10만 · 10만 원 이상", "승인 뒤 「상품 관리」 가격", "—"],
];
const QUESTIONS = [
  ["① 고객정보를 알려주세요", "생년월일 · 휴대폰 번호 · 이메일 / 보호자가 대신 가입하면 보호자 성명 · 만 14세 미만은 법정대리인 동의", "본인 확인 · 나이에 맞는 선생님 추천"],
  ["② 무엇을 배우고 싶어요?", "장르 → 악기", "맨 위 악기 고르기"],
  ["③ 어떤 코멘트가 필요해요?", "전공 레슨 · 취미 초보 · 취미 심화", "필터 「목적」"],
  ["④ 지금 어느 단계예요?", "취미 초보만 · 완전 처음 · 기초는 있음", "필터 「단계」"],
  ["어떤 음악을 배우고 싶어요? (실용음악 취미만)", "악기마다 다른 음악 목록 · 배우고 싶은 것", "필터 「음악」 「배우고 싶은 것」"],
];

const table = (head, rows, { strong = 0, cols = [] } = {}) => html`<div class="tw"><table class="t">${cols.length ? html`<colgroup>${cols.map((w) => html`<col${w ? html` style="width:${w}"` : ""}>`)}</colgroup>` : ""}<thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c, i) => html`<td class="wr">${i === strong ? html`<b>${c}</b>` : c}</td>`)}</tr>`)}</tbody></table></div>`;

export async function curationPage(el, { query }) {
  const tab = ["filters", "order", "ranking"].includes(query.tab) ? query.tab : "sections";
  el.innerHTML = String(html`${tabsHtml([["sections", "찾기 화면", SECTIONS.length], ["filters", "내 맞춤 필터", FILTERS.length], ["order", "선생님 기본 순서"], ["ranking", "인기 순서"]], tab)}<div id="body"></div>`);
  onTabs(el, (k) => (location.hash = link("/curation", { tab: k === "sections" ? "" : k })));
  const body = el.querySelector("#body");
  countOrdered(el);
  if (tab === "order") return orderTab(body, query.category);
  if (tab === "ranking") return rankingPage(body, query.category);
  body.innerHTML = String(tab === "sections"
    ? html`${table(["순서", "섹션", "보이는 선생님", "순서", "필터 · 정렬"], SECTIONS, { strong: 1, cols: ["120px", "18%", "20%", "24%"] })}`
    : html`${table(["필터", "고를 수 있는 값", "어디서 오는 값", "메모"], FILTERS, { cols: ["20%", "32%", "22%"] })}
        <div class="card" style="margin-top:16px"><h3>학생 가입 질문 <small>4개 · 첫 로그인 바로 뒤</small></h3><div>${table(["질문", "선택지", "쓰이는 곳"], QUESTIONS, { cols: ["22%", "44%"] })}</div></div>`);
}

/** 「선생님 기본 순서」 탭 개수 = 선생님이 있는 악기 수 */
const countOrdered = (el) =>
  api.categories().then(({ categories }) => fillCounts(el, { order: categories.filter((c) => c.parentId && c.isActive && c.isOpen && c.expertCount).length }), () => {});

/** 공개 중인 음악 악기 */
async function openInstruments() {
  const { categories } = await api.categories();
  const music = categories.find((c) => c.slug === "music");
  return categories.filter((c) => c.parentId && c.isActive && c.isOpen && (!music || c.parentId === music.id));
}

async function rankingPage(el, category) {
  let cats;
  try {
    cats = await openInstruments();
  } catch (e) {
    return void (el.innerHTML = String(state.error(e)));
  }
  if (!cats.length) return void (el.innerHTML = String(state.empty("열린 악기가 없어요")));
  return rankingTab(el, { cats, category });
}

/** 악기마다 선생님 순서. 옮기기는 화면에서만 바뀌고 「저장」을 눌러야 학생 화면에 반영된다 */
async function orderTab(el, categoryId) {
  let cats;
  try {
    cats = await openInstruments();
  } catch (e) {
    return void (el.innerHTML = String(state.error(e)));
  }
  if (!cats.length) return void (el.innerHTML = String(state.empty("열린 악기가 없어요")));
  const cur = cats.find((c) => c.id === categoryId) ?? cats.find((c) => c.expertCount) ?? cats[0];
  const genre = cur.genre ?? "";
  const genres = [...new Set(cats.map((c) => c.genre ?? ""))];
  el.innerHTML = String(html`<form class="bar">${genres.length > 1 ? select("genre", "장르", genres.map((g) => [g, GENRE[g] ?? "그 밖"]), genre) : ""}${select("category", "악기", cats.filter((c) => (c.genre ?? "") === genre).map((c) => [c.id, c.name]), cur.id)}</form><div id="ord"></div>`);
  el.querySelector("form").addEventListener("change", (e) => {
    const id = e.target.name === "genre" ? (cats.filter((c) => (c.genre ?? "") === e.target.value).sort((a, b) => b.expertCount - a.expertCount)[0]?.id) : e.target.value;
    location.hash = link("/curation", { tab: "order", category: id });
  });
  const box = el.querySelector("#ord");
  let rows = [];
  let saved = "";
  let fixed = false; // 저장해 둔 순서가 있는지
  const key = () => rows.map((r) => r.id).join();
  const read = (r) => {
    rows = r.experts ?? [];
    fixed = rows.some((x) => x.position != null);
    saved = key();
  };
  const body = () => {
    if (!rows.length) return state.empty(`${cur.name}에 공개된 선생님이 없어요`);
    const dirty = key() !== saved;
    return html`<div class="bar"><span class="cnt"><b>${cur.name}</b> ${rows.length}명 · ${fixed ? "정한 순서대로 보여요" : "아직 정하지 않아 최신 등록 순으로 보여요"}</span><span class="sp"></span>${fixed ? html`<button type="button" class="btn" data-reset>정한 순서 없애기</button>` : ""}<button type="button" class="btn" data-undo${dirty ? "" : html` disabled`}>되돌리기</button><button type="button" class="btn p" data-save${dirty || !fixed ? "" : html` disabled`}>저장</button></div>
      <div class="tw"><table class="t"><colgroup><col style="width:56px"><col><col style="width:80px"><col style="width:110px"><col style="width:190px"></colgroup><thead><tr><th>순서</th><th>선생님</th><th class="num">후기</th><th class="num">30일 신청</th><th></th></tr></thead>
        <tbody>${rows.map((x, i) => html`<tr><td><b>${i + 1}</b></td><td class="wr"><b>${x.displayName || "(이름 없음)"}</b>${x.careerLine ? html`<br><small>${x.careerLine}</small>` : ""}${fixed && x.position == null ? html` <span class="chip a">새 선생님</span>` : ""}</td><td class="num">${x.reviewCount ?? 0}</td><td class="num">${x.orders30d ?? 0}건</td>
          <td class="num"><button type="button" class="btn s" data-mv="top" data-i="${i}"${i ? "" : html` disabled`}>맨 위로</button> <button type="button" class="btn s" data-mv="-1" data-i="${i}" aria-label="위로"${i ? "" : html` disabled`}>↑</button> <button type="button" class="btn s" data-mv="1" data-i="${i}" aria-label="아래로"${i < rows.length - 1 ? "" : html` disabled`}>↓</button></td></tr>`)}</tbody></table></div>`;
  };
  await view(box, () => api.expertOrder(cur.id).catch((e) => (e?.status === 404 ? { missing: true } : Promise.reject(e))), (r) => {
    if (r.missing) return state.empty("아직 서버에 기본 순서 기능이 없어요", "서버를 최신으로 올리면 여기에서 순서를 정할 수 있어요.");
    read(r);
    return body();
  });
  const paint = () => (box.innerHTML = String(body()));
  box.onclick = async (e) => {
    const m = e.target.closest("[data-mv]");
    if (m) {
      const i = Number(m.dataset.i);
      const to = m.dataset.mv === "top" ? 0 : i + Number(m.dataset.mv);
      rows.splice(to, 0, ...rows.splice(i, 1));
      return paint();
    }
    if (e.target.closest("[data-undo]")) {
      const at = saved.split(",");
      rows.sort((a, b) => at.indexOf(a.id) - at.indexOf(b.id));
      return paint();
    }
    const b = e.target.closest("[data-save],[data-reset]");
    if (!b) return;
    const reset = "reset" in b.dataset;
    await busy(b, async () => {
      read(await api.saveExpertOrder(cur.id, reset ? [] : rows.map((r) => r.id)));
      toast(reset ? "최신 등록 순으로 돌렸어요" : "순서를 저장했어요");
      paint();
    });
  };
}
