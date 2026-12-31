import { ApiError } from '../../lib/errors.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { getSetting } from '../../lib/settings.js';
import { attachReferrer } from '../referrals/service.js';
import { maskName } from './publicName.js';
import { CAREER_NEXT_COLS, applyCareerNext, careerCols, ownCareer } from './careerReview.js';
import type { CareerNextRow, CareerReview } from './careerReview.js';
import { BUSINESS_COLS, requireBusiness, toBusiness } from './business.js';
import type { ExpertBusiness } from './business.js';
import { HEADLINE_MAX } from './profileFields.js';
import type { Career, Curriculum, HobbyCard, LessonGoal, OfflineRegion, TeachAge } from './profileFields.js';
import { resolveStudentView, visibleCareer } from './studentView.js';
import type { ShownItem, StudentView } from './studentView.js';

export type ExpertStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended';

/** genre: 음악 분야의 장르(classical · popular · gugak) — 프로필 작은 줄 "클래식 피아노"에 쓴다 */
type CategoryRef = { id: string; slug: string; name: string; genre: string | null };

export type OwnExpertProfile = {
  id: string;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  reviewNote: string | null;
  categories: CategoryRef[];
  /** 관리자가 확인한 경력 서류가 하나 이상 있음('경력 확인됨') */
  verified: boolean;
  lessonGoals: LessonGoal[];
  teachAges: TeachAge[];
  offlineRegion: OfflineRegion | null;
  curriculum: Curriculum | null;
  hobbyCard: HobbyCard | null;
  // 앱 v14 가입 · 프로필 v13
  englishName: string | null;
  lessonLevels: Partial<Record<LessonGoal, string[]>> | null;
  lessonModes: ('comment' | 'online' | 'offline')[];
  career: Career | null;
  careerLine: string | null;
  /** 대표 경력 한 줄 확인 상태(admin v7). 공개 화면에는 verified일 때만 한 줄이 보인다 */
  careerLineStatus: CareerLineStatus;
  /** 수정 요청 때 운영팀이 남긴 말 */
  careerLineNote: string | null;
  specialties: string[];
  teachingStyle: string | null;
  gender: 'female' | 'male' | null;
  birthYear: number | null;
  /** 이름 가리기 승인(공개 화면: 이름 "윤OO", 사진 숨김) */
  anonymous: boolean;
  /** 프로필 사진(웹 v15 가입 1단계). 공개 화면은 GET /experts/:id/photo로 본다. 이름을 가렸으면 공개 화면에서 null */
  photoId: string | null;
  /** 소개(랜딩) 화면에 프로필 사진을 쓰는 데 동의했는지(선택). 공개 화면에서는 사진이 있고 이름을 안 가렸을 때만 true */
  landingPhoto: boolean;
  /** 학생 화면마다 무엇을 보일지 고른 값(웹 v17). 본인에게만 준다. null이면 기본값 */
  studentView: StudentView | null;
};

/** 공개 프로필: 심사 정보 · 고른 취미 가격(계산된 가격만 따로 보여 준다)은 뺀다. */
export type PublicExpert = Omit<OwnExpertProfile, 'status' | 'reviewNote' | 'birthYear' | 'careerLineStatus' | 'careerLineNote' | 'studentView'> & {
  /** 선생님 카드에 보일 경력(3개까지) · 상세 맨 위 이름 아래에 보일 경력(4개까지). 선생님이 고른 것, 안 골랐으면 기본값 */
  cardItems: ShownItem[];
  heroItems: ShownItem[];
};

export type CareerLineStatus = 'none' | 'pending' | 'verified' | 'fix_requested';

export type ProfileInput = {
  displayName?: string | undefined;
  headline?: string | undefined;
  bio?: string | undefined;
  categoryIds?: string[] | undefined;
  lessonGoals?: LessonGoal[] | undefined;
  curriculum?: Curriculum | null | undefined;
  teachAges?: TeachAge[] | undefined;
  hobbyCard?: HobbyCard | null | undefined;
  hobbyPriceKrw?: number | null | undefined;
  offlineRegion?: { sido: string; sigungu?: string | undefined } | null | undefined;
  englishName?: string | null | undefined;
  lessonLevels?: Partial<Record<LessonGoal, string[]>> | null | undefined;
  lessonModes?: ('comment' | 'online' | 'offline')[] | undefined;
  career?: Career | null | undefined;
  careerLine?: string | null | undefined;
  specialties?: string[] | undefined;
  teachingStyle?: string | null | undefined;
  gender?: 'female' | 'male' | null | undefined;
  birthYear?: number | null | undefined;
  landingPhoto?: boolean | undefined;
  studentView?: StudentView | null | undefined;
  /** 초대코드(선생님을 추천한 분). 심사 신청 전에만, 한 번 정하면 바꾸지 않는다 */
  referralCode?: string | undefined;
};

/** 본인에게만 보이는 것: 추천한 분 · 사전 등록 선생님인지 */
export type MyExpertProfile = OwnExpertProfile & {
  referrer: { displayName: string | null } | null;
  preregistered: boolean;
  /** 사업자 정보(토스 입점 조건, 본인만 봄). 아직 안 넣었으면 null */
  business: ExpertBusiness | null;
  /** 승인된 뒤 고친 학력 · 경력을 운영팀이 확인하는 중(returned = 사유와 함께 되돌아옴). 이때 career는 고친 내용이다 */
  careerReview: CareerReview | null;
};

/** 선생님 사전 등록을 받는 중인지(출시 전). 정책값이 없거나 꺼져 있으면 false */
export async function preregistrationOpen(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'teacher_preregistration_open')) === true;
}


export type ProfileRow = {
  user_id: string;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  review_note: string | null;
  categories: CategoryRef[] | null;
  created_key: string;
  verified: boolean;
  lesson_goals: LessonGoal[];
  teach_ages: TeachAge[];
  offline_sido: string | null;
  offline_sigungu: string | null;
  curriculum: Curriculum | null;
  hobby_card: HobbyCard | null;
  english_name: string | null;
  lesson_levels: Partial<Record<LessonGoal, string[]>> | null;
  lesson_modes: ('comment' | 'online' | 'offline')[] | null;
  career: Career | null;
  career_line: string | null;
  career_line_status: CareerLineStatus;
  career_line_note: string | null;
  specialties: string[] | null;
  teaching_style: string | null;
  gender: 'female' | 'male' | null;
  birth_year: number | null;
  anon_status: string;
  photo_file_id: string | null;
  landing_photo: boolean;
  student_view: StudentView | null;
};

export const PROFILE_COLS = `
         p.user_id, u.display_name, p.headline, p.bio, p.status, p.review_note, p.created_at::text as created_key,
         p.lesson_goals, p.teach_ages, p.offline_sido, p.offline_sigungu, p.curriculum, p.hobby_card,
         p.english_name, p.lesson_levels, p.lesson_modes, p.career, p.career_line, p.career_line_status, p.career_line_note, p.specialties, p.teaching_style, p.gender, p.birth_year, p.anon_status, p.photo_file_id, p.student_view,
         p.landing_photo_agreed_at is not null as landing_photo,
         coalesce((
           select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'genre', c.genre)
                           order by pc.sort_order, c.sort_order, c.name)
             from expert_categories ec
             join categories c on c.id = ec.category_id
             left join categories pc on pc.id = c.parent_id
            where ec.expert_id = p.user_id
         ), '[]') as categories,
         exists (select 1 from expert_documents d where d.expert_id = p.user_id and d.status = 'verified') as verified`;
export const PROFILE_FROM = `
    from expert_profiles p
    join users u on u.id = p.user_id`;
const PROFILE_SELECT = `select ${PROFILE_COLS} ${PROFILE_FROM}`;

function toOwn(r: ProfileRow): OwnExpertProfile {
  return {
    id: r.user_id,
    displayName: r.display_name,
    headline: r.headline,
    bio: r.bio,
    status: r.status,
    reviewNote: r.review_note,
    categories: r.categories ?? [],
    verified: r.verified,
    lessonGoals: r.lesson_goals ?? [],
    teachAges: r.teach_ages ?? [],
    offlineRegion: r.offline_sido ? { sido: r.offline_sido, sigungu: r.offline_sigungu } : null,
    curriculum: r.curriculum,
    hobbyCard: r.hobby_card,
    englishName: r.english_name,
    lessonLevels: r.lesson_levels,
    lessonModes: r.lesson_modes ?? [],
    career: r.career,
    careerLine: r.career_line,
    careerLineStatus: r.career_line_status,
    careerLineNote: r.career_line_note,
    specialties: r.specialties ?? [],
    teachingStyle: r.teaching_style,
    gender: r.gender,
    birthYear: r.birth_year,
    anonymous: r.anon_status === 'approved',
    photoId: r.photo_file_id ?? null,
    landingPhoto: r.landing_photo,
    studentView: r.student_view,
  };
}

export function toPublic(r: ProfileRow): PublicExpert {
  // 태어난 해는 공개하지 않는다(나이대만 경력 정보에서)
  const { status: _s, reviewNote: _n, birthYear: _b, careerLineStatus: cls, careerLineNote: _cn, studentView: view, ...rest } = toOwn(r);
  // 대표 경력 한 줄은 운영팀이 확인한 것만 공개(admin v7)
  if (cls !== 'verified') rest.careerLine = null;
  const { card, chips } = resolveStudentView(rest.career, view);
  const pub: PublicExpert = { ...rest, cardItems: card, heroItems: chips };
  // 선생님이 학생 화면에서 뺀 것은 아예 내려주지 않는다(화면에서만 가리지 않게)
  pub.career = visibleCareer(rest.career, view);
  if (view?.en === false) pub.englishName = null;
  if (view?.off?.includes('intro')) pub.bio = pub.teachingStyle = null;
  if (pub.anonymous) {
    pub.displayName = maskName(pub.displayName);
    pub.englishName = null;
    pub.photoId = null;
  }
  if (!pub.photoId) pub.landingPhoto = false;
  return pub;
}

export async function getOwnProfile(db: SqlExecutor, userId: string): Promise<MyExpertProfile | null> {
  const row = (
    await db.query<
      ProfileRow & CareerNextRow & {
        referrer_id: string | null;
        referrer_name: string | null;
        preregistered: boolean;
        biz_number: string | null;
        biz_name: string | null;
        biz_owner: string | null;
        biz_file_id: string | null;
        biz_verified_at: string | null;
      }
    >(
      `select ${PROFILE_COLS}, ${CAREER_NEXT_COLS}, p.referred_by as referrer_id, ru.display_name as referrer_name, p.preregistered, ${BUSINESS_COLS}
         ${PROFILE_FROM}
         left join users ru on ru.id = p.referred_by
        where p.user_id = $1`,
      [userId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    ...toOwn(row),
    ...ownCareer(row),
    referrer: row.referrer_id ? { displayName: row.referrer_name } : null,
    preregistered: row.preregistered,
    business: toBusiness(row),
  };
}

/** 켜져 있는 카테고리만 받는다. 하나라도 없거나 꺼져 있으면 거부. */
async function replaceCategories(tx: SqlExecutor, userId: string, categoryIds: string[]) {
  const unique = [...new Set(categoryIds)];
  if (unique.length > 0) {
    const found = await tx.query<{ n: number }>(
      'select count(*)::int as n from categories where id = any($1::uuid[]) and is_active',
      [unique],
    );
    if (found.rows[0]?.n !== unique.length) {
      throw new ApiError(400, 'validation', '없는 분야가 들어 있어요.');
    }
  }
  // 빼려는 분야에 판매 중인 상품이 있으면 막는다(분야만 빠지고 상품은 계속 팔리지 않게)
  const selling = (
    await tx.query<{ name: string }>(
      `select distinct c.name from expert_services s join categories c on c.id = s.category_id
        where s.expert_id = $1 and s.status = 'active' and s.category_id <> all($2::uuid[])
          and exists (select 1 from expert_categories ec where ec.expert_id = $1 and ec.category_id = s.category_id) order by c.name`,
      [userId, unique],
    )
  ).rows.map((r) => r.name);
  if (selling.length) throw new ApiError(409, 'expert.category_in_use', `판매 중인 상품이 있는 분야는 뺄 수 없어요(${selling.join(' · ')}). 상품을 먼저 멈춰 주세요.`);
  await tx.query('delete from expert_categories where expert_id = $1', [userId]);
  if (unique.length > 0) {
    await tx.query(
      'insert into expert_categories (expert_id, category_id) select $1, unnest($2::uuid[])',
      [userId, unique],
    );
  }
}

async function applyInput(tx: SqlExecutor, userId: string, input: ProfileInput) {
  if (input.displayName !== undefined) {
    await tx.query('update users set display_name = $2 where id = $1', [userId, input.displayName]);
  }
  if (input.headline !== undefined && [...input.headline].length > HEADLINE_MAX) {
    // 예전에 길게 적어 둔 소개를 그대로 다시 보내는 것은 받는다(다른 칸만 고칠 때 막히지 않게). 새로 적는 글만 24자까지
    const prev = (await tx.query<{ headline: string | null }>('select headline from expert_profiles where user_id = $1', [userId])).rows[0];
    if (prev?.headline !== input.headline) throw new ApiError(400, 'expert.headline_too_long', `한 줄 소개는 ${HEADLINE_MAX}자까지 적을 수 있어요.`);
  }
  if (input.headline !== undefined || input.bio !== undefined) {
    await tx.query(
      `update expert_profiles
          set headline = case when $2 then $3 else headline end,
              bio      = case when $4 then $5 else bio end
        where user_id = $1`,
      [userId, input.headline !== undefined, input.headline ?? null, input.bio !== undefined, input.bio ?? null],
    );
  }
  if (input.categoryIds !== undefined) await replaceCategories(tx, userId, input.categoryIds);
  const cols: [string, unknown][] = [];
  const json = (v: unknown) => (v === null ? null : JSON.stringify(v));
  if (input.lessonGoals !== undefined) cols.push(['lesson_goals', [...new Set(input.lessonGoals)]]);
  if (input.teachAges !== undefined) cols.push(['teach_ages', [...new Set(input.teachAges)]]);
  if (input.curriculum !== undefined) cols.push(['curriculum', json(input.curriculum)]);
  if (input.hobbyCard !== undefined) cols.push(['hobby_card', json(input.hobbyCard)]);
  if (input.englishName !== undefined) cols.push(['english_name', input.englishName || null]);
  if (input.lessonLevels !== undefined) cols.push(['lesson_levels', json(input.lessonLevels)]);
  if (input.lessonModes !== undefined) cols.push(['lesson_modes', [...new Set(input.lessonModes)]]);
  cols.push(...(await careerCols(tx, userId, input)));
  if (input.careerLine !== undefined) {
    // 바뀐 때만 다시 확인 대기로(같은 값 저장은 상태 유지)
    const line = input.careerLine || null;
    const prev = (await tx.query<{ career_line: string | null }>('select career_line from expert_profiles where user_id = $1', [userId])).rows[0];
    if (!prev || prev.career_line !== line) {
      cols.push(['career_line', line]);
      cols.push(['career_line_status', line ? 'pending' : 'none']);
      cols.push(['career_line_note', null]);
    }
  }
  if (input.specialties !== undefined) cols.push(['specialties', [...new Set(input.specialties)]]);
  if (input.teachingStyle !== undefined) cols.push(['teaching_style', input.teachingStyle || null]);
  if (input.gender !== undefined) cols.push(['gender', input.gender]);
  if (input.birthYear !== undefined) cols.push(['birth_year', input.birthYear]);
  if (input.offlineRegion !== undefined) {
    cols.push(['offline_sido', input.offlineRegion?.sido ?? null]);
    cols.push(['offline_sigungu', input.offlineRegion?.sigungu ?? null]);
  }
  if (input.landingPhoto !== undefined) {
    // 동의한 때를 남긴다. 이미 동의한 상태로 다시 저장하면 처음 시각 그대로
    await tx.query(
      'update expert_profiles set landing_photo_agreed_at = case when $2 then coalesce(landing_photo_agreed_at, now()) end where user_id = $1',
      [userId, input.landingPhoto],
    );
  }
  if (cols.length) {
    await tx.query(
      `update expert_profiles set ${cols.map(([c], i) => `${c} = $${i + 2}`).join(', ')} where user_id = $1`,
      [userId, ...cols.map(([, v]) => v)],
    );
  }
}

/** 전문가 프로필을 처음 만든다. 작성 중(draft)으로 시작하고, 검토 요청은 따로 한다. */
export async function createProfile(db: Db, userId: string, input: ProfileInput): Promise<MyExpertProfile> {
  await db.transaction(async (tx) => {
    const inserted = await tx.query<{ user_id: string }>(
      'insert into expert_profiles (user_id) values ($1) on conflict do nothing returning user_id',
      [userId],
    );
    if (!inserted.rows[0]) throw new ApiError(409, 'expert.exists', '이미 전문가 프로필이 있어요.');
    await applyInput(tx, userId, input);
    if (input.referralCode) await attachReferrer(tx, userId, input.referralCode);
  });
  return (await getOwnProfile(db, userId))!;
}

/**
 * 프로필을 고친다. 검토 중에는 관리자가 보는 내용이 바뀌지 않게 막고, 정지된 프로필도 막는다.
 * 승인된 뒤 고쳐도 승인 상태는 그대로 두고, 학력 · 경력만 운영팀이 확인할 때까지 예전 내용을 보인다(careerReview.ts).
 */
export async function updateProfile(db: Db, userId: string, input: ProfileInput): Promise<MyExpertProfile> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus }>('select status from expert_profiles where user_id = $1 for update', [
        userId,
      ])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status === 'pending') throw new ApiError(409, 'expert.under_review', '검토 중에는 고칠 수 없어요.');
    if (cur.status === 'suspended') throw new ApiError(403, 'expert.suspended', '정지된 프로필이에요.');
    await applyInput(tx, userId, input);
    if (input.referralCode) await attachReferrer(tx, userId, input.referralCode);
  });
  return (await getOwnProfile(db, userId))!;
}

/**
 * 작성 중이거나 반려된 프로필을 관리자 검토로 보낸다. 소개 한 줄과 분야 하나 이상이 있어야 한다.
 * 정책값 teacher_preregistration_open이 켜져 있으면 사전 등록 선생님으로 표시한다(혜택은 미정).
 */
export async function submitProfile(db: Db, userId: string): Promise<MyExpertProfile> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus; name: string | null; headline: string | null; goals: number; modes: number; n: number }>(
        `select p.status, u.display_name as name, p.headline,
                cardinality(p.lesson_goals) as goals, cardinality(p.lesson_modes) as modes,
                (select count(*)::int from expert_categories ec where ec.expert_id = p.user_id) as n
           from expert_profiles p join users u on u.id = p.user_id where p.user_id = $1 for update of p`,
        [userId],
      )
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'draft' && cur.status !== 'rejected') {
      throw new ApiError(409, 'expert.not_submittable', '지금은 검토를 요청할 수 없어요.');
    }
    // 가입 7단계 필수: 이름 · 한 줄 소개(12.27 시안부터 필수) · 가르치는 분야 · 레슨 대상 · 레슨 방식(가격 · 시간은 승인 뒤)
    const missing = [
      !cur.name?.trim() && '이름',
      !cur.headline?.trim() && '한 줄 소개',
      cur.n === 0 && '가르치는 분야',
      cur.goals === 0 && '레슨 대상',
      cur.modes === 0 && '레슨 방식',
    ].filter(Boolean);
    if (missing.length) throw new ApiError(400, 'expert.incomplete', `${missing.join(' · ')} 항목을 먼저 채워 주세요.`);
    // 사업자등록증이 있는 선생님만 입점(토스페이먼츠 입점 조건, 정책값 teacher_business_required)
    await requireBusiness(tx, userId, '사업자등록증과 사업자 정보를 먼저 올려 주세요.');
    // 출시 전(사전 등록 받는 중)에 낸 신청이면 사전 등록 선생님으로 표시한다. 한 번 표시되면 그대로
    const open = await preregistrationOpen(tx);
    await tx.query(
      `update expert_profiles
          set status = 'pending',
              preregistered = preregistered or $2,
              preregistered_at = case when preregistered then preregistered_at when $2 then now() else null end
        where user_id = $1`,
      [userId, open],
    );
    await applyCareerNext(tx, userId);
    // 가입 임시저장은 제출하면 지운다(웹 v15)
    await tx.query('delete from expert_onboarding_drafts where user_id = $1', [userId]);
  });
  return (await getOwnProfile(db, userId))!;
}

/** 학생에게 보이고 새 주문을 받을 수 있는 선생님: 승인됨 · 노출 중지 아님 · 계정 정상 */
export const PUBLIC_WHERE = `p.status = 'approved' and p.hidden_at is null and u.status = 'active'`;

export async function getPublicExpert(db: SqlExecutor, id: string): Promise<PublicExpert | null> {
  const row = (await db.query<ProfileRow>(`${PROFILE_SELECT} where p.user_id = $1 and ${PUBLIC_WHERE}`, [id]))
    .rows[0];
  return row ? toPublic(row) : null;
}

/** 여러 선생님을 한 번에(없거나 공개가 아니면 빠진다) */
