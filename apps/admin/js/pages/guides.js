// 안내 화면(어드민 v8) — 선생님 가입 항목(가입 7단계 표) · 로그인 · 탈퇴(정책 요약과 탈퇴한 회원).
import { api } from "../api.js";
import { PROVIDER, ROLE } from "../labels.js";
import { dateText, html } from "../shared/ui.js";
import { orderNo } from "./kit.js";
import { pagedTable } from "./table.js";
import { openUser } from "./users.js";

// [단계, 항목, 필수 / 선택, 학생에게 보이는 곳, 필터 · 검색, 심사 때 확인 · 메모] — 웹 가입 화면(apps/web pages/ob-form.js)의 칸을 바꾸면 같이 고친다
const ITEMS = [
  ["1 기본 정보", "프로필 사진", "필수", "카드 · 악보마켓 · 프로필", "—", "얼굴이 보이는 정면 사진"],
  ["1 기본 정보", "이름", "필수", "모든 화면", "검색", "서류의 이름과 같아야 함"],
  ["1 기본 정보", "영문 표기", "선택", "프로필", "—", "—"],
  ["1 기본 정보", "성별", "필수", "보이지 않음", "필터 「성별」", "—"],
  ["1 기본 정보", "출생연도", "필수", "나이대만 (예: 40대)", "필터 「나이대」", "—"],
  ["1 기본 정보", "휴대폰 번호 · 이메일", "필수", "보이지 않음 (운영팀만)", "—", "주문 · 심사 · 정산 연락"],
  ["2 가르치는 분야", "큰 분류 · 장르", "필수", "찾기 · 프로필", "악기 고르기", "—"],
  ["2 가르치는 분야", "악기 · 파트", "필수 · 여러 개", "찾기 · 프로필", "악기 고르기", "고른 악기마다 목록에 나옴"],
  ["3 가르치는 학생", "레슨 대상", "필수 · 여러 개", "프로필", "필터 「목적」", "전공 레슨 · 취미 초보 · 취미 심화"],
  ["3 가르치는 학생", "특히 잘 가르치는 단계", "필수 · 대상마다 1개 이상", "프로필", "필터 「단계」", "전공 레슨 4개 · 취미 초보 3개 · 취미 심화 3개"],
  ["3 가르치는 학생", "학생 나이", "필수 · 여러 개", "프로필", "학생 생년월일과 자동으로 맞춤", "고른 단계에 맞춰 미리 골라 둠"],
  ["4 학력", "최종 학위", "필수", "프로필", "필터 「최종 학위」", "학위 증명서"],
  ["4 학력", "출신 학교 (대학교 · 석사 · 박사)", "선택 · 직접 입력", "카드 · 프로필", "검색", "졸업 · 학위 증명서 (해외는 영문)"],
  ["4 학력", "고등학교", "선택 · 추가 버튼", "카드 · 프로필", "검색", "졸업 증명서"],
  ["5 경력 · 수상", "재직 · 출강 학교", "셋 중 하나 이상 필수", "카드 · 프로필", "필터 「경력」 · 검색", "재직 증명서 · 위촉장"],
  ["5 경력 · 수상", "입상 경력", "셋 중 하나 이상 필수", "카드 · 프로필 「국제」 표시", "검색", "입상 증빙"],
  ["5 경력 · 수상", "연주 활동 · 소속", "셋 중 하나 이상 필수", "프로필", "필터 「경력」 · 검색", "단원 · 활동 증빙"],
  ["5 경력 · 수상", "소속사 · 매니지먼트", "선택", "프로필", "검색", "—"],
  ["6 내 소개", "한 줄 소개", "선택 · 40자", "상세 화면 맨 위", "검색", "—"],
  ["6 내 소개", "대표 경력 한 줄", "필수 · 16자", "악보마켓 이름 옆 괄호", "—", "서류로 확인돼야 표시 (악보마켓 표시 메뉴)"],
  ["6 내 소개", "전문 분야", "필수 · 1~5개", "프로필 칩", "필터 「전문 분야」 · 검색", "12개 중에서 고름"],
  ["6 내 소개", "자기소개 · 가르치는 방식", "선택", "프로필 「선생님 소개」", "—", "—"],
  ["6 내 소개", "소개 영상", "선택 · 유튜브 링크", "프로필", "—", "소개 영상 검수"],
  ["7 확인 · 제출", "학력 증명", "필수", "운영팀만 봄", "—", "—"],
  ["7 확인 · 제출", "경력 증명 · 수상 증명", "적은 경우 필수", "운영팀만 봄", "—", "—"],
  ["7 확인 · 제출", "이용약관 · 정산 규정 동의", "필수", "—", "—", "—"],
];

export async function onboardingItemsPage(el) {
  el.innerHTML = String(html`<p class="note">웹 선생님 가입 7단계와 같은 표예요. 끝까지 해야 심사 신청이 되고, 중간에 임시저장할 수 있어요. 「필터 · 검색」은 선생님이 적은 값이 학생 화면 「선생님 찾기」 어디에 걸리는지예요. 가격은 가입이 아니라 승인 뒤 상품 만들기에서 정하고, 이름 가리기는 승인 뒤 「내 정보 → 공개 설정」에서 신청해요.</p>
    <div class="tw"><table class="t"><colgroup><col style="width:130px"><col style="width:20%"><col style="width:170px"><col style="width:17%"><col style="width:19%"><col></colgroup><thead><tr><th>단계</th><th>항목</th><th>필수 / 선택</th><th>학생에게 보이는 곳</th><th>필터 · 검색</th><th>심사 때 확인 · 메모</th></tr></thead>
      <tbody>${ITEMS.map(([s, n, r, w, f, m]) => html`<tr><td><b>${s}</b></td><td class="wr">${n}</td><td><span class="chip ${/^(필수|셋|적은)/.test(r) ? "" : "k"}">${r}</span></td><td class="wr"><small>${w}</small></td><td class="wr">${f === "—" ? f : html`<b>${f}</b>`}</td><td class="wr"><small>${m}</small></td></tr>`)}</tbody></table></div>`);
}

export async function signupPage(el) {
  const kpi = (n, v, h) => html`<div class="kpi"><span>${n}</span><b style="font-family:var(--sans);font-size:16px;font-weight:700;line-height:1.8;white-space:normal">${v}</b><i style="white-space:normal">${h}</i></div>`;
  el.innerHTML = String(html`<p class="note">카카오 · 네이버 · Google로 로그인하고 학생 / 선생님을 고른 뒤 가입 질문을 해요. 이미 가입한 계정이면 바로 홈으로 가요. 탈퇴는 <b>진행 중인 신청이 끝나야</b> 할 수 있고(선생님은 받은 요청 · 남은 정산까지), 되돌릴 수 없어요.</p>
    <div class="kpis">${kpi("로그인 수단", "카카오 · 네이버 · Google", "따로 만드는 아이디 · 비밀번호 없음")}${kpi("만 14세 미만", "보호자 동의 필수", "보호자(법정대리인)가 대신 가입")}${kpi("결제 기록 보관", "5년", "전자상거래법")}${kpi("재가입", "같은 계정 가능", "새 계정이 되고 예전 기록은 복구 안 됨")}</div>
    <div class="card"><h3>탈퇴한 회원</h3><div id="list"></div></div>`);
  const listEl = el.querySelector("#list");
  const draw = () => pagedTable(listEl, (cursor) => api.users({ status: "deleted", cursor }), "users", {
    empty: "탈퇴한 회원이 없어요",
    head: html`<colgroup><col style="width:120px"><col><col style="width:140px"><col style="width:140px"><col style="width:160px"><col style="width:100px"></colgroup><thead><tr><th>회원 번호</th><th>구분</th><th>가입 방법</th><th>가입일</th><th>탈퇴한 때</th><th>상태</th></tr></thead>`,
    row: (u) => html`<tr data-id="${u.id}"><td class="mono">${orderNo(u.id)}</td><td>${u.expertStatus ? ROLE.expert : ROLE.user}</td><td>${PROVIDER[u.provider] ?? u.provider}</td><td>${dateText(u.createdAt)}</td><td>${u.deletedAt ? dateText(u.deletedAt, true) : "—"}</td><td><span class="chip">탈퇴 완료</span></td></tr>`,
    onRow: (u) => openUser(u.id, draw),
  });
  await draw();
}
