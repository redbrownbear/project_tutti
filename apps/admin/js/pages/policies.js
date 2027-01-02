// 정책(어드민 v8) — 구분별 표. 아직 정하지 않은 값(마감 · 기한 · 가격 범위 · 보관 기간)과 수수료. 비워 두면 그 기능은 '정책 없음'으로 동작한다.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { logDetail } from "../audit.js";
import { busy, confirmDialog, html, raw, state, toast, view, won } from "../shared/ui.js";
import { fillCounts, kstToday, link, onTabs, tabsHtml } from "./kit.js";

const KIND = { crit: "코멘트", lesson: "1:1 레슨", note: "악보마켓" };
// 숫자 하나가 아닌 값의 입력 칸
const OBJ = {
  feedback_rating: [["max", "최고 점수"], ["step", "단위"]],
  note_price_range: [["min", "최저(원)"], ["max", "최고(원)"]],
  service_price_range: [["min", "최저(원)"], ["max", "최고(원)"]],
  curation_new_expert: [["maxDays", "승인 후 며칠 안(일)"], ["maxComments", "누적 코멘트 몇 건 미만"]],
  note_preview_clear_ratio: [["4", "4마디 (0~1)"], ["6", "6마디 (0~1)"], ["8", "8마디 (0~1)"]],
  order_deadline_extension: [["maxCount", "주문당 횟수"], ["hours", "한 번에 몇 시간"]],
};
// 숫자 목록 칸(쉼표로 입력)
const LIST = new Set(["optionsKrw"]);
// 켬 · 끔 값
const BOOL = new Set(["text_alerts_enabled", "settlement_weekly", "trade_open", "bank_auto_transfer_enabled", "tax_rrn_open", "business_teacher_withholding", "customer_info_required", "payout_identity_required", "settlement_biz_doc_required", "settlement_bankbook_doc_required", "payout_account_open", "payment_test_mode", "lesson_room_test_mode", "lesson_recording_enabled", "face_blur_auto_enabled", "teacher_preregistration_open", "teacher_business_required", "career_edit_review", "self_settlement_enabled"]);
// 글자 값
const TEXT = new Set(["text_test_numbers"]);
// 날짜 · 시각 값(한국 시간으로 넣고 보여 준다, 서버에는 +09:00이 붙은 ISO로)
const TIME = new Set(["referral_event_starts_at", "referral_event_ends_at", "customer_info_from"]);
// 구분 · 화면 이름 · 설명(시안 어드민 v8). 여기 없는 새 정책은 서버가 준 이름 그대로 「그 밖」에 보인다.
const FEES = "수수료";
const GROUPS = ["금액", "코멘트", "정산", "악보마켓", "선생님 찾기", "선생님", "영상 · 파일", "레슨", "추천 보상", "운영 스위치", "그 밖"];
const META = {
  crit_included_minutes: ["금액", "기본가에 포함된 영상 길이", "넘으면 선생님이 정한 1분당 금액을 더해요", "분"],
  crit_price_unit_krw: ["금액", "코멘트 가격 단위", "가격은 선생님이 정하고, 이 단위로만 적을 수 있어요", "원"],
  service_price_range: ["금액", "코멘트 · 레슨 가격 범위", "범위를 벗어나면 상품을 올릴 수 없어요"],
  order_accept_hours: ["코멘트", "선생님 수락 기한", "결제한 때부터. 지나면 자동 취소 · 전액 환불. 수락 전에는 학생이 취소할 수 있어요", "시간"],
  order_feedback_deadline_hours: ["코멘트", "코멘트 도착 기한", "선생님이 수락한 때부터. 넘기면 자동 전액 환불 · 정산 없음", "시간"],
  material_fix_reply_days: ["코멘트", "자료 다시 올리기 기한", "비우면 학생이 올릴 때까지 기한 없이 기다리고 운영팀이 직접 정리해요. 값을 넣으면 그 일수 뒤 코멘트 없이 자동 정산돼요", "일"],
  order_deadline_extension: ["코멘트", "마감 미루기", "선생님이 미루면 학생에게 알림이 가요"],
  order_auto_confirm_days: ["코멘트", "자동 확정", "코멘트가 도착한 뒤. 보완 요청 · 운영팀 확인 중에는 멈춰요", "일"],
  comment_fix_request_max: ["코멘트", "학생 보완 요청 횟수", "주문 한 건에", "번"],
  comment_fix_request_days: ["코멘트", "보완 요청 가능 기한", "코멘트가 도착한 뒤", "일"],
  comment_fix_reply_days: ["코멘트", "보완 요청 답 기한", "답이 없거나 학생이 동의하지 않으면 운영팀 확인 중으로 넘어가요", "일"],
  order_followup_days: ["코멘트", "추가 질문 기한", "코멘트가 도착한 뒤", "일"],
  feedback_rating: ["코멘트", "점수 만점 · 단위", "학생이 신청할 때 고른 경우에만 선생님이 매겨요"],
  feedback_headline_max_chars: ["코멘트", "한마디 글자 수", "", "자"],
  crit_upload_before_pay: ["코멘트", "영상 먼저 올리고 결제", "끄면 결제 뒤에 영상을 올리고, 길이 추가 금액이 없어요"],
  settlement_payout_day: ["정산", "정산 지급일(달 정산)", "전월 1일~말일 확정분을 다음 달 이 날에 지급. 주 1회 정산을 켜면 쓰지 않아요", "일"],
  settlement_weekly: ["정산", "주 1회 정산", "켜고 아래 두 요일을 모두 넣으면 한 주 확정분을 다음 주에 지급해요. 끄면 달 정산. 바꾼 뒤 확정되는 정산부터 적용"],
  settlement_week_start: ["정산", "주 정산: 한 주가 시작하는 요일", "1 월 · 2 화 · 3 수 · 4 목 · 5 금 · 6 토 · 7 일. 이 요일부터 7일이 한 묶음", "(1~7)"],
  settlement_week_payday: ["정산", "주 정산: 지급 요일", "1 월 ~ 7 일. 한 주가 끝난 다음 주의 이 요일에 지급", "(1~7)"],
  payout_account_open: ["정산", "정산 계좌 등록 받기", "계좌 · 세무 정보. 새 처리방침 시행 뒤에 켜요"],
  self_settlement_enabled: ["정산", "자체 정산 사용", "회사 계좌에서 직접 이체 · 원천징수"],
  bank_auto_transfer_enabled: ["정산", "자동 송금", "지급을 승인하면 회사 계좌에서 바로 이체. 송금 업체 연결 뒤에 켜요"],
  tax_rrn_open: ["정산", "주민등록번호 받기", "사업자가 없는 선생님. 세무사 확인 · 처리방침 시행 뒤에 켜요"],
  business_teacher_withholding: ["정산", "사업자 선생님도 원천징수", "정하지 않으면 사업자 선생님 지급은 만들지 않아요. 세무사 확인"],
  payout_identity_required: ["정산", "계좌 등록 전 본인인증(PASS)", "켜면 본인인증을 한 뒤에만 정산 계좌를 등록 · 변경할 수 있고, 예금주(사업자는 대표자)가 인증한 이름과 같아야 해요. 인증 업체를 연결한 뒤에 켜요"],
  settlement_biz_doc_required: ["정산", "사업자등록증 확인 뒤에만 지급", "켜면 사업자 선생님은 사업자등록증을 확인받아야 지급이 만들어져요"],
  settlement_bankbook_doc_required: ["정산", "통장 사본 확인 뒤에만 지급", "켜면 개인 · 사업자 모두 통장 사본을 확인받아야 지급이 만들어져요"],
  tax_business_code: ["정산", "간이지급명세서 업종코드", "6자리 숫자. 세무사 확인"],
  rrn_retention_years: ["정산", "주민등록번호 보관", "그만둔 선생님의 마지막 지급분 신고 뒤부터", "년"],
  note_preview_clear_ratio: ["악보마켓", "맛보기로 보이는 만큼", "맛보기 구절마다 첫 쪽을 위에서 이만큼 선명하게 보이고 나머지는 모자이크로 가려요"],
  note_price_range: ["악보마켓", "악보 가격 범위", "선생님이 곡마다 정해요. 범위를 벗어나면 올릴 수 없어요"],
  note_price_unit_krw: ["악보마켓", "악보 가격 단위", "코멘트 노트 · 편곡 · 작곡", "원"],
  market_hot_count: ["악보마켓", "HOT 표시", "탭마다 많이 팔린 순위 (악보가 적은 탭은 절반까지)", "개"],
  market_new_days: ["악보마켓", "NEW 표시", "판매를 시작한 뒤", "일"],
  curation_loved_min_reviews: ["선생님 찾기", "후기가 많은 선생님 기준", "앱 홈 줄에 쓰여요", "개 이상"],
  curation_new_expert: ["선생님 찾기", "새로 합류한 선생님 기준", "앱 홈 줄에 쓰여요"],
  expert_no_response_warn_count: ["선생님", "무응답 경고", "수락 · 도착 기한을 넘긴 누적 횟수", "번"],
  expert_no_response_pause_count: ["선생님", "무응답 휴면", "이 횟수가 되면 새 신청을 멈춰요", "번"],
  teacher_preregistration_open: ["선생님", "사전 등록 받는 중", "출시 전. 심사 신청 때 사전 등록으로 표시"],
  teacher_business_required: ["선생님", "사업자등록증 필수", "심사 신청 · 승인 때 확인"],
  career_edit_review: ["선생님", "고친 학력 · 경력 확인", "켜면 승인된 선생님이 고친 내용은 경력 서류 확인에서 확인한 뒤 학생 화면에 보여요"],
  file_retention_days: ["영상 · 파일", "제출 파일 보관", "", "일"],
  voice_feedback_retention_days: ["영상 · 파일", "음성 코멘트 보관", "", "일"],
  feedback_page_retention_days: ["영상 · 파일", "코멘트 노트 보관", "", "일"],
  media_max_duration_sec: ["영상 · 파일", "영상 · 녹음 최대 길이", "", "초"],
  media_download_limit: ["영상 · 파일", "원본 영상 내려받기 횟수", "파일 · 사람마다. 재생은 세지 않아요", "번"],
  video_compress_max_short_px: ["영상 · 파일", "올린 영상 자동 압축", "짧은 변 최대 화소. 비우면 압축하지 않아요", "px"],
  face_blur_auto_enabled: ["영상 · 파일", "얼굴 자동 가리기", "끄면 학생이 직접 가린 영상을 올려요"],
  referral_reward_pct: ["추천 보상", "추천 보상 비율", "추천받은 선생님의 결제 금액에서 추천한 분에게. 수수료 안에서만 줘요", "%"],
  referral_event_starts_at: ["추천 보상", "추천 이벤트 시작", "이 시각 이후 결제된 주문부터 보상해요"],
  referral_event_ends_at: ["추천 보상", "추천 이벤트 끝", "이 시각 전 결제까지 모두 같이 끝나요. 비우면 계속해요"],
  text_alerts_enabled: ["운영 스위치", "알림톡 · 문자 자동 발송", "솔라피 키를 넣은 뒤에 켜요. 문구 · 템플릿은 「알림톡 · 문자」 메뉴"],
  text_test_numbers: ["운영 스위치", "알림톡 · 문자 시험 번호", "개발 환경은 여기 적은 휴대폰 번호로만 보내요. 여러 개는 쉼표로 나눠요"],
  customer_info_required: ["운영 스위치", "고객정보가 있어야 신청 · 구매", "켜면 생년월일 · 연락처를 적은 회원만 코멘트 신청 · 악보 구매를 할 수 있어요. 가입 때는 나중에 하기로 미룰 수 있어요"],
  customer_info_from: ["운영 스위치", "고객정보를 받기 시작하는 때", "처리방침 시행일이에요. 그 전에는 생년월일 · 연락처 · 영어 이름 · 닉네임 · 배우고 싶은 음악을 묻지 않아요"],
  trade_open: ["운영 스위치", "거래 열기", "주문 · 악보 구매 · 결제. PG 연결 뒤에 켜요"],
  payment_test_mode: ["운영 스위치", "테스트 결제", "결제창 없이 결제 완료. 출시 전에 꺼요"],
  lesson_room_test_mode: ["운영 스위치", "화상 레슨 테스트", "신청하면 결제 없이 바로 입장. 출시 전에 꺼요"],
};
const metaOf = (s) => META[s.key] ?? [s.key.startsWith("lesson_") ? "레슨" : s.key.startsWith("referral_") ? "추천 보상" : "그 밖", s.label, ""];
/** 작업 기록에 쓰는 정책 이름 · 값(글자만) */
export const policyName = (key) => META[key]?.[1] ?? key;
export const policyValue = (key, v) => String(valueText(key, v) ?? "").replace(/<[^>]*>/g, "");
const sameValue = (a, b) => (a && b && typeof a === "object" && typeof b === "object" ? Object.keys({ ...a, ...b }).every((k) => sameValue(a[k], b[k])) : (a ?? null) === (b ?? null));
const kstInput = (iso) => (iso ? new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 16) : "");

function valueText(key, v) {
  if (v == null && key === "material_fix_reply_days") return "기한 없음(계속 기다림)";
  if (v == null) return html`<span class="cnt">${key === "lesson_recording_enabled" ? "정하지 않음(켬)" : "정하지 않음"}</span>`;
  if (key === "feedback_rating") return `${v.max}점 만점 · ${v.step}점 단위`;
  if (key === "note_price_range" || key === "service_price_range") return `${won(v.min)} ~ ${won(v.max)}`;
  if (key === "curation_new_expert") return `승인 후 ${v.maxDays}일 안 또는 누적 코멘트 ${v.maxComments}건 미만`;
  if (key === "order_deadline_extension") return `${v.maxCount}번 · ${v.hours}시간씩`;
  if (TIME.has(key)) return `${dateText(v, true)} (한국 시간)`;
  if (key === "note_preview_clear_ratio") return Object.entries(v).map(([k, n]) => `${k}마디 ${Math.round(n * 100)}%`).join(" · ");
  if (typeof v === "boolean") return v ? "켬" : "끔";
  if (typeof v === "object") return JSON.stringify(v);
  const unit = META[key]?.[3] ?? "";
  if (unit === "시간" && v >= 24 && v % 24 === 0) return html`${v / 24}일 <small>${v}시간</small>`;
  if (unit === "초" && v >= 60 && v % 60 === 0) return html`${v / 60}분 <small>${v}초</small>`;
  if (key === "settlement_payout_day") return `다음 달 ${v}일`;
  if (key === "settlement_week_start" || key === "settlement_week_payday") return `${"월화수목금토일"[v - 1] ?? v}요일`;
  return `${unit === "원" ? Number(v).toLocaleString("ko-KR") : v}${unit}`;
}

export async function policiesPage(el, { query }) {
  // 탭: 전체 · 수수료 · 구분마다 하나(시안 어드민 v8 12.27). 주소의 tab이 구분 이름이다
  const tab = query.tab === FEES || GROUPS.includes(query.tab) ? query.tab : "";
  el.innerHTML = String(html`${tabsHtml([["", "전체"], [FEES, FEES], ...GROUPS.map((g) => [g, g])], tab)}
    <div${tab === FEES ? raw(" hidden") : ""} id="settings"></div><div class="card"${!tab || tab === FEES ? "" : raw(" hidden")}><h3>수수료</h3><div id="fees"></div></div>
    <div class="card"><h3>변경 이력 <a href="#/operators?tab=logs&action=setting">전체 보기 →</a></h3><div class="lis" id="hist"></div></div>`);
  onTabs(el, (k) => (location.hash = link("/policies", { tab: k })));
  const sEl = el.querySelector("#settings");
  const fEl = el.querySelector("#fees");
  let settings = [];
  const drawSettings = () =>
    view(sEl, () => api.policies(), (r) => {
      settings = [...r.settings].sort((a, b) => GROUPS.indexOf(metaOf(a)[0]) - GROUPS.indexOf(metaOf(b)[0]));
      drawHistory();
      fillCounts(el, { "": settings.length, ...Object.fromEntries(GROUPS.map((g) => [g, settings.filter((x) => metaOf(x)[0] === g).length])) });
      const shown = tab && tab !== FEES ? settings.filter((x) => metaOf(x)[0] === tab) : settings;
      if (!shown.length) return state.empty("이 구분에는 정책이 없어요");
      return html`<div class="tw"><table class="t"><colgroup><col style="width:104px"><col style="width:26%"><col style="width:21%"><col><col style="width:100px"><col style="width:100px"></colgroup>
        <thead><tr><th>구분</th><th>항목</th><th>지금 값</th><th>설명</th><th>바뀐 날</th><th></th></tr></thead>
        <tbody>${shown.map((s) => {
          const [g, n, d] = metaOf(s);
          return html`<tr><td><small>${g}</small></td><td class="wr" title="${s.label}"><b>${n}</b></td><td class="wr"><b>${valueText(s.key, s.value)}</b></td><td class="wr">${d}</td><td>${dateText(s.updatedAt)}</td><td class="num"><button type="button" class="btn tx" data-key="${s.key}">수정 ›</button></td></tr>`;
        })}</tbody></table></div>`;
    });
  const drawHistory = () =>
    api.auditLogs({ action: "setting.update" }).then(({ logs }) => {
      const box = el.querySelector("#hist");
      if (!box) return;
      const mine = tab && tab !== FEES ? logs.filter((l) => settings.some((x) => x.key === (l.detail?.key ?? l.targetId) && metaOf(x)[0] === tab)) : logs;
      const nameOf = (l) => {
        const s = settings.find((x) => x.key === (l.detail?.key ?? l.targetId));
        return s ? metaOf(s)[1] : l.targetId ?? "정책";
      };
      box.innerHTML = String(mine.length ? html`${mine.slice(0, 8).map((l) => html`<div class="li"><small>${dateText(l.createdAt, true)}</small><span class="gr"><b>${nameOf(l)}</b> ${logDetail(l)}</span><small>${l.actor ?? (l.actorId ? `회원 ${l.actorId.slice(0, 8)}` : "시스템")}</small></div>`)}` : html`<div class="li"><span class="cnt">아직 바꾼 적이 없어요</span></div>`);
    }, () => {});
  const drawFees = () =>
    view(fEl, () => api.feePolicies(), ({ policies }) => (fillCounts(el, { [FEES]: policies.length }),
      html`<div class="bar"><span class="cnt">수수료는 학생이 <b>결제한 때</b>의 값을 써요. 적용 시작일 전에 결제한 주문은 나중에 확정돼도 이전 수수료예요. 이미 만든 정산은 바뀌지 않아요.</span><span class="sp"></span><button type="button" class="btn p" id="addFee">수수료 추가</button></div>
        ${policies.length
          ? html`<div class="tw"><table class="t"><thead><tr><th>상품</th><th class="num">1건 고정</th><th class="num">비율</th><th>적용 시작</th><th>적용 끝</th><th>변경 사유</th></tr></thead>
            <tbody>${policies.map((f) => html`<tr><td>${f.productType ? KIND[f.productType] ?? f.productType : "전체(기본)"}</td><td class="num">${won(f.fixedKrw)}</td><td class="num">${f.rateBp / 100}%</td><td>${stampText(f.effectiveFrom)}</td><td>${Date.parse(f.effectiveFrom) > Date.now() ? html`<span class="chip a">예정</span>` : f.effectiveTo ? html`${Date.parse(f.effectiveTo) > Date.now() ? html`<span class="chip g">적용 중</span> ` : ""}${dateText(f.effectiveTo, true)}` : html`<span class="chip g">적용 중</span>`}</td><td class="wr">${f.note ?? ""}</td></tr>`)}</tbody></table></div>`
          : state.empty("수수료 정책이 없어요")}`),
    );
  await Promise.all([drawSettings(), drawFees()]);

  sEl.onclick = async (e) => {
    const b = e.target.closest("[data-key]");
    const s = b && settings.find((x) => x.key === b.dataset.key);
    if (!s) return;
    const parts = OBJ[s.key];
    // 칸을 나눌 줄 모르는 묶음 값은 빈 칸으로 열려 지워지지 않게 막는다
    if (!parts && s.value && typeof s.value === "object") return toast("이 값은 아직 화면에서 고칠 수 없어요. 개발 담당에게 말해 주세요");
    // 켬 · 끔 값은 목록에 없어도 지금 값이 true/false면 스위치로 연다(QA M-8: 빈 숫자 칸으로 열리던 것)
    const bool = BOOL.has(s.key) || typeof s.value === "boolean";
    const time = TIME.has(s.key);
    const fields = time
      ? [{ key: "v", label: `${s.label} · 한국 시간`, type: "datetime-local", value: kstInput(s.value) }]
      : bool
      ? [{ key: "v", label: s.label, type: "select", value: s.value == null ? "" : String(s.value), options: [["", "정하지 않음"], ["true", "켬"], ["false", "끔"]] }]
      : parts
        ? parts.map(([k, label]) => (LIST.has(k) ? { key: k, label, value: (s.value?.[k] ?? []).join(", ") } : { key: k, label, type: "number", value: s.value?.[k] ?? "" }))
        : [{ key: "v", label: s.label, ...(TEXT.has(s.key) ? {} : { type: "number" }), value: s.value ?? "" }];
    // 창 안에서 값을 확인하고 저장한다(틀려도 적은 값이 남는다)
    const toValue = ({ reason, ...v }) => {
      if (bool) return { value: v.v === "" ? null : v.v === "true" };
      if (TEXT.has(s.key)) return { value: String(v.v ?? "").trim() || null };
      if (time) return v.v ? { value: `${v.v.length === 16 ? `${v.v}:00` : v.v}+09:00` } : { value: null };
      const x = { ...v };
      for (const k of Object.keys(x)) {
        if (!LIST.has(k)) continue;
        const list = String(x[k] ?? "").split(/[,\s]+/).filter(Boolean).map((t) => Number(t.replace(/원$/, "")));
        if (list.some((n) => !Number.isFinite(n))) return { error: "숫자만 쉼표로 나눠 적어 주세요. 예: 20000, 30000" };
        x[k] = list.length ? list : null;
      }
      const vals = Object.values(x);
      if (vals.some((n) => typeof n === "number" && !Number.isFinite(n))) return { error: "숫자만 적어 주세요." };
      const empty = vals.every((n) => n == null);
      if (!empty && parts && parts.some(([k]) => x[k] == null)) return { error: "모든 칸을 채워 주세요. 모두 비우면 '정하지 않음'이 돼요." };
      return { value: empty ? null : parts ? Object.fromEntries(parts.map(([k]) => [k, x[k]])) : x.v };
    };
    let saved = false;
    const v = await confirmDialog({
      title: metaOf(s)[1],
      body: bool ? "켬 · 끔 · 정하지 않음 중에서 골라요." : time ? "추천 이벤트는 시작 · 끝이 모두 있어야 켜져요. 비우고 저장하면 '정하지 않음'(이벤트 꺼짐)으로 돌아가요." : "이미 만들어진 주문의 가격 · 수수료 · 마감은 바뀌지 않아요. 칸을 모두 비우고 저장하면 '정하지 않음'으로 돌아가요.",
      fields: [...fields, { key: "reason", label: "변경 사유(변경 이력에 남아요)", type: "textarea", required: true }],
      ok: "저장",
      validate: async (raw) => {
        const r = toValue(raw);
        if (r.error) return r.error;
        if (sameValue(r.value, s.value)) return null; // 그대로면 저장하지 않음
        if (raw.reason.trim().length > 500) return "변경 사유는 500자까지 적을 수 있어요.";
        await api.updatePolicy(s.key, r.value, raw.reason.trim());
        saved = true;
        return null;
      },
    });
    if (!v || !saved) return;
    toast("저장했어요");
    drawSettings();
  };

  fEl.onclick = async (e) => {
    const b = e.target.closest("#addFee");
    if (!b) return;
    const today = kstToday().date;
    const v = await confirmDialog({
      title: "수수료 추가",
      body: "같은 상품의 지금 수수료는 적용 시작일에 끝나고 이 값으로 바뀌어요. 이미 예정해 둔 수수료가 있으면 이 값으로 바꿔요. 시작일 뒤에 결제하는 주문부터 적용돼요.",
      fields: [
        { key: "productType", label: "상품", type: "select", value: "crit", options: [["crit", "코멘트"], ["lesson", "1:1 레슨"], ["note", "악보마켓"], ["", "전체(기본)"]] },
        { key: "fixedKrw", label: "고정 금액(원) · 없으면 0", type: "number", required: true, value: "" },
        { key: "rate", label: "비율(%) · 없으면 0", type: "number", required: true, value: "" },
        { key: "startsOn", label: "적용 시작일(오늘 이후 날짜)", type: "date", required: true, value: today },
        { key: "note", label: "변경 사유", type: "textarea", required: true },
      ],
      ok: "추가",
      validate: (x) => (x.startsOn < today ? "적용 시작일은 오늘이나 그 뒤 날짜로 골라 주세요." : null),
    });
    if (!v) return;
    // 저장 전에 지금 값과 새 값을 나란히 보여 준다. 0은 따로 한 번 더 알린다
    const feeText = (f) => (f ? `${won(f.fixedKrw)} + ${f.rateBp / 100}%` : "없음");
    const next = { fixedKrw: Math.round(v.fixedKrw), rateBp: Math.round(v.rate * 100) };
    const zero = next.fixedKrw === 0 && next.rateBp === 0;
    const now = (await api.feePolicies()).policies.find((f) => (f.productType ?? "") === v.productType && Date.parse(f.effectiveFrom) <= Date.now() && (!f.effectiveTo || Date.parse(f.effectiveTo) > Date.now()));
    const sure = await confirmDialog({
      title: "이대로 바꿀까요?",
      body: `${v.productType ? KIND[v.productType] : "전체(기본)"} 수수료 · 지금 ${feeText(now)} → 새 값 ${feeText(next)} · ${v.startsOn}부터${zero ? ". 수수료를 전혀 받지 않는 값이에요. 맞는지 꼭 확인해 주세요." : ""}`,
      ok: zero ? "수수료 0으로 저장" : "저장",
      danger: zero,
    });
    if (!sure) return;
    await busy(b, async () => {
      await api.createFeePolicy({
        productType: v.productType || null,
        ...next,
        ...(zero ? { confirmZero: true } : {}),
        startsOn: v.startsOn,
        note: v.note.trim(),
      });
      toast("수수료를 추가했어요");
      drawFees();
    });
  };
}
