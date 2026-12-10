// 선생님 프로필 항목(웹 v4 #3 #6 #9 #10 #11): 수업 목표 · 커리큘럼 · 수업하는 나이 · 취미 카드 · 취미 코멘트 가격 · 대면 지역.
import { z } from 'zod';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { getSetting } from '../../lib/settings.js';

export const LESSON_GOALS = ['major', 'hobby'] as const;
export const TEACH_AGES = ['kid', 'ele', 'teen', 'adult'] as const;
/** 취미 카드에 보일 수 있는 항목: 취미 레슨 경력 · 다뤄 주는 곡 · 수업 시간 · 후기에서 많이 나온 말(서버 집계) */
export const HOBBY_ITEMS = ['years', 'songs', 'time', 'reviewWords'] as const;

export type LessonGoal = (typeof LESSON_GOALS)[number];
export type TeachAge = (typeof TEACH_AGES)[number];

export const curriculumSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(1000).optional(),
    steps: z
      .array(z.object({ period: z.string().trim().min(1).max(20), content: z.string().trim().min(1).max(100) }).strict())
      .max(8),
  })
  .strict();
export type Curriculum = z.infer<typeof curriculumSchema>;

export const hobbyCardSchema = z
  .object({
    message: z.string().trim().max(40).optional(),
    show: z
      .array(z.enum(HOBBY_ITEMS))
      .length(2)
      .refine((a) => a[0] !== a[1], '서로 다른 두 항목을 골라 주세요.'),
    years: z.string().trim().max(40).optional(),
    songs: z.string().trim().max(100).optional(),
    time: z.string().trim().max(40).optional(),
  })
  .strict();
export type HobbyCard = z.infer<typeof hobbyCardSchema>;

export const regionSchema = z
  .object({ sido: z.string().trim().min(1).max(20), sigungu: z.string().trim().min(1).max(20).optional() })
  .strict();
export type OfflineRegion = { sido: string; sigungu: string | null };

/** PATCH /experts/profile에 더해지는 항목. null은 비우기 */
export const profileFieldsBody = {
  lessonGoals: z.array(z.enum(LESSON_GOALS)).max(2).optional(),
  curriculum: curriculumSchema.nullable().optional(),
  // 고를 때는 1개 이상("한 가지는 골라 주세요")
  teachAges: z.array(z.enum(TEACH_AGES)).min(1, '수업하는 나이를 한 가지는 골라 주세요.').max(4).optional(),
  hobbyCard: hobbyCardSchema.nullable().optional(),
  hobbyPriceKrw: z.number().int().positive().max(10_000_000).nullable().optional(),
  offlineRegion: regionSchema.nullable().optional(),
};

/**
 * 취미 코멘트 가격 정책(app_settings.hobby_comment_price). 시드 값은 시안(앱 v12) 기준:
 * 선생님이 정하지 않으면 기본 코멘트 가격 × ratio를 roundKrw 단위로 반올림, 최저 minKrw. 선생님은 optionsKrw 중에서 고른다.
 */
export type HobbyPricePolicy = { ratio: number; minKrw: number; roundKrw: number; optionsKrw: number[] };

export async function hobbyPricePolicy(db: SqlExecutor): Promise<HobbyPricePolicy | null> {
  return getSetting<HobbyPricePolicy>(db, 'hobby_comment_price');
}

/** 기본 코멘트 가격 base에 대한 취미 코멘트 가격. 정책이 없고 선생님 값도 없으면 null(취미 가격 없음). */
export function hobbyPriceFor(base: number, chosen: number | null, policy: HobbyPricePolicy | null): number | null {
  if (chosen) return chosen;
  if (!policy) return null;
  const unit = policy.roundKrw > 0 ? policy.roundKrw : 1;
  return Math.max(policy.minKrw, Math.round((base * policy.ratio) / unit) * unit);
}
