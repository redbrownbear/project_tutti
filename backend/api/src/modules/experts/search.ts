// 선생님 찾기(웹 v4 #4 #5 #6 #7): 목록 필터 · 정렬 · 홈 큐레이션 줄(segment) · 맞춤 추천 점수 · 공개 상세(정책값 포함).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { getSetting, getSettings } from '../../lib/settings.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import { KST_TODAY } from '../../lib/sql.js';
import { PROFILE_COLS, PROFILE_FROM, PUBLIC_WHERE, toPublic } from './service.js';
import type { ProfileRow, PublicExpert } from './service.js';
import type { SPECIALTIES, TEACH_AGES } from './profileFields.js';

// popular: 최근 30일 신청 수 · default: 관리자가 악기마다 정한 순서(expert_orders) — 웹 v17
export const EXPERT_SORTS = ['recent', 'rating', 'reviews', 'comments', 'price', 'price_desc', 'reply_fast', 'popular', 'default'] as const;
export const SEGMENTS = ['major', 'new', 'offline', 'loved', 'beginner'] as const;
// hadv(취미 심화)는 웹 v16 「배우는 목적 · 단계」에서 쓴다
export const FIT_LEVELS = ['major', 'prep', 'hobby', 'hadv'] as const;
export const FIT_MODES = ['comment', 'online', 'offline'] as const;
/** 경력 필터: 교수(정교수 · 부교수/조교수) · 음대/예고 출강 · 입시/콩쿠르 심사 · 현역 연주자 */
export const CAREER_FLAGS = ['professor', 'teaching', 'judge', 'performer'] as const;

export type Fit = {
  /** 단계: 전공생 · 현역 / 전공 준비 중 / 취미 */
  level?: (typeof FIT_LEVELS)[number] | undefined;
  /** 지금 치는 곡 · 작곡가(30자) */
  piece?: string | undefined;
  /** 원하는 방식(복수) */
  modes?: (typeof FIT_MODES)[number][] | undefined;
};

export type ExpertFilters = {
  q?: string | undefined;
  schoolId?: string | undefined;
  relation?: 'alumni' | 'teaching' | undefined;
  gender?: 'female' | 'male' | undefined;
  ageBand?: number | undefined;
  professorOnly?: boolean | undefined;
  verifiedOnly?: boolean | undefined;
  sort?: (typeof EXPERT_SORTS)[number] | undefined;
  /** 음악 장르(클래식 · 실용 · 국악): 그 장르 악기를 하나라도 가르치는 선생님 */
  genre?: 'classical' | 'popular' | 'gugak' | undefined;
  /** 수업 목표 태그 */
  goal?: 'major' | 'hobby' | 'hadv' | undefined;
  /** 수업하는 나이(웹 v15 필터): 이 나이를 가르친다고 고른 선생님 */
  teachAge?: (typeof TEACH_AGES)[number] | undefined;
  /** 최종 학위 이상(학사 · 석사 · 박사) */
  degree?: 'un' | 'ms' | 'dr' | undefined;
  career?: (typeof CAREER_FLAGS)[number][] | undefined;
  // ── 웹 v17 필터: 여러 개 고르면 하나라도 맞으면 나온다 ──
  /** 전문 분야 */
  specialties?: (typeof SPECIALTIES)[number][] | undefined;
  /** 최종 학위(딱 그 학위) */
  degrees?: ('un' | 'ms' | 'dr')[] | undefined;
  careerAny?: (typeof CAREER_FLAGS)[number][] | undefined;
  /** 나이대. 50은 50대 이상 */
  ageBands?: number[] | undefined;
  /** 이 단계를 잘 가르친다고 고른 선생님(goal과 같이 쓰면 그 대상의 단계만 본다) */
  stages?: string[] | undefined;
  /** 배우는 사람 나이: 수업하는 나이를 안 적은 선생님은 빼지 않는다 */
  learnerAges?: (typeof TEACH_AGES)[number][] | undefined;
  /** 배우고 싶은 음악(실용음악 취미): 경력이 맞는 선생님을 앞으로. 거르지는 않는다 */
  styles?: string[] | undefined;
  /** 이 방식 상품이 모두 있는 선생님 */
  methods?: (typeof FIT_MODES)[number][] | undefined;
  /** 코멘트 최저가 범위 */
  priceMin?: number | undefined;
  priceMax?: number | undefined;
  /** 홈 큐레이션 줄 */
  segment?: (typeof SEGMENTS)[number] | undefined;
  /** 대면 지역(선생님이 고른 시/도 · 구) */
  sido?: string | undefined;
  sigungu?: string | undefined;
  /** 이 사용자가 찜한 선생님만(로그인 확인은 라우트에서) */
  favoritesOf?: string | undefined;
  fit?: Fit | undefined;
};

/** 목록 카드: 공개 프로필 + 숫자(후기 · 평점 · 누적 코멘트 · 평균 회신) + 카드 한 줄에 쓰는 값 */
export type ExpertCard = PublicExpert & {
  stats: { reviewCount: number; averageStars: number | null; commentCount: number; replyAvgHours: number | null; favoriteCount: number };
  teachingSchool: string | null;
  professorType: string | null;
  minCritPriceKrw: number | null;
  modes: { comment: boolean; online: boolean; offline: boolean };
  /** 새로 합류한 선생님 기준(정책값 curation_new_expert)에 드는지 */
  isNew: boolean;
};

/** 값을 자리 번호($n)로 바꿔 넣는 함수. 사용자가 보낸 값은 모두 이걸 거친다 */
type Add = (v: unknown) => string;

// ── 집계식(목록 · 상세 · 정렬 · 줄 조건에서 같이 쓴다) ──
const REVIEW_COUNT = `(select count(*) from reviews r where r.expert_id = p.user_id and not r.is_hidden)`;
const AVG_STARS = `(select avg(r.stars) from reviews r where r.expert_id = p.user_id and not r.is_hidden)`;
// 누적 코멘트: 리뷰 요약(받은 코멘트 수)과 같은 기준
const COMMENT_COUNT = `(select count(*) from orders o where o.expert_id = p.user_id and o.status in ('feedback_completed', 'completed'))`;
/** 찜한 사람 수(웹 v15 프로필 숫자 칸) */
const FAV_COUNT = `(select count(*) from favorites f where f.expert_id = p.user_id)`;
const ACTIVE_SVC = `from expert_services s where s.expert_id = p.user_id and s.status = 'active'`;
const MIN_CRIT = `(select min(s.price_krw) ${ACTIVE_SVC} and s.kind = 'crit')`;
const MAX_CRIT = `(select max(s.price_krw) ${ACTIVE_SVC} and s.kind = 'crit')`;
const HAS_CRIT = `exists (select 1 ${ACTIVE_SVC} and s.kind = 'crit')`;
const HAS_ONLINE = `exists (select 1 ${ACTIVE_SVC} and s.kind = 'lesson' and s.lesson_options->'online' is not null)`;
const HAS_OFFLINE = `exists (select 1 ${ACTIVE_SVC} and s.kind = 'lesson' and s.lesson_options->'offline' is not null)`;
/** 방식(코멘트 · 온라인 · 대면)마다 그 방식 상품이 있는지 */
const HAS_MODE = { comment: HAS_CRIT, online: HAS_ONLINE, offline: HAS_OFFLINE };
/** 평균 회신(시간): 처음 접수(submitted_at)부터 코멘트 도착(delivered_at)까지, 도착한 주문만 */
const REPLY_AVG_HOURS = `(
  select round((avg(extract(epoch from o.delivered_at - o.submitted_at)) / 3600)::numeric, 1)
    from orders o where o.expert_id = p.user_id and o.delivered_at is not null and o.submitted_at is not null)`;
const TEACHING_SCHOOL = `(select sc.name from expert_schools es join schools sc on sc.id = es.school_id
                           where es.expert_id = p.user_id and es.relation = 'teaching'
                             and not coalesce(p.student_view->'off', '[]') ?| array['af:' || sc.name, 'af:' || sc.short_name] order by sc.name limit 1)`;
const OVERSEAS_ALUMNI = `exists (select 1 from expert_schools es join schools sc on sc.id = es.school_id
                                  where es.expert_id = p.user_id and es.relation = 'alumni' and sc.region = 'overseas')`;
/** 오늘(한국 날짜) 기준으로 매일 바뀌는 순서 */
const DAILY_SHUFFLE = `md5(p.user_id::text || (${KST_TODAY})::text)`;

const STATS_COLS = `,
  ${REVIEW_COUNT}::int as review_count,
  round(${AVG_STARS}::numeric, 1)::text as avg_stars,
  ${COMMENT_COUNT}::int as comment_count,
  ${FAV_COUNT}::int as favorite_count,
  ${REPLY_AVG_HOURS}::text as reply_avg_hours,
  ${TEACHING_SCHOOL} as teaching_school,
  p.professor_type,
  ${MIN_CRIT}::text as min_crit,
  ${HAS_CRIT} as has_crit, ${HAS_ONLINE} as has_online, ${HAS_OFFLINE} as has_offline,
  p.reviewed_at`;

type CardRow = ProfileRow & {
  review_count: number;
  avg_stars: string | null;
  comment_count: number;
  favorite_count: number;
  reply_avg_hours: string | null;
  teaching_school: string | null;
  professor_type: string | null;
  min_crit: string | null;
  has_crit: boolean;
  has_online: boolean;
  has_offline: boolean;
  reviewed_at: Date | string | null;
};

type NewExpertPolicy = { maxDays: number; maxComments: number };

function toCard(r: CardRow, newPolicy: NewExpertPolicy | null): ExpertCard {
  const approvedAt = r.reviewed_at ? new Date(r.reviewed_at).getTime() : null;
  const isNew =
    !!newPolicy &&
    ((approvedAt !== null && Date.now() - approvedAt < newPolicy.maxDays * 86_400_000) || r.comment_count < newPolicy.maxComments);
  return {
    ...toPublic(r),
    stats: {
      reviewCount: r.review_count,
      averageStars: r.avg_stars === null ? null : Number(r.avg_stars),
      commentCount: r.comment_count,
      replyAvgHours: r.reply_avg_hours === null ? null : Number(r.reply_avg_hours),
      favoriteCount: r.favorite_count ?? 0,
    },
    teachingSchool: r.teaching_school,
    professorType: r.professor_type,
    minCritPriceKrw: r.min_crit === null ? null : Number(r.min_crit),
    modes: { comment: r.has_crit, online: r.has_online, offline: r.has_offline },
    isNew,
  };
}

/** 정렬 6종 + 기존 정렬. 'recent'(기본)는 최신 등록 순 */
const POPULAR_30D = `(select count(*) from orders o where o.expert_id = p.user_id and o.paid_at > now() - interval '30 days')`;
const SORTS: Record<Exclude<(typeof EXPERT_SORTS)[number], 'recent' | 'default'>, string> = {
  popular: `${POPULAR_30D} desc, ${REVIEW_COUNT} desc`,
  rating: `${AVG_STARS} desc nulls last`,
  reviews: `${REVIEW_COUNT} desc`,
  comments: `${COMMENT_COUNT} desc`,
  price: `${MIN_CRIT} asc nulls last`,
  price_desc: `${MAX_CRIT} desc nulls last`,
  reply_fast: `${REPLY_AVG_HOURS} asc nulls last`,
};

/**
 * 맞춤 추천 점수 가중치(시안 앱 v12 · admin v6 「맞춤 추천」 값). 순서에만 쓰고 화면에 점수를 보이지 않는다.
 * - 단계: 선생님 목표 태그가 맞으면 +40, 태그가 있는데 다르면 −20(태그를 안 적은 선생님은 0)
 * - 방식: 고른 방식마다 그 방식 상품이 있으면 +20, 없으면 −30. 대면만 고르면 대면 가능한 선생님만 남긴다
 * - 곡: 곡 · 작곡가 글자가 선생님 글(직함 · 소개 · 커리큘럼 · 취미 카드 곡 · 판매 중인 노트 곡명/작곡가)에 있으면 +30
 * - 평점: 평균 별점 × 4(최대 +20)
 */
export const FIT_WEIGHTS = { levelMatch: 40, levelMismatch: -20, modeMatch: 20, modeMismatch: -30, piece: 30, perStar: 4 } as const;

/**
 * 곡 입력을 검색어로 나눈다. "작곡가를 많이 지도한 선생님" 데이터(주문 곡명 집계)가 아직 없으므로,
 * 선생님이 직접 쓴 글(레퍼토리 · 커리큘럼 · 소개)과 판매 중인 노트의 곡명 · 작곡가를 글자로 맞춰 본다.
 * 숫자만 있는 말("1번", "op.23")은 너무 흔해 뺀다.
 */
export function pieceTerms(piece: string): string[] {
  return [
    ...new Set(
      piece
        .split(/[\s,·/()]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !/^(no\.?|op\.?)?\d+[번장악]?$/i.test(t)),
    ),
  ].slice(0, 5);
}
const PIECE_TEXT = `concat_ws(' ', p.headline, p.bio, p.curriculum::text, p.hobby_card->>'songs',
  (select string_agg(n.title || ' ' || coalesce(n.composer, ''), ' ') from comment_notes n where n.expert_id = p.user_id and n.status = 'on_sale'))`;

// ── 글자 검색(웹 v17): 띄어쓰기 · 가운뎃점을 무시하고 온보딩에서 적은 칸을 모두 본다 ──
const PUNCT = `'[[:space:]·.,()\\[\\]_/-]+'`;
const normSql = (s: string) => `regexp_replace(lower(${s}), ${PUNCT}, '', 'g')`;
const normTerm = (s: string) => s.toLowerCase().replace(/[\s·.,()[\]_/-]+/g, '');
const careerValues = (path: string) => `(select string_agg(v #>> '{}', ' ') from jsonb_path_query(p.career, '${path}') v)`;
const SEARCH_TEXT = `concat_ws(' ', case when p.anon_status <> 'approved' then concat_ws(' ', u.display_name, p.english_name) end,
  p.headline, case when p.career_line_status = 'verified' then p.career_line end, array_to_string(p.specialties, ' '),
  ${careerValues('$.education[*].school')}, ${careerValues('$.education[*].major')}, ${careerValues('$.teaching[*].school')},
  ${careerValues('$.extraEducation[*].course')}, ${careerValues('$.extraEducation[*].school')},
  ${careerValues('$.awards[*].title')}, ${careerValues('$.judging[*]')}, ${careerValues('$.performing[*]')}, p.career->>'management',
  case p.career->>'degree' when 'un' then '학사' when 'ms' then '석사' when 'dr' then '박사 최고연주자' end,
  case when p.professor_type is not null then '교수' end,
  (select string_agg(case t->>'role' when 'full' then '정교수' when 'assoc' then '부교수 조교수' when 'adjunct' then '겸임교수' when 'lecturer' then '시간강사' when 'arts_school' then '예중 예고 출강' end, ' ')
     from jsonb_array_elements(coalesce(p.career->'teaching', '[]')) t),
  (select string_agg(concat_ws(' ', sc.name, sc.short_name), ' ') from expert_schools es join schools sc on sc.id = es.school_id where es.expert_id = p.user_id),
  (select string_agg(c.name, ' ') from expert_categories ec join categories c on c.id = ec.category_id where ec.expert_id = p.user_id))`;

/** 배우고 싶은 음악 이름 → 선생님 경력 글에서 찾는 말 */
const STYLE_WORDS: [RegExp, string][] = [
  [/^재즈/, '재즈|블루스|보사노바'],
  [/^뉴에이지/, '뉴에이지|OST|드라마'],
  [/^OST/, 'OST|드라마|음악감독'],
  [/^가요 · 힙합/, '가요|힙합|아이돌|음악중심|정규|싱글'],
  [/^가요/, '가요|불후|음악중심|정규|싱글|아이돌|복면가왕'],
  [/^뮤지컬/, '뮤지컬'],
  [/^CCM/, 'CCM|찬양'],
  [/^록/, '록|밴드|인디'],
  [/^트로트/, '트로트'],
  [/^EDM/, 'EDM|일렉트로닉'],
];
const STYLE_TEXT = `concat_ws(' ', p.headline, p.bio, case when p.career_line_status = 'verified' then p.career_line end,
  ${careerValues('$.awards[*].title')}, ${careerValues('$.performing[*]')}, p.career->>'management')`;
function styleHitsSql(styles: string[], add: Add): string | null {
  const words = [...new Set(styles.map((s) => STYLE_WORDS.find(([re]) => re.test(s))?.[1]).filter((w): w is string => !!w))];
  return words.length ? words.map((w) => `(case when ${STYLE_TEXT} ~* ${add(w)} then 1 else 0 end)`).join(' + ') : null;
}

/** 교수진(정교수 · 부교수 · 조교수) 선생님 — 찾기 필터와 관리자 주문 목록이 같이 쓴다. p = expert_profiles */
export const IS_PROFESSOR = `(p.professor_type = 'professor' or exists (select 1 from jsonb_array_elements(coalesce(p.career->'teaching', '[]')) t where t->>'role' in ('full', 'assoc')))`;

const careerSql = (f: (typeof CAREER_FLAGS)[number]): string => {
  if (f === 'professor') return IS_PROFESSOR;
  if (f === 'teaching') {
    return `(jsonb_array_length(coalesce(p.career->'teaching', '[]')) > 0 or exists (select 1 from expert_schools es where es.expert_id = p.user_id and es.relation = 'teaching'))`;
  }
  return `jsonb_array_length(coalesce(p.career->'${f === 'judge' ? 'judging' : 'performing'}', '[]')) > 0`;
};

function fitScoreSql(fit: Fit, add: Add): string | null {
  const parts: string[] = [];
  const W = FIT_WEIGHTS;
  if (fit.level) {
    const tag = fit.level === 'prep' ? 'major' : fit.level;
    parts.push(`(case when ${add(tag)} = any(p.lesson_goals) then ${W.levelMatch}
                      when cardinality(p.lesson_goals) > 0 then ${W.levelMismatch} else 0 end)`);
  }
  for (const m of fit.modes ?? []) parts.push(`(case when ${HAS_MODE[m]} then ${W.modeMatch} else ${W.modeMismatch} end)`);
  const terms = fit.piece ? pieceTerms(fit.piece) : [];
  if (terms.length) {
    const pats = terms.map((t) => `%${t.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    parts.push(`(case when ${PIECE_TEXT} ilike any(${add(pats)}::text[]) then ${W.piece} else 0 end)`);
  }
  if (!parts.length) return null;
  parts.push(`coalesce(${AVG_STARS}, 0) * ${W.perStar}`);
  return parts.join(' + ');
}

/** 고른 필터마다 조건 하나(모두 AND) */
function filterSql(f: ExpertFilters & { categoryId?: string | undefined }, add: Add): string[] {
  const where: string[] = [];
  const thisYear = new Date().getFullYear();
  if (f.q) {
    // 띄어 쓴 말은 모두 들어 있어야(AND)
    for (const term of f.q.split(/\s+/).map(normTerm).filter(Boolean).slice(0, 5)) {
      where.push(`${normSql(SEARCH_TEXT)} like ${add(`%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)}`);
    }
  }
  if (f.degree) {
    const ok = { un: ['un', 'ms', 'dr'], ms: ['ms', 'dr'], dr: ['dr'] }[f.degree];
    where.push(`p.career->>'degree' = any(${add(ok)}::text[])`);
  }
  for (const flag of f.career ?? []) where.push(careerSql(flag));
  if (f.careerAny?.length) where.push(`(${f.careerAny.map(careerSql).join(' or ')})`);
  if (f.degrees?.length) where.push(`p.career->>'degree' = any(${add(f.degrees)}::text[])`);
  if (f.specialties?.length) where.push(`p.specialties && ${add(f.specialties)}::text[]`);
  if (f.learnerAges?.length) where.push(`(cardinality(p.teach_ages) = 0 or p.teach_ages && ${add(f.learnerAges)}::text[])`);
  if (f.stages?.length) {
    const st = `${add(f.stages)}::text[]`;
    where.push(
      f.goal
        ? `coalesce(p.lesson_levels->${add(f.goal)}::text, '[]') ?| ${st}`
        : `exists (select 1 from jsonb_each(coalesce(p.lesson_levels, '{}')) lv where lv.value ?| ${st})`,
    );
  }
  if (f.ageBands?.length) {
    where.push(`(${f.ageBands.map((b) => (b >= 50 ? `p.birth_year <= ${add(thisYear - 50)}` : ageBandSql(b, thisYear, add))).join(' or ')})`);
  }
  for (const m of f.methods ?? []) where.push(HAS_MODE[m]);
  if (f.priceMin !== undefined) where.push(`${MIN_CRIT} >= ${add(f.priceMin)}`);
  if (f.priceMax !== undefined) where.push(`${MIN_CRIT} <= ${add(f.priceMax)}`);
  if (f.schoolId) {
    where.push(`exists (select 1 from expert_schools es where es.expert_id = p.user_id and es.school_id = ${add(f.schoolId)}${
      f.relation ? ` and es.relation = ${add(f.relation)}` : ''
    })`);
  }
  if (f.gender) where.push(`p.gender = ${add(f.gender)}`);
  if (f.teachAge) where.push(`${add(f.teachAge)} = any(p.teach_ages)`);
  if (f.ageBand) where.push(ageBandSql(f.ageBand, thisYear, add));
  if (f.professorOnly) where.push(`p.professor_type is not null`);
  if (f.verifiedOnly) where.push(`exists (select 1 from expert_documents d where d.expert_id = p.user_id and d.status = 'verified')`);
  if (f.genre) {
    where.push(`exists (select 1 from expert_categories ec join categories c on c.id = ec.category_id
                         where ec.expert_id = p.user_id and c.genre = ${add(f.genre)})`);
  }
  if (f.categoryId) {
    const ph = add(f.categoryId);
    where.push(`exists (
      select 1 from expert_categories ec join categories c on c.id = ec.category_id
       where ec.expert_id = p.user_id and (c.id = ${ph} or c.parent_id = ${ph}))`);
  }
  if (f.goal) where.push(`${add(f.goal)} = any(p.lesson_goals)`);
  if (f.sido) where.push(`p.offline_sido = ${add(f.sido)}`);
  if (f.sigungu) where.push(`p.offline_sigungu = ${add(f.sigungu)}`);
  if (f.favoritesOf) where.push(`exists (select 1 from favorites f where f.user_id = ${add(f.favoritesOf)} and f.expert_id = p.user_id)`);
  // 맞춤 추천에서 대면만 고르면 대면 가능한 선생님만 남긴다
  if (f.fit?.modes?.length === 1 && f.fit.modes[0] === 'offline') where.push(HAS_OFFLINE);
  return where;
}

/** 나이대(20 = 20대): 올해 기준 출생연도 범위 */
const ageBandSql = (band: number, thisYear: number, add: Add) => `p.birth_year between ${add(thisYear - band - 9)} and ${add(thisYear - band)}`;

/** 홈 큐레이션 줄의 조건. 기준은 정책값이고, 정하지 않았으면 그 줄을 비운다(false) */
function segmentSql(segment: (typeof SEGMENTS)[number], policy: { newExpert: NewExpertPolicy | null; lovedMinReviews: unknown }, add: Add): string {
  switch (segment) {
    case 'major': // 입시 · 콩쿠르 · 유학 준비: 전공 레슨 태그 또는 해외 학교 출신
      return `('major' = any(p.lesson_goals) or ${OVERSEAS_ALUMNI})`;
    case 'beginner': // 초보자에게 잘 맞는: 취미 태그
      return `'hobby' = any(p.lesson_goals)`;
    case 'offline':
      return HAS_OFFLINE;
    case 'loved': // 후기가 많은 선생님
      return typeof policy.lovedMinReviews === 'number' ? `${REVIEW_COUNT} >= ${add(policy.lovedMinReviews)}` : 'false';
    case 'new': // 새로 합류: 승인 후 maxDays일 안 또는 누적 코멘트 maxComments건 미만
      return policy.newExpert
        ? `((p.reviewed_at > now() - make_interval(days => ${add(policy.newExpert.maxDays)}::int)) or ${COMMENT_COUNT} < ${add(policy.newExpert.maxComments)})`
        : 'false';
  }
}

/** 순서에 쓰는 값들(앞의 것이 같으면 다음 것). 비어 있으면 최신 등록 순 */
function orderSql(opts: ExpertFilters & { categoryId?: string | undefined }, add: Add): { score: string | null; parts: string[] } {
  const score = opts.fit ? fitScoreSql(opts.fit, add) : null;
  const hits = opts.styles?.length ? styleHitsSql(opts.styles, add) : null;
  const sorted = opts.sort && opts.sort !== 'recent' && opts.sort !== 'default' ? SORTS[opts.sort] : null;
  // 관리자가 정한 순서: 정렬을 안 골랐을 때(default)의 순서이면서, 인기 · 맞춤 순에서 같은 값끼리의 순서
  const ordered =
    opts.categoryId && (opts.sort === 'default' || opts.sort === 'popular')
      ? `(select eo.position from expert_orders eo where eo.category_id = ${add(opts.categoryId)} and eo.expert_id = p.user_id) asc nulls last`
      : null;
  // '새로 합류' 줄은 매일 섞는다
  const shuffle = opts.segment === 'new' ? DAILY_SHUFFLE : null;
  const parts = [sorted, hits ? `(${hits}) desc` : null, score ? `fit_score desc` : null, shuffle, ordered];
  return { score, parts: parts.filter((x): x is string => x !== null) };
}

/**
 * 승인된 선생님 목록. 분야를 주면 그 분야와 바로 아래 분야의 선생님만.
 * 기본 순서는 최신 등록. 정렬 · 맞춤 추천 · '새로 합류' 줄(매일 섞기)은 한 쪽만 준다(더 보기 없음).
 */
export async function listPublicExperts(
  db: SqlExecutor,
  opts: {
    categoryId?: string | undefined;
    limit: number;
    cursor?: Cursor | undefined;
    /** 건너뛸 수. 정렬한 목록은 cursor 대신 이 값으로 이어 받는다(nextOffset) */
    offset?: number | undefined;
    /** 조건에 맞는 선생님이 모두 몇 명인지도 준다 */
    count?: boolean | undefined;
  } & ExpertFilters,
): Promise<{ experts: ExpertCard[]; nextCursor: string | null; nextOffset: number | null; total?: number }> {
  const params: unknown[] = [opts.limit + 1];
  const add: Add = (v) => (params.push(v), `$${params.length}`);
  // 이 목록에서 쓰는 정책값은 한 번에 읽는다
  const curation = await getSettings(db, ['curation_new_expert', 'curation_loved_min_reviews']);
  const newPolicy = curation.curation_new_expert as NewExpertPolicy | null;
  const where = [PUBLIC_WHERE, ...filterSql(opts, add)];
  if (opts.segment) where.push(segmentSql(opts.segment, { newExpert: newPolicy, lovedMinReviews: curation.curation_loved_min_reviews }, add));

  // 명수는 순서 · 쪽수와 상관없는 조건까지만 세고($1은 limit 자리), 그 뒤에 순서용 값을 더한다
  const total = opts.count
    ? (await db.query<{ n: number }>(`select count(*)::int as n ${PROFILE_FROM} where $1::int is not null and ${where.join(' and ')}`, [...params])).rows[0]!.n
    : undefined;
  const { score, parts } = orderSql(opts, add);
  const onePage = parts.length > 0 || opts.sort === 'default' || opts.offset !== undefined;
  if (opts.cursor && !onePage) {
    where.push(`(p.created_at, p.user_id) < (${add(opts.cursor.createdAt)}::timestamptz, ${add(opts.cursor.id)}::uuid)`);
  }
  const offset = opts.offset ?? 0;
  const sql = `select ${PROFILE_COLS}${STATS_COLS}${score ? `, (${score}) as fit_score` : ''} ${PROFILE_FROM}
    where ${where.join(' and ')} order by ${[...parts, 'p.created_at desc', 'p.user_id desc'].join(', ')} limit $1${offset ? ` offset ${add(offset)}` : ''}`;
  const { rows } = await db.query<CardRow>(sql, params);
  const cards = rows.slice(0, opts.limit).map((r) => toCard(r, newPolicy));
  const extra = total === undefined ? {} : { total };
  const more = rows.length > opts.limit;
  if (onePage) return { experts: cards, nextCursor: null, nextOffset: more ? offset + opts.limit : null, ...extra };
  const last = rows[opts.limit - 1];
  const nextCursor = more && last ? encodeCursor({ createdAt: last.created_key, id: last.user_id }) : null;
  return { experts: cards, nextCursor, nextOffset: more ? opts.limit : null, ...extra };
}

/** 분야(악기)별 선생님 수: 승인돼 목록에 나오는 선생님만 센다. 선생님 찾기의 악기 고르기가 선생님이 있는 악기만 보여 주는 데 쓴다 */
export async function listExpertCategoryCounts(db: SqlExecutor) {
  const { rows } = await db.query<{ category_id: string; n: number }>(
    `select ec.category_id, count(*)::int as n
       from expert_categories ec
       join expert_profiles p on p.user_id = ec.expert_id
       join users u on u.id = p.user_id
      where ${PUBLIC_WHERE}
      group by 1`,
  );
  return rows.map((r) => ({ categoryId: r.category_id, expertCount: r.n }));
}

/** 대면 지역 목록(필터 셀렉트용): 승인된 선생님이 고른 시/도 · 구와 인원 */
export async function listOfflineRegions(db: SqlExecutor) {
  const { rows } = await db.query<{ sido: string; sigungu: string | null; n: number }>(
    `select p.offline_sido as sido, p.offline_sigungu as sigungu, count(*)::int as n
       from expert_profiles p join users u on u.id = p.user_id
      where ${PUBLIC_WHERE} and p.offline_sido is not null
      group by 1, 2 order by 1, 2 nulls first`,
  );
  return rows.map((r) => ({ sido: r.sido, sigungu: r.sigungu, expertCount: r.n }));
}

/**
 * 서비스 안내에 쓰는 정책값(웹 v4 #8). 화면 문구의 숫자는 여기서 받아 그린다 — 값이 없으면 null(그 줄을 숨김).
 * 아직 없는 키(분당 추가요금 등)는 다른 작업에서 생기면 그대로 내려간다.
 */
export const GUIDE_POLICY_KEYS = [
  'order_feedback_deadline_hours',
  'order_auto_confirm_days',
  'order_followup_days',
  'comment_fix_request_days',
  'lesson_free_cancel_hours',
  'lesson_room_open_before_min',
  'lesson_room_close_after_min',
  'crit_included_minutes',
  'crit_upload_before_pay',
] as const;

export type ExpertDetail = ExpertCard & {
  /**
   * 취미 카드(취미 태그가 있을 때만): 후기 말은 리뷰 태그 상위 3개.
   * 취미 코멘트 별도 가격은 없앴다(2026-12-16 사용자) — 코멘트는 상품마다 그 상품 가격 하나로만 판다.
   */
  hobby: { reviewWords: string[] } | null;
  policies: Record<string, unknown>;
};

/** 여러 선생님의 목록 카드(후기 · 평점 포함). 승인이 풀린 선생님은 빠진다 */
export async function getExpertCards(db: SqlExecutor, ids: string[]): Promise<Map<string, ExpertCard>> {
  if (!ids.length) return new Map();
  const newPolicy = await getSetting<NewExpertPolicy>(db, 'curation_new_expert');
  const { rows } = await db.query<CardRow>(`select ${PROFILE_COLS}${STATS_COLS} ${PROFILE_FROM} where p.user_id = any($1::uuid[]) and ${PUBLIC_WHERE}`, [ids]);
  return new Map(rows.map((r) => [r.user_id, toCard(r, newPolicy)]));
}

export async function getPublicExpertDetail(db: Db, id: string): Promise<ExpertDetail | null> {
  // 프로필 행과 이 화면의 정책값(새로 합류 기준 · 서비스 안내)을 한꺼번에 읽는다(쿼리를 동시에 보내므로 tx가 아닌 db로만)
  const [rowRes, settings] = await Promise.all([
    db.query<CardRow>(`select ${PROFILE_COLS}${STATS_COLS} ${PROFILE_FROM} where p.user_id = $1 and ${PUBLIC_WHERE}`, [id]),
    getSettings(db, ['curation_new_expert', ...GUIDE_POLICY_KEYS]),
  ]);
  const row = rowRes.rows[0];
  if (!row) return null;
  const card = toCard(row, settings.curation_new_expert as NewExpertPolicy | null);
  let hobby: ExpertDetail['hobby'] = null;
  if (card.lessonGoals.includes('hobby')) {
    const tags = await db.query<{ tag: string }>(
      `select t as tag from reviews r cross join unnest(r.tags) t
        where r.expert_id = $1 and not r.is_hidden group by t order by count(*) desc, t limit 3`,
      [id],
    );
    hobby = { reviewWords: tags.rows.map((r) => r.tag) };
  }
  const policies = Object.fromEntries(GUIDE_POLICY_KEYS.map((k) => [k, settings[k]]));
  return { ...card, hobby, policies };
}
