// 선생님 내 정보(웹 v4 #29): 대면 지역(수업 목표 · 나이는 앱 v14 항목으로 옮김, profile-v14.js) · 커리큘럼 · 취미 카드(취미 코멘트 가격).
// 값 검사(나이 1개 이상 · 글자 수 · 가격 선택지)는 서버가 다시 한다.
import { api } from "../api.js";
import { t as tr } from "../shared/i18n.js";
import { busy, confirmDialog, html, raw, toast, view, won } from "../shared/ui.js";

const HOBBY_ITEMS = [["years", tr("profile_fields.001")], ["songs", tr("profile_fields.002")], ["time", tr("profile_fields.003")], ["reviewWords", tr("profile_fields.004")]];
// 시 · 도 값은 서버에 한국어 그대로 저장한다. 화면 글자만 문구 키 region.<지역>으로 바꾼다
const SIDO = ["서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시", "대전광역시", "울산광역시", "세종특별자치시", "경기도", "강원특별자치도", "충청북도", "충청남도", "전북특별자치도", "전라남도", "경상북도", "경상남도", "제주특별자치도"];
const SIDO_KEYS = ["seoul", "busan", "daegu", "incheon", "gwangju", "daejeon", "ulsan", "sejong", "gyeonggi", "gangwon", "chungbuk", "chungnam", "jeonbuk", "jeonnam", "gyeongbuk", "gyeongnam", "jeju"];

const sel = (on) => (on ? raw(" selected") : "");

export function renderProfileFields(box) {
  const draw = () =>
    view(box, () => api.myExpertProfile(), ({ profile: p, hobbyPricePolicy: hp }) => {
      const c = p.curriculum ?? { title: "", description: "", steps: [] };
      const h = p.hobbyCard ?? { message: "", show: ["songs", "time"] };
      const steps = (c.steps ?? []).map((x) => `${x.period} | ${x.content}`).join("\n");
      return html`
        <h4 style="margin:0 0 8px">${tr("profile_fields.024")}</h4>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="inp" id="sido" style="width:auto"><option value="">${tr("profile_fields.025")}</option>${SIDO.map((s, i) => html`<option value="${s}"${sel(p.offlineRegion?.sido === s)}>${tr(`region.${SIDO_KEYS[i]}`)}</option>`)}</select>
          <input class="inp" id="sigungu" maxlength="20" placeholder="${tr("profile_fields.026")}" value="${p.offlineRegion?.sigungu ?? ""}" style="width:auto;flex:1;min-width:140px"></div>

        <h4 style="margin:22px 0 8px">${tr("profile_fields.027")} <small class="note">${tr("profile_fields.028")}</small></h4>
        <label class="lab">${tr("profile_fields.029")}</label><input class="inp" id="cTitle" maxlength="100" placeholder="${tr("profile_fields.030")}" value="${c.title}">
        <label class="lab">${tr("profile_fields.031")}</label><textarea class="inp" id="cDesc" maxlength="1000">${c.description ?? ""}</textarea>
        <label class="lab">${tr("profile_fields.032")} <small class="note">${tr("profile_fields.033")} "${tr("profile_fields.034")}" ${tr("profile_fields.035")}</small></label><textarea class="inp" id="cSteps" placeholder="${tr("profile_fields.036")}">${steps}</textarea>

        <h4 style="margin:22px 0 8px">${tr("profile_fields.037")} <small class="note">${tr("profile_fields.038")}</small></h4>
        <label class="lab">${tr("profile_fields.039")}</label><input class="inp" id="hMsg" maxlength="40" value="${h.message ?? ""}">
        <label class="lab">${tr("profile_fields.040")}</label>
        <div class="row" style="gap:8px">${[0, 1].map((i) => html`<select class="inp" id="hShow${i}" style="width:auto">${HOBBY_ITEMS.map(([k, n]) => html`<option value="${k}"${sel(h.show?.[i] === k)}>${n}</option>`)}</select>`)}</div>
        <label class="lab">${tr("profile_fields.001")}</label><input class="inp" id="hYears" maxlength="40" placeholder="${tr("profile_fields.041")}" value="${h.years ?? ""}">
        <label class="lab">${tr("profile_fields.002")}</label><input class="inp" id="hSongs" maxlength="100" placeholder="${tr("profile_fields.042")}" value="${h.songs ?? ""}">
        <label class="lab">${tr("profile_fields.003")}</label><input class="inp" id="hTime" maxlength="40" placeholder="${tr("profile_fields.043")}" value="${h.time ?? ""}">
        ${hp
          ? html`<label class="lab">${tr("profile_fields.022")}</label><select class="inp" id="hPrice"><option value="">${tr("profile_fields.023", { ratio: Math.round(hp.ratio * 100), min: won(hp.minKrw) })}</option>${hp.optionsKrw.map((v) => html`<option value="${v}"${sel(p.hobbyPriceKrw === v)}>${won(v)}</option>`)}</select>`
          : ""}
        <p class="row" style="margin-top:16px;justify-content:flex-end;gap:8px"><button type="button" class="b" data-clear-cur>${tr("profile_fields.044")}</button><button type="button" class="b dk" data-save-fields>${tr("profile_fields.045")}</button></p>`;
    });
  draw();
  box.addEventListener("click", async (e) => {
    const save = e.target.closest("[data-save-fields]");
    const clear = e.target.closest("[data-clear-cur]");
    if (clear) {
      if (!(await confirmDialog({ title: tr("profile_fields.046"), body: tr("profile_fields.047"), ok: tr("profile_fields.048"), danger: true }))) return;
      return busy(clear, async () => {
        await api.updateExpertProfile({ curriculum: null });
        toast(tr("profile_fields.049"));
        draw();
      });
    }
    if (!save) return;
    const v = (id) => box.querySelector(id)?.value.trim() ?? "";
        const show = [v("#hShow0"), v("#hShow1")];
    if (show[0] === show[1]) return toast(tr("profile_fields.050"));
    const stepLines = v("#cSteps").split("\n").map((l) => l.trim()).filter(Boolean);
    if (stepLines.length > 8) return toast(tr("profile_fields.051"));
    const stepsArr = stepLines.map((l) => {
      const [period, ...rest] = l.split("|");
      return { period: period.trim().slice(0, 20), content: rest.join("|").trim().slice(0, 100) };
    });
    if (stepsArr.some((s) => !s.period || !s.content)) return toast(tr("profile_fields.052"));
    // 구 · 시 · 군만 적고 시 · 도를 안 고르면 저장되지 않으니 먼저 알린다(QA M-3)
    if (!v("#sido") && v("#sigungu")) return toast(tr("profile_fields.053"));
    const opt = (k, val) => (val ? { [k]: val } : {});
    const body = {
      offlineRegion: v("#sido") ? { sido: v("#sido"), ...opt("sigungu", v("#sigungu")) } : null,
      curriculum: v("#cTitle") ? { title: v("#cTitle"), ...opt("description", v("#cDesc")), steps: stepsArr } : null,
      hobbyCard: { show, ...opt("message", v("#hMsg")), ...opt("years", v("#hYears")), ...opt("songs", v("#hSongs")), ...opt("time", v("#hTime")) },
    };
    if (box.querySelector("#hPrice")) body.hobbyPriceKrw = v("#hPrice") ? Number(v("#hPrice")) : null;
    busy(save, async () => {
      await api.updateExpertProfile(body);
      toast(tr("profile_fields.054"));
      draw();
    });
  });
}
