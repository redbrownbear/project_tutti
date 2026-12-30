// 「학생 화면 넘겨 보며 고르기」(웹 시안 v17): 선생님이 적은 경력 중 학생 화면마다 무엇을 보일지.
//  - card: 선생님 카드에 보일 것(3개까지) · chips: 상세 맨 위 이름 아래(4개까지) · en: 영어 이름 · off: 상세에서 뺀 것 · mk: 악보마켓 이름 옆 하나('-'는 넣지 않기)
//  - 고르지 않은 화면은 기본값: 교수 · 국제 콩쿠르 먼저, 최종 학력
// 항목 번호는 적은 글자로 만든다(af:학교 · aw:입상 · pf:활동 · jd:심사 · ed:학위 · ex:과정|학교).
// 가입 화면 미리보기가 같은 규칙을 쓴다: apps/web/js/student-view.js — 한쪽을 고치면 다른 쪽도(tests/student-view.test.ts가 둘을 견준다).
import { z } from 'zod';
import { PROFESSOR_ROLES } from './profileFields.js';
import type { Career } from './profileFields.js';

export const CARD_MAX = 3;
export const CHIP_MAX = 4;

const id = z.string().trim().min(1).max(130);
export const studentViewSchema = z
  .object({
    card: z.array(id).max(CARD_MAX, `카드에는 ${CARD_MAX}개까지 고를 수 있어요.`).optional(),
    chips: z.array(id).max(CHIP_MAX, `이름 아래에는 ${CHIP_MAX}개까지 고를 수 있어요.`).optional(),
    en: z.boolean().optional(),
    off: z.array(id).max(80).optional(),
    mk: id.optional(),
  })
  .strict();
export type StudentView = z.infer<typeof studentViewSchema>;

type Level = 'hs' | 'un' | 'ms' | 'dr';
/** 화면에 한 줄로 보이는 경력 하나. 글자(「교수」 「졸업」)는 화면이 그 언어로 붙인다 */
export type ShownItem =
  | { k: 'af'; school: string; role: string }
  | { k: 'aw' | 'pf' | 'jd'; text: string }
  | { k: 'ed'; level: Level; school: string; status?: string }
  | { k: 'ed'; course: string; school: string };
type Entry = { id: string; first: boolean; item: ShownItem };

const GROUPS = ['af', 'ed', 'aw', 'pf', 'jd'] as const;
const LEVELS: Level[] = ['dr', 'ms', 'un', 'hs'];
const isProf = (role: string) => (PROFESSOR_ROLES as readonly string[]).includes(role);

/** 적은 경력 전부(같은 것은 한 번만) */
function entries(c: Career): Entry[] {
  const all: Entry[] = [
    ...(c.teaching ?? []).map((x): Entry => ({ id: `af:${x.school}`, first: isProf(x.role), item: { k: 'af', school: x.school, role: x.role } })),
    ...(c.awards ?? []).map((x): Entry => ({ id: `aw:${x.title}`, first: x.intl === true, item: { k: 'aw', text: x.title } })),
    ...[...(c.performing ?? []), c.management ?? ''].filter(Boolean).map((x): Entry => ({ id: `pf:${x}`, first: false, item: { k: 'pf', text: x } })),
    ...(c.judging ?? []).map((x): Entry => ({ id: `jd:${x}`, first: false, item: { k: 'jd', text: x } })),
    ...LEVELS.flatMap((level) => (c.education ?? []).filter((e) => e.level === level).slice(0, 1))
      .map((e): Entry => ({ id: `ed:${e.level}`, first: false, item: { k: 'ed', level: e.level, school: e.school, ...(e.status ? { status: e.status } : {}) } })),
    ...(c.extraEducation ?? []).map((x): Entry => ({ id: `ex:${x.course ?? ''}|${x.school}`, first: false, item: { k: 'ed', course: x.course ?? '', school: x.school } })),
  ];
  return [...new Map(all.reverse().map((x) => [x.id, x])).values()].reverse();
}

/** 학생 화면마다 보일 항목 */
export function resolveStudentView(career: Career | null, view: StudentView | null): { card: ShownItem[]; chips: ShownItem[]; mk: ShownItem | null } {
  const L = entries(career ?? {});
  const by = new Map(L.map((x) => [x.id, x]));
  const of = (k: string) => L.filter((x) => x.item.k === k);
  const first = (k: string) => (of(k).find((x) => x.first) ?? of(k)[0])?.id;
  const firsts = GROUPS.map(first).filter((x): x is string => !!x);
  const all = L.map((x) => x.id);
  const pick = (ids: string[]) => {
    const on = new Set(ids);
    return GROUPS.flatMap((k) => of(k).filter((x) => on.has(x.id))).map((x) => x.item);
  };
  const card = L.length < CARD_MAX ? all : (view?.card ?? firsts.slice(0, CARD_MAX));
  const chips = L.length <= CHIP_MAX ? all : (view?.chips ?? [...new Set([...firsts, ...all])].slice(0, CHIP_MAX));
  const auto = first('af') ?? first('aw') ?? first('pf') ?? first('ed') ?? first('jd');
  const mk = view?.mk === '-' ? undefined : view?.mk && by.has(view.mk) ? view.mk : auto;
  return { card: pick(card), chips: pick(chips), mk: (mk && by.get(mk)?.item) || null };
}

/** 고른 것 중 이 경력에 있는 항목만 남긴다. 다 빠지면 안 고른 것으로(기본값) */
export function knownView(career: Career | null, view: StudentView | null): StudentView | null {
  if (!view) return null;
  const has = new Set(entries(career ?? {}).map((x) => x.id));
  const { card, chips, ...rest } = view;
  const keep = (ids?: string[]) => ids?.filter((x) => has.has(x));
  const [c, h] = [keep(card), keep(chips)];
  return { ...rest, ...(c && (c.length || !card!.length) ? { card: c } : {}), ...(h && (h.length || !chips!.length) ? { chips: h } : {}) };
}

/** 상세 「학력 · 경력」에서 뺀 것을 지운 경력. 최종 학위는 늘 보인다 */
export function visibleCareer(career: Career | null, view: StudentView | null): Career | null {
  const off = new Set(view?.off ?? []);
  if (!career || !off.size) return career;
  const out: Career = { ...career };
  if (career.education) out.education = career.education.filter((x) => !off.has(`ed:${x.level}`));
  if (career.extraEducation) out.extraEducation = career.extraEducation.filter((x) => !off.has(`ex:${x.course ?? ''}|${x.school}`));
  if (career.teaching) out.teaching = career.teaching.filter((x) => !off.has(`af:${x.school}`));
  if (career.awards) out.awards = career.awards.filter((x) => !off.has(`aw:${x.title}`));
  if (career.performing) out.performing = career.performing.filter((x) => !off.has(`pf:${x}`));
  if (career.judging) out.judging = career.judging.filter((x) => !off.has(`jd:${x}`));
  if (career.management && off.has(`pf:${career.management}`)) out.management = null;
  return out;
}

/** 상세에서 뺀 학교 이름(운영팀이 확인한 학교 목록에서도 같이 뺀다) */
export function hiddenSchools(career: Career | null, view: StudentView | null): { alumni: string[]; teaching: string[] } {
  const off = new Set(view?.off ?? []);
  return {
    alumni: [
      ...(career?.education ?? []).filter((x) => off.has(`ed:${x.level}`)),
      ...(career?.extraEducation ?? []).filter((x) => off.has(`ex:${x.course ?? ''}|${x.school}`)),
    ].map((x) => x.school),
    teaching: (career?.teaching ?? []).filter((x) => off.has(`af:${x.school}`)).map((x) => x.school),
  };
}

const SAID = /학사|석사|박사|졸업|수료|최고연주자/;
/** 악보마켓 이름 옆 한 줄(앱 · 웹이 글자 그대로 쓴다). 화면의 itemText(teacher-view.js)와 같은 말 */
export function shownText(x: ShownItem | null): string | null {
  if (!x) return null;
  if (x.k === 'af') return `${x.school} ${isProf(x.role) ? '교수' : '출강'}`;
  if (x.k !== 'ed') return x.text;
  if ('course' in x) return [x.school, x.course].filter(Boolean).join(' ');
  if (SAID.test(x.school)) return x.school;
  const end = x.status === 'enrolled' ? '재학' : x.status === 'completed' ? '수료' : { hs: '졸업', un: '졸업', ms: '석사', dr: '' }[x.level];
  return `${x.school} ${end}`.trim();
}
