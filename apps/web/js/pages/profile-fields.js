// 선생님 내 정보(웹 v4 #29): 수업 목표 · 수업하는 나이 · 대면 지역 · 커리큘럼 · 취미 카드(취미 코멘트 가격).
// 값 검사(나이 1개 이상 · 글자 수 · 가격 선택지)는 서버가 다시 한다.
import { api } from "../api.js";
import { busy, confirmDialog, html, raw, toast, view, won } from "../shared/ui.js";

export const GOALS = [["major", "전공 레슨", "입시 · 콩쿠르 · 연주회 준비"], ["hobby", "취미", "취미로 배우는 분"]];
const AGES = [["kid", "유치원 · 미취학"], ["ele", "초등학생"], ["teen", "중 · 고등학생"], ["adult", "성인"]];
const HOBBY_ITEMS = [["years", "취미 레슨 경력"], ["songs", "다뤄 주는 곡"], ["time", "수업 시간"], ["reviewWords", "후기에서 많이 나온 말"]];
const SIDO = ["서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시", "대전광역시", "울산광역시", "세종특별자치시", "경기도", "강원특별자치도", "충청북도", "충청남도", "전북특별자치도", "전라남도", "경상북도", "경상남도", "제주특별자치도"];

const sel = (on) => (on ? raw(" selected") : "");
const chk = (on) => (on ? raw(" checked") : "");

export function renderProfileFields(box) {
  const draw = () =>
    view(box, () => api.myExpertProfile(), ({ profile: p, hobbyPricePolicy: hp }) => {
      const c = p.curriculum ?? { title: "", description: "", steps: [] };
      const h = p.hobbyCard ?? { message: "", show: ["songs", "time"] };
      const steps = (c.steps ?? []).map((x) => `${x.period} | ${x.content}`).join("\n");
      return html`
        <h4 style="margin:0 0 8px">수업 목표</h4>
        <div class="chips">${GOALS.map(([k, n, sub]) => html`<label class="chip" title="${sub}"><input type="checkbox" name="goal" value="${k}"${chk(p.lessonGoals.includes(k))}> ${n}</label>`)}</div>
        <p class="note" style="margin:4px 0 0">전공 레슨은 입시 · 콩쿠르 · 연주회 준비를 함께 뜻해요.</p>

        <h4 style="margin:22px 0 8px">수업하는 나이 <small class="note">한 가지 이상</small></h4>
        <div class="chips">${AGES.map(([k, n]) => html`<label class="chip"><input type="checkbox" name="age" value="${k}"${chk(p.teachAges.includes(k))}> ${n}</label>`)}</div>

        <h4 style="margin:22px 0 8px">대면 레슨 지역</h4>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="inp" id="sido" style="width:auto"><option value="">대면 레슨 안 함 · 지역 안 정함</option>${SIDO.map((s) => html`<option${sel(p.offlineRegion?.sido === s)}>${s}</option>`)}</select>
          <input class="inp" id="sigungu" maxlength="20" placeholder="구 · 시 · 군 (예: 서초구)" value="${p.offlineRegion?.sigungu ?? ""}" style="width:auto;flex:1;min-width:140px"></div>

        <h4 style="margin:22px 0 8px">커리큘럼 · 진행 방식 <small class="note">선택 · 비워 두면 프로필에 안 보여요</small></h4>
        <label class="lab">과정 이름</label><input class="inp" id="cTitle" maxlength="100" placeholder="예: 콩쿠르 준비 8주 과정" value="${c.title}">
        <label class="lab">진행 설명</label><textarea class="inp" id="cDesc" maxlength="1000">${c.description ?? ""}</textarea>
        <label class="lab">단계 <small class="note">한 줄에 하나, "기간 | 하는 것" · 8개까지</small></label><textarea class="inp" id="cSteps" placeholder="1–2주 | 곡 분석 · 해석 방향 잡기">${steps}</textarea>

        <h4 style="margin:22px 0 8px">취미 카드 <small class="note">취미 목표를 고르면 프로필에 보여요</small></h4>
        <label class="lab">한마디(40자)</label><input class="inp" id="hMsg" maxlength="40" value="${h.message ?? ""}">
        <label class="lab">카드에 보일 항목 두 개</label>
        <div class="row" style="gap:8px">${[0, 1].map((i) => html`<select class="inp" id="hShow${i}" style="width:auto">${HOBBY_ITEMS.map(([k, n]) => html`<option value="${k}"${sel(h.show?.[i] === k)}>${n}</option>`)}</select>`)}</div>
        <label class="lab">취미 레슨 경력</label><input class="inp" id="hYears" maxlength="40" placeholder="예: 성인 취미 레슨 7년" value="${h.years ?? ""}">
        <label class="lab">다뤄 주는 곡</label><input class="inp" id="hSongs" maxlength="100" placeholder="예: 지브리 OST · 쇼팽 녹턴" value="${h.songs ?? ""}">
        <label class="lab">수업 시간</label><input class="inp" id="hTime" maxlength="40" placeholder="예: 평일 저녁 · 주말" value="${h.time ?? ""}">
        ${hp
          ? html`<label class="lab">취미 코멘트 가격</label><select class="inp" id="hPrice"><option value="">정하지 않음(기본 코멘트의 ${Math.round(hp.ratio * 100)}% · 최저 ${won(hp.minKrw)})</option>${hp.optionsKrw.map((v) => html`<option value="${v}"${sel(p.hobbyPriceKrw === v)}>${won(v)}</option>`)}</select>`
          : ""}
        <p class="row" style="margin-top:16px;justify-content:flex-end;gap:8px"><button type="button" class="b" data-clear-cur>커리큘럼 비우기</button><button type="button" class="b dk" data-save-fields>저장</button></p>`;
    });
  draw();
  box.addEventListener("click", async (e) => {
    const save = e.target.closest("[data-save-fields]");
    const clear = e.target.closest("[data-clear-cur]");
    if (clear) {
      if (!(await confirmDialog({ title: "커리큘럼을 비울까요?", body: "적어 둔 커리큘럼이 모두 지워져요.", ok: "비우기", danger: true }))) return;
      return busy(clear, async () => {
        await api.updateExpertProfile({ curriculum: null });
        toast("커리큘럼을 비웠어요");
        draw();
      });
    }
    if (!save) return;
    const v = (id) => box.querySelector(id)?.value.trim() ?? "";
    const checked = (name) => [...box.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
    const ages = checked("age");
    if (!ages.length) return toast("수업하는 나이를 한 가지는 골라 주세요.");
    const show = [v("#hShow0"), v("#hShow1")];
    if (show[0] === show[1]) return toast("취미 카드 항목은 서로 다른 두 개를 골라 주세요.");
    const stepLines = v("#cSteps").split("\n").map((l) => l.trim()).filter(Boolean);
    if (stepLines.length > 8) return toast("단계는 8개까지 적을 수 있어요.");
    const stepsArr = stepLines.map((l) => {
      const [period, ...rest] = l.split("|");
      return { period: period.trim().slice(0, 20), content: rest.join("|").trim().slice(0, 100) };
    });
    if (stepsArr.some((s) => !s.period || !s.content)) return toast('단계는 "기간 | 하는 것"으로 적어 주세요.');
    // 구 · 시 · 군만 적고 시 · 도를 안 고르면 저장되지 않으니 먼저 알린다(QA M-3)
    if (!v("#sido") && v("#sigungu")) return toast("대면 지역은 시 · 도를 먼저 골라 주세요.");
    const opt = (k, val) => (val ? { [k]: val } : {});
    const body = {
      lessonGoals: checked("goal"),
      teachAges: ages,
      offlineRegion: v("#sido") ? { sido: v("#sido"), ...opt("sigungu", v("#sigungu")) } : null,
      curriculum: v("#cTitle") ? { title: v("#cTitle"), ...opt("description", v("#cDesc")), steps: stepsArr } : null,
      hobbyCard: { show, ...opt("message", v("#hMsg")), ...opt("years", v("#hYears")), ...opt("songs", v("#hSongs")), ...opt("time", v("#hTime")) },
    };
    if (box.querySelector("#hPrice")) body.hobbyPriceKrw = v("#hPrice") ? Number(v("#hPrice")) : null;
    busy(save, async () => {
      await api.updateExpertProfile(body);
      toast("저장했어요");
      draw();
    });
  });
}
