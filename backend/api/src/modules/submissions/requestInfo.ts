// 신청 정보(웹 v17): 목표별 추가 정보와 질문들. 화면은 칸마다 보여 주고, 앱 · 예전 화면을 위해 같은 내용을 note 글로도 남긴다.
import { z } from 'zod';

export const REQUEST_TRACKS = ['susi', 'jeongsi', 'arts_school', 'transfer'] as const;
export const CURRENT_SCHOOLS = ['elementary', 'middle', 'high', 'univ', 'none'] as const;

const text = (max: number) => z.string().trim().max(max);

export const requestInfoSchema = z
  .object({
    /** 고른 목표(가입 질문과 같은 단계 말)와 그 묶음 */
    goal: text(60).optional(),
    goalGroup: z.enum(['major', 'hobby', 'hadv']).optional(),
    /** 입시: 지원 학교 · 전형 */
    schools: z.array(text(30).min(1)).max(5).optional(),
    track: z.enum(REQUEST_TRACKS).optional(),
    /** 입시 · 콩쿠르: 나이(만) */
    age: z.number().int().min(1).max(120).optional(),
    /** 콩쿠르 · 연주 · 오디션: 무엇 · 언제 · 부문 */
    eventName: text(60).optional(),
    eventDate: text(30).optional(),
    eventPart: text(40).optional(),
    currentSchool: z.enum(CURRENT_SCHOOLS).optional(),
    questions: z.array(text(200).min(1)).max(10).optional(),
  })
  .strict();

export type RequestInfo = z.infer<typeof requestInfoSchema>;

const TRACK_KO: Record<(typeof REQUEST_TRACKS)[number], string> = {
  susi: '수시',
  jeongsi: '정시',
  arts_school: '예고 · 예중',
  transfer: '편입',
};
const SCHOOL_KO: Record<(typeof CURRENT_SCHOOLS)[number], string> = {
  elementary: '초등학교',
  middle: '중학교',
  high: '고등학교',
  univ: '대학교',
  none: '해당 없음',
};

/** 빈 칸을 뺀 신청 정보. 남는 것이 없으면 null */
export function cleanRequestInfo(info: RequestInfo | undefined): RequestInfo | null {
  if (!info) return null;
  const kept = Object.entries(info).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0));
  return kept.length ? (Object.fromEntries(kept) as RequestInfo) : null;
}

/** 신청 정보를 글 하나로(앱 · 예전 화면이 읽는 note) */
export function requestInfoNote(info: RequestInfo): string {
  const pairs = [
    ['목표', info.goal],
    ['지원 학교', info.schools?.join(', ')],
    ['전형', info.track && TRACK_KO[info.track]],
    ['콩쿠르 · 연주', info.eventName],
    ['날짜', info.eventDate],
    ['부문', info.eventPart],
    ['나이', info.age === undefined ? undefined : `만 ${info.age}세`],
    ['다니는 학교', info.currentSchool && SCHOOL_KO[info.currentSchool]],
  ].filter(([, v]) => v);
  return [...(info.questions ?? []).map((q, i) => `Q${i + 1}. ${q}`), ...pairs.map(([k, v]) => `[${k}] ${v}`)].join('\n');
}
