// 선생님으로 시작하기 — 앱 v14 7단계(기본 정보 / 분야 / 레슨 대상 / 학력 / 경력 · 수상 / 소개 / 확인 · 제출)를 한 화면에 순서대로 두고 심사를 신청한다.
// 저장한 뒤에는 학교 · 인증 서류 · 소개 영상도 올릴 수 있다.
import { api } from "../api.js";
import { EXPERT_STATUS } from "../labels.js";
import { clearRef, storedRef } from "../referral.js";
import { refreshMe, session } from "../session.js";
import { busy, html, state, toast, view } from "../shared/ui.js";
import { renderCredentialEditor } from "./credentials.js";
import { bindV14, collectV14, v14Sections } from "./profile-v14.js";

const STEPS = ["기본 정보", "분야", "레슨 대상", "학력", "경력 · 수상", "소개", "확인 · 제출"];

export async function joinPage(el) {
  const data = await view(
    el,
    async () => {
      const [{ categories }, { profile, preregistrationOpen }] = await Promise.all([
        api.categories(),
        api.myExpertProfile().catch((err) => {
          if (err.status === 404) return { profile: null };
          throw err;
        }),
      ]);
      return { categories, profile, preregistrationOpen: preregistrationOpen === true };
    },
    ({ categories, profile: p, preregistrationOpen }) => {
      const st = p?.status;
      const editable = !p || st === "draft" || st === "rejected";
      // 추천 코드는 심사를 한 번도 받지 않은 작성 중일 때만 넣을 수 있다(서버도 막는다)
      const refEditable = !p?.referrer && (!p || (st === "draft" && !p.reviewNote));
      const picked = new Set((p?.categories ?? []).map((c) => c.id));
      const genres = categories.filter((c) => !c.parentId);
      const v14 = v14Sections(p, editable);
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/my">마이</a><div class="eyebrow">Teacher Application</div>
        <h1>${st === "approved" ? "선생님 심사가 승인됐어요" : st === "pending" ? "심사 신청이 완료됐어요" : "선생님으로 시작하기"}</h1>
        <p>${st === "pending" ? "운영팀이 확인하고 있어요. 결과는 알림으로 알려 드려요." : st === "approved" ? "선생님 모드에서 상품을 만들고 받은 요청을 관리하세요." : "어떤 분야를 가르치는지와 소개를 적고 심사를 신청해 주세요."}</p>
        ${st ? html`<p style="margin-top:12px"><span class="st ${EXPERT_STATUS[st]?.[1] ?? "m"}">${EXPERT_STATUS[st]?.[0] ?? st}</span>${p.preregistered ? html` <span class="st g">사전 등록</span>` : ""}</p>` : ""}</div>
        ${preregistrationOpen && st !== "approved" ? html`<div class="alert gd" style="margin-bottom:16px"><b>출시 전 사전 등록 중이에요</b><p style="margin-top:6px">지금 신청하면 출시 전에 미리 심사해 드려요.</p></div>` : ""}
        ${st === "pending" || st === "approved" ? html`<div class="pn" style="margin-bottom:16px"><h3>다음에 할 일</h3><ol style="margin:0 0 0 18px;line-height:1.9"><li>상품 구성 — 코멘트 · 레슨 가격 정하기${st === "approved" ? html` <a class="lnk" href="/pro/services">바로 가기</a>` : " (승인 뒤)"}</li><li>레슨 가능 시간 · 장소${st === "approved" ? html` <a class="lnk" href="/pro/lessons">바로 가기</a>` : " (승인 뒤)"}</li><li>정산 계좌 등록${st === "approved" ? html` <a class="lnk" href="/pro/settle">바로 가기</a>` : " (승인 뒤)"}</li></ol></div>` : ""}
        ${editable ? html`<nav class="steps" style="margin-bottom:16px">${STEPS.map((n, i) => html`<a href="#js${i + 1}" style="text-decoration:none">${i + 1}. ${n}</a>`)}</nav>` : ""}
        ${st === "draft" && p.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>선생님 자격이 해제됐어요</b><p style="margin-top:6px">${p.reviewNote}</p><p style="margin-top:6px">내용을 고쳐 다시 심사를 신청할 수 있어요.</p></div>` : ""}
        ${st === "rejected" && p.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>반려 사유</b><p style="margin-top:6px">${p.reviewNote}</p></div>` : ""}
        <div class="cols"><div>
          <div class="pn" id="js1"><h3><i>1</i>기본 정보</h3>
            <label class="lab">이름 *</label><input class="inp" id="dn" maxlength="30" value="${p?.displayName ?? ""}" ${editable ? "" : "disabled"}>
            ${v14.basic}
            <label class="lab">한 줄 소개 <small class="note">40자 · 예: 피아니스트 · 음대 출강</small></label><input class="inp" id="hl" maxlength="40" value="${p?.headline ?? ""}" ${editable ? "" : "disabled"}></div>
          <div class="pn" id="js2"><h3><i>2</i>가르치는 분야 * <small>10개까지</small></h3>${
            genres.length
              ? genres.map((g) => {
                  const kids = categories.filter((c) => c.parentId === g.id);
                  const list = kids.length ? kids : [g];
                  const chipsOf = (xs) => html`<div class="chips">${xs.map((c) => html`<button type="button" class="chip${picked.has(c.id) ? " on" : ""}" data-cat="${c.id}" ${editable ? "" : "disabled"}>${c.name}</button>`)}</div>`;
                  // 음악은 장르(클래식 · 실용음악 · 국악)별로 묶어 보여 준다
                  const byGenre = [["classical", "클래식"], ["popular", "실용음악"], ["gugak", "국악"]].map(([k, n]) => [n, list.filter((c) => c.genre === k)]).filter(([, xs]) => xs.length);
                  const rest = list.filter((c) => !c.genre);
                  return html`<span class="lab">${g.name}${g.isOpen === false ? " · 오픈예정" : ""}</span>${byGenre.map(([n, xs]) => html`<small class="note">${n}</small>${chipsOf(xs)}`)}${rest.length ? chipsOf(rest) : ""}`;
                })
              : state.empty("아직 열린 분야가 없어요")
          }</div>
          <div class="pn" id="js3"><h3><i>3</i>레슨 대상 *</h3>${v14.target}</div>
          <div class="pn" id="js4"><h3><i>4</i>학력</h3>${v14.edu}</div>
          <div class="pn" id="js5"><h3><i>5</i>경력 · 수상</h3>${v14.career}</div>
          <div class="pn" id="js6"><h3><i>6</i>소개</h3>${v14.intro}
            <label class="lab">자기소개 <small class="note">800자</small></label><textarea class="inp" id="bio" maxlength="800" ${editable ? "" : "disabled"} placeholder="수강생에게 어떤 점을 봐 드리는지 적어 주세요">${p?.bio ?? ""}</textarea></div>
          <div class="pn" id="js7"><h3><i>7</i>확인 · 제출</h3><h4 style="margin:0 0 8px">증빙 서류 · 소개 영상 <small class="note">학력 · 경력 · 수상</small></h4><div id="docs"></div>
            ${editable ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input type="checkbox" id="agree" style="margin-top:3px"><span><b>선생님 이용약관과 개인정보 처리에 동의해요 *</b><br><small class="note">상품(코멘트 · 레슨)은 승인 뒤에 만들 수 있어요.</small></span></label>` : ""}</div>
          ${p?.referrer
            ? html`<div class="pn"><h3>추천한 분</h3><p class="note">${p.referrer.displayName || "이름 없는 회원"} 님의 추천으로 가입했어요.</p></div>`
            : refEditable
              ? html`<div class="pn"><h3>추천 코드 <small>선택</small></h3><input class="inp" id="ref" maxlength="16" placeholder="추천받은 코드가 있으면 적어 주세요" value="${storedRef()}" autocapitalize="characters">
                  <p class="note" id="refInfo" style="margin-top:6px">추천한 분은 한 번 정하면 바꿀 수 없어요. 심사 신청 전까지만 넣을 수 있어요.</p></div>`
              : ""}
        </div><aside class="stick"><div class="pn">
          ${editable ? html`<button type="button" class="b w" id="save">저장하기</button><button type="button" class="b dk w" style="margin-top:8px" id="submit">심사 신청하기</button>
            <p class="note" style="margin-top:12px">약 10분 걸려요. 중간에 저장해 두고 나중에 이어서 써도 돼요. 한 줄 소개 · 분야 · 레슨 대상이 있어야 신청돼요.</p>`
            : st === "approved" ? html`<a class="b dk w" href="/pro">선생님 모드로</a>` : html`<p class="note">심사 중에는 고칠 수 없어요.</p>`}
        </div></aside></div></div>`;
    },
  );
  if (!data) return;
  // 이 화면에서 받은 심사 상태가 머리줄 · 화면 이동 판단에 쓰는 값과 다르면(그사이 승인 · 반려됨) 맞춘다
  if ((data.profile?.status ?? null) !== (session.expert?.status ?? null)) refreshMe().catch(() => {});
  // 추천 코드: 주인 이름을 보여 주고, 저장해 둔 코드가 없는 코드면 지운다
  const refEl = el.querySelector("#ref");
  const refInfo = el.querySelector("#refInfo");
  const checkRef = async () => {
    const code = refEl.value.trim();
    if (!code) return;
    try {
      const { referrer } = await api.referralCode(code);
      refInfo.textContent = `${referrer.displayName || "이름 없는 회원"} 님이 추천했어요. 저장하면 추천한 분으로 기록돼요.`;
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) return;
      refInfo.textContent = err.status === 400 ? "내 추천 코드는 넣을 수 없어요." : "추천 코드를 찾을 수 없어요. 다시 확인해 주세요.";
      if (code.toUpperCase() === storedRef()) clearRef();
    }
  };
  if (refEl) {
    refEl.addEventListener("change", checkRef);
    checkRef();
  }
  if (data.profile) renderCredentialEditor(el.querySelector("#docs"), { editable: data.profile.status !== "pending" && data.profile.status !== "suspended" });
  else el.querySelector("#docs").innerHTML = String(html`<p class="sub">먼저 저장하면 학교 · 서류 · 영상을 올릴 수 있어요.</p>`);
  let profile = data.profile;
  const picked = new Set((profile?.categories ?? []).map((c) => c.id));
  bindV14(el);
  el.onclick = (e) => {
    const c = e.target.closest("[data-cat]");
    if (!c || c.disabled) return;
    if (picked.has(c.dataset.cat)) picked.delete(c.dataset.cat);
    else if (picked.size >= 10) return toast("분야는 10개까지 고를 수 있어요.");
    else picked.add(c.dataset.cat);
    c.classList.toggle("on");
  };
  const body = () => {
    const v = (id) => el.querySelector(id).value.trim();
    const b = { categoryIds: [...picked], ...collectV14(el) };
    if (v("#dn")) b.displayName = v("#dn");
    b.headline = v("#hl");
    b.bio = v("#bio");
    if (refEl?.value.trim()) b.referralCode = refEl.value.trim();
    return b;
  };
  const save = async () => {
    profile = (profile ? await api.updateExpertProfile(body()) : await api.createExpertProfile(body())).profile;
    // 추천한 분이 기록됐으면 이 기기에 저장해 둔 코드는 더 쓰지 않는다
    if (profile.referrer) clearRef();
  };
  el.querySelector("#save")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const first = !profile;
      await save();
      toast("저장했어요");
      if (first) joinPage(el);
    }),
  );
  el.querySelector("#submit")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!el.querySelector("#agree")?.checked) throw new Error("약관 동의에 체크해 주세요.");
      const first = !profile;
      await save();
      try {
        await api.submitExpertProfile();
      } catch (err) {
        // 처음 저장은 됐으니(서류 · 영상 칸이 열림) 화면을 다시 그리고, 무엇이 빠졌는지는 오류 안내로 알린다
        if (first) joinPage(el);
        throw err;
      }
      await refreshMe();
      toast("심사를 신청했어요");
      joinPage(el);
    }),
  );
}
