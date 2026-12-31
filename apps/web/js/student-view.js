// 「학생 화면 넘겨 보며 고르기」에서 고른 값(F.sh · profile.studentView) → 학생 화면마다 보일 경력. 미리보기(join.js · pro.js)가 쓴다.
// 공개 화면은 서버가 같은 규칙으로 골라 준다: backend/api/src/modules/experts/studentView.ts — 한쪽을 고치면 다른 쪽도(backend/api/tests/student-view.test.ts가 둘을 견준다).
export const CARD_MAX = 3;
export const CHIP_MAX = 4;
const GROUPS = ["af", "ed", "aw", "pf", "jd"];
const LEVELS = ["dr", "ms", "un", "hs"];
const isProf = (role) => role === "full" || role === "assoc";

/** 적은 경력 전부 [{ id, first(교수 · 국제 먼저), item }] */
export function entries(c) {
  const all = [
    ...(c?.teaching ?? []).map((x) => ({ id: `af:${x.school}`, first: isProf(x.role), item: { k: "af", school: x.school, role: x.role } })),
    ...(c?.awards ?? []).map((x) => ({ id: `aw:${x.title}`, first: x.intl === true, item: { k: "aw", text: x.title } })),
    ...[...(c?.performing ?? []), c?.management].filter(Boolean).map((x) => ({ id: `pf:${x}`, first: false, item: { k: "pf", text: x } })),
    ...(c?.judging ?? []).map((x) => ({ id: `jd:${x}`, first: false, item: { k: "jd", text: x } })),
    ...LEVELS.flatMap((level) => (c?.education ?? []).filter((e) => e.level === level).slice(0, 1)).map((e) => ({ id: `ed:${e.level}`, first: false, item: { k: "ed", level: e.level, school: e.school, ...(e.status ? { status: e.status } : {}) } })),
    ...(c?.extraEducation ?? []).map((x) => ({ id: `ex:${x.course ?? ""}|${x.school}`, first: false, item: { k: "ed", course: x.course ?? "", school: x.school } })),
  ];
  return [...new Map(all.reverse().map((x) => [x.id, x])).values()].reverse();
}

/** { L, by, card, chips, mk } — card · chips는 항목 번호, mk는 번호나 "-" */
export function resolveView(career, view) {
  const L = entries(career);
  const by = new Map(L.map((x) => [x.id, x]));
  const of = (k) => L.filter((x) => x.item.k === k);
  const first = (k) => (of(k).find((x) => x.first) ?? of(k)[0])?.id;
  const firsts = GROUPS.map(first).filter(Boolean);
  const all = L.map((x) => x.id);
  const sort = (ids) => GROUPS.flatMap((k) => of(k).filter((x) => ids.includes(x.id))).map((x) => x.id);
  const card = L.length < CARD_MAX ? all : (view?.card ?? firsts.slice(0, CARD_MAX));
  const chips = L.length <= CHIP_MAX ? all : (view?.chips ?? [...new Set([...firsts, ...all])].slice(0, CHIP_MAX));
  const auto = first("af") ?? first("aw") ?? first("pf") ?? first("ed") ?? first("jd") ?? "-";
  return { L, by, card: sort(card), chips: sort(chips), mk: view?.mk === "-" ? "-" : by.has(view?.mk) ? view.mk : auto };
}

/** 상세 「학력 · 경력」에서 뺀 것을 지운 경력 */
export function visibleCareer(c, view) {
  const off = new Set(view?.off ?? []);
  if (!c || !off.size) return c;
  return {
    ...c,
    education: (c.education ?? []).filter((x) => !off.has(`ed:${x.level}`)),
    extraEducation: (c.extraEducation ?? []).filter((x) => !off.has(`ex:${x.course ?? ""}|${x.school}`)),
    teaching: (c.teaching ?? []).filter((x) => !off.has(`af:${x.school}`)),
    awards: (c.awards ?? []).filter((x) => !off.has(`aw:${x.title}`)),
    performing: (c.performing ?? []).filter((x) => !off.has(`pf:${x}`)),
    judging: (c.judging ?? []).filter((x) => !off.has(`jd:${x}`)),
    management: off.has(`pf:${c.management}`) ? null : (c.management ?? null),
  };
}

/** 지운 경력을 고른 값에서 뺀다. 고른 것이 하나도 안 남으면 그 화면은 기본값으로. 아무것도 안 골랐으면 null */
export function cleanView(career, view) {
  const has = new Set(entries(career).map((x) => x.id));
  const out = {};
  for (const k of ["card", "chips"]) {
    const kept = view?.[k]?.filter((x) => has.has(x));
    if (kept && (kept.length || !view[k].length)) out[k] = kept;
  }
  if (view?.en === false) out.en = false;
  const off = (view?.off ?? []).filter((x) => x === "intro" || x === "yt" || has.has(x));
  if (off.length) out.off = off;
  if (view?.mk === "-" || has.has(view?.mk)) out.mk = view.mk;
  return Object.keys(out).length ? out : null;
}

/** 적은 글자를 고치면(오타 수정) 고른 값도 새 글자로 따라가게 한다 */
export function renameId(view, from, to) {
  if (!view || from === to) return;
  for (const k of ["card", "chips", "off"]) if (view[k]) view[k] = view[k].map((x) => (x === from ? to : x));
  if (view.mk === from) view.mk = to;
}

/** 상세에서 뺀 학교 이름(운영팀이 확인한 학교 목록에서도 같이 뺀다) */
export function hiddenNames(c, view) {
  const off = new Set(view?.off ?? []);
  return {
    alumni: [...(c?.education ?? []).filter((x) => off.has(`ed:${x.level}`)), ...(c?.extraEducation ?? []).filter((x) => off.has(`ex:${x.course ?? ""}|${x.school}`))].map((x) => x.school),
    teaching: (c?.teaching ?? []).filter((x) => off.has(`af:${x.school}`)).map((x) => x.school),
  };
}
