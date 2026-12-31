// 선생님 심사: 심사 목록 · 승인/반려 · 자격 해제. 관리자 API(admin/routes.ts)와 테스트 선생님 자동 승인이 쓴다.
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { notify } from '../notifications/notify.js';
import { BUSINESS_COLS, requireBusiness, toBusiness } from './business.js';
import type { ExpertBusiness } from './business.js';
import type { ExpertStatus } from './service.js';
import { cancelCritDrafts, critDraftSql } from '../orders/orderStates.js';

export type ReviewItem = {
  id: string;
  email: string | null;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  reviewNote: string | null;
  categories: { id: string; slug: string; name: string; genre: string | null }[];
  /** 올린 경력 서류 수 · 확인한 수 */
  documents: { total: number; verified: number };
  createdAt: string;
  updatedAt: string;
  /** 운영자가 노출을 중지한 시각 · 사유. null이면 공개 */
  hiddenAt: string | null;
  hiddenReason: string | null;
  /** 출시 전 사전 등록 선생님(혜택은 미정) */
  preregistered: boolean;
  preregisteredAt: string | null;
  /** 이 선생님을 추천한 사람(추천 보상 대상) */
  referrer: { id: string; displayName: string | null; email: string | null } | null;
  /** 사업자 정보(토스 입점 조건). 없으면 null — 정책이 켜져 있으면 승인할 수 없다 */
  business: ExpertBusiness | null;
  /** 프로필 항목(웹 v4): 심사 때 같이 본다 */
  profileFields: {
    lessonGoals: string[];
    teachAges: string[];
    offlineRegion: { sido: string; sigungu: string | null } | null;
    curriculum: unknown;
    hobbyCard: unknown;
    schools: { name: string; relation: string; status: string | null; detail: string | null }[];
  };
  /** 가입 7단계 항목(웹 v15) + 시작 준비 3단계(승인 뒤). 심사 · 상세에서 같이 본다 */
  onboarding: {
    englishName: string | null;
    gender: string | null;
    birthYear: number | null;
    lessonLevels: unknown;
    teachingStyle: string | null;
    specialties: string[];
    career: unknown;
    hasPhoto: boolean;
    landingPhoto: boolean;
    contact: { phone: string | null; email: string | null; emailPublic: boolean };
    setup: { hasProduct: boolean; hasAccount: boolean; hasNote: boolean };
  };
};

type ReviewRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  headline: string | null;
  bio: string | null;
  status: ExpertStatus;
  review_note: string | null;
  categories: ReviewItem['categories'];
  created_at: string;
  updated_at: string;
  hidden_at: string | null;
  hidden_reason: string | null;
  preregistered: boolean;
  preregistered_at: string | null;
  referrer_id: string | null;
  referrer_name: string | null;
  referrer_email: string | null;
  lesson_goals: string[];
  teach_ages: string[];
  offline_sido: string | null;
  offline_sigungu: string | null;
  curriculum: unknown;
  hobby_card: unknown;
  schools: ReviewItem['profileFields']['schools'];
  documents: ReviewItem['documents'];
  biz_number: string | null;
  biz_name: string | null;
  biz_owner: string | null;
  biz_file_id: string | null;
  biz_verified_at: string | null;
  english_name: string | null;
  gender: string | null;
  birth_year: number | null;
  lesson_levels: unknown;
  teaching_style: string | null;
  specialties: string[] | null;
  career: unknown;
  has_photo: boolean;
  landing_photo: boolean;
  contact_phone: string | null;
  contact_email: string | null;
  contact_email_public: boolean;
  has_product: boolean;
  has_account: boolean;
  has_note: boolean;
};

/** 상태별 전문가 프로필. 검토 대기는 먼저 요청한 순서(오래된 것부터). */
export async function listExpertsForReview(
  db: SqlExecutor,
  status: ExpertStatus,
  limit: number,
  opts: { preregisteredOnly?: boolean } = {},
) {
  const { rows } = await db.query<ReviewRow>(
    `select p.user_id, u.email, u.display_name, p.headline, p.bio, p.status, p.review_note,
            p.created_at::text as created_at, p.updated_at::text as updated_at, p.hidden_at::text as hidden_at, p.hidden_reason,
            p.preregistered, p.preregistered_at::text as preregistered_at, ${BUSINESS_COLS}, p.referred_by as referrer_id, ru.display_name as referrer_name, ru.email as referrer_email,
            coalesce((select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'genre', c.genre) order by c.slug)
                        from expert_categories ec join categories c on c.id = ec.category_id
                       where ec.expert_id = p.user_id), '[]') as categories,
            (select json_build_object('total', count(*)::int, 'verified', (count(*) filter (where d.status = 'verified'))::int) from expert_documents d where d.expert_id = p.user_id) as documents,
            p.lesson_goals, p.teach_ages, p.offline_sido, p.offline_sigungu, p.curriculum, p.hobby_card,
            coalesce((select json_agg(json_build_object('name', s.name, 'relation', es.relation, 'status', es.status, 'detail', es.detail) order by es.relation, s.name)
                        from expert_schools es join schools s on s.id = es.school_id
                       where es.expert_id = p.user_id), '[]') as schools,
            p.english_name, p.gender, p.birth_year, p.lesson_levels, p.teaching_style, p.specialties, p.career,
            p.photo_file_id is not null as has_photo, p.landing_photo_agreed_at is not null as landing_photo, p.contact_phone, p.contact_email, p.contact_email_public,
            exists(select 1 from expert_services es2 where es2.expert_id = p.user_id and es2.kind = 'crit' and es2.status <> 'deleted') as has_product,
            exists(select 1 from payout_accounts pa where pa.expert_id = p.user_id and pa.is_active) as has_account,
            exists(select 1 from comment_notes cn where cn.expert_id = p.user_id and cn.status <> 'rejected') as has_note
       from expert_profiles p join users u on u.id = p.user_id
       left join users ru on ru.id = p.referred_by
      where p.status = $1 ${opts.preregisteredOnly ? 'and p.preregistered' : ''}
      order by p.updated_at, p.user_id
      limit $2`,
    [status, limit],
  );
  return rows.map(
    (r): ReviewItem => ({
      id: r.user_id,
      email: r.email,
      displayName: r.display_name,
      headline: r.headline,
      bio: r.bio,
      status: r.status,
      reviewNote: r.review_note,
      categories: r.categories,
      documents: r.documents,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      hiddenAt: r.hidden_at,
      hiddenReason: r.hidden_reason,
      preregistered: r.preregistered,
      preregisteredAt: r.preregistered_at,
      referrer: r.referrer_id ? { id: r.referrer_id, displayName: r.referrer_name, email: r.referrer_email } : null,
      business: toBusiness(r),
      profileFields: {
        lessonGoals: r.lesson_goals,
        teachAges: r.teach_ages,
        offlineRegion: r.offline_sido ? { sido: r.offline_sido, sigungu: r.offline_sigungu } : null,
        curriculum: r.curriculum,
        hobbyCard: r.hobby_card,
        schools: r.schools,
      },
      onboarding: {
        englishName: r.english_name,
        gender: r.gender,
        birthYear: r.birth_year,
        lessonLevels: r.lesson_levels,
        teachingStyle: r.teaching_style,
        specialties: r.specialties ?? [],
        career: r.career,
        hasPhoto: r.has_photo,
        landingPhoto: r.landing_photo,
        contact: { phone: r.contact_phone, email: r.contact_email, emailPublic: r.contact_email_public },
        setup: { hasProduct: r.has_product, hasAccount: r.has_account, hasNote: r.has_note },
      },
    }),
  );
}

/**
 * 검토 대기 중인 프로필을 승인 또는 반려한다. 승인하면 expert 역할을 준다.
 * 상태 확인과 변경 · 역할 · 기록을 한 트랜잭션으로 묶어, 두 관리자가 동시에 눌러도 한 번만 처리된다.
 */
export async function reviewExpert(
  db: Db,
  adminId: string,
  expertId: string,
  decision: { approve: true; note?: string | undefined } | { approve: false; reason: string },
): Promise<{ status: ExpertStatus }> {
  return db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus }>('select status from expert_profiles where user_id = $1 for update', [
        expertId,
      ])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'pending') {
      throw new ApiError(409, 'expert.not_pending', '검토 대기 중인 프로필만 처리할 수 있어요.');
    }
    // 사업자등록증이 있는 선생님만 승인(토스페이먼츠 입점 조건). 승인하면 사업자 정보도 확인한 것으로 남긴다
    if (decision.approve) await requireBusiness(tx, expertId, '사업자등록증이 없는 선생님은 승인할 수 없어요.');
    const next: ExpertStatus = decision.approve ? 'approved' : 'rejected';
    const note = decision.approve ? (decision.note ?? null) : decision.reason;
    await tx.query(
      `update expert_profiles set status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
        where user_id = $1`,
      [expertId, next, adminId, note],
    );
    if (decision.approve) {
      await tx.query('update expert_profiles set biz_verified_at = now(), biz_verified_by = $2 where user_id = $1 and biz_number is not null', [
        expertId,
        adminId,
      ]);
      await tx.query(
        `insert into user_roles (user_id, role, granted_by) values ($1, 'expert', $2) on conflict do nothing`,
        [expertId, adminId],
      );
    }
    await audit(tx, {
      actorId: adminId,
      action: decision.approve ? 'expert.approve' : 'expert.reject',
      targetType: 'expert_profile',
      targetId: expertId,
      detail: { from: cur.status, to: next, note },
    });
    await notify(tx, expertId, {
      kind: 'notice',
      event: decision.approve ? 'expert_approved' : 'expert_rejected',
      title: decision.approve ? '선생님 심사가 승인됐어요' : '선생님 심사 결과, 고칠 내용이 있어요',
      body: decision.approve ? '상품과 정산 계좌를 등록하면 신청을 받을 수 있어요.' : decision.reason,
      link: '#/join',
    });
    return { status: next };
  });
}

/** 진행 중으로 보는 주문 상태(끝난 상태: 완료 · 취소 · 환불). */
const ORDER_DONE = ['completed', 'cancelled', 'refunded'];

/**
 * 승인된 선생님 자격을 해제해 학생(일반 회원)으로 되돌린다. 사유는 본인 심사 화면에 보인다.
 *  - 진행 중인 주문(받은 주문)이 있으면 막는다 — 먼저 끝내거나 환불해야 한다.
 *  - 프로필은 작성 중(draft)으로 돌아가 본인이 고쳐서 다시 신청할 수 있다. expert 역할은 뺀다.
 *  - 판매 중인 상품 · 코멘트 노트는 일시 중지로 바꾼다(지우지 않음 — 다시 승인되면 본인이 다시 켠다).
 */
export async function revokeExpert(db: Db, adminId: string, expertId: string, reason: string): Promise<{ status: ExpertStatus }> {
  return db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: ExpertStatus }>('select status from expert_profiles where user_id = $1 for update', [
        expertId,
      ])
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
    if (cur.status !== 'approved' && cur.status !== 'suspended') {
      throw new ApiError(409, 'expert.not_approved', '승인된 선생님만 자격을 해제할 수 있어요.');
    }
    const open = (
      await tx.query<{ n: number }>(
        `select count(*)::int as n from orders where expert_id = $1 and status <> all($2::text[]) and not ${critDraftSql()}`,
        [expertId, ORDER_DONE],
      )
    ).rows[0]!.n;
    if (open > 0) {
      throw new ApiError(409, 'expert.open_orders', `진행 중인 주문이 ${open}건 있어요. 먼저 마무리하거나 환불해 주세요.`);
    }
    // 결제 전 코멘트(주문 아님)는 자격 해제와 함께 정리한다
    await cancelCritDrafts(tx, 'expert_id', expertId, '선생님 자격 해제');
    await tx.query(
      `update expert_profiles set status = 'draft', reviewed_by = $2, reviewed_at = now(), review_note = $3, hidden_at = null, hidden_reason = null where user_id = $1`,
      [expertId, adminId, reason],
    );
    await tx.query(`delete from user_roles where user_id = $1 and role = 'expert'`, [expertId]);
    const services = await tx.query(
      `update expert_services set status = 'paused' where expert_id = $1 and status = 'active' returning id`,
      [expertId],
    );
    const notes = await tx.query(
      `update comment_notes set status = 'paused' where expert_id = $1 and status in ('on_sale', 'pending') returning id`,
      [expertId],
    );
    await audit(tx, {
      actorId: adminId,
      action: 'expert.revoke',
      targetType: 'expert_profile',
      targetId: expertId,
      detail: { from: cur.status, to: 'draft', reason, pausedServices: services.rows.length, pausedNotes: notes.rows.length },
    });
    await notify(tx, expertId, {
      kind: 'notice',
      title: '선생님 자격이 해제됐어요',
      body: `${reason} · 상품과 악보 판매를 멈췄어요. 내용을 고쳐 다시 신청할 수 있어요.`,
      link: '#/join',
    });
    return { status: 'draft' as ExpertStatus };
  });
}

/**
 * 승인된 선생님 노출 중지(reason) · 다시 켜기(null). 목록 · 검색 · 상세 · 새 주문 · 악보마켓에서 빠지고(service.ts PUBLIC_WHERE · publicName.ts notHiddenSql),
 * 자격은 그대로라 받은 주문은 선생님 화면에서 마칠 수 있다.
 */
export async function setExpertHidden(db: Db, adminId: string, expertId: string, reason: string | null): Promise<{ hiddenAt: string | null; hiddenReason: string | null }> {
  return db.transaction(async (tx) => {
    const hide = reason !== null;
    const r = (
      await tx.query<{ hidden_at: string | null }>(
        `update expert_profiles set hidden_at = case when $2::boolean then now() end, hidden_reason = $3
          where user_id = $1 and status = 'approved' and (hidden_at is null) = $2::boolean returning hidden_at::text`,
        [expertId, hide, reason],
      )
    ).rows[0];
    if (!r) throw new ApiError(409, 'expert.not_public', hide ? '활동 중인 선생님만 노출을 중지할 수 있어요.' : '노출을 중지한 선생님이 아니에요.');
    await audit(tx, { actorId: adminId, action: hide ? 'expert.hide' : 'expert.show', targetType: 'expert_profile', targetId: expertId, detail: hide ? { reason } : {} });
    await notify(tx, expertId, {
      kind: 'notice',
      title: hide ? '학생에게 프로필이 보이지 않게 됐어요' : '학생에게 프로필이 다시 보여요',
      body: hide ? `${reason} · 이미 받은 주문은 그대로 마칠 수 있어요.` : '',
      link: '#/pro/profile',
    });
    return { hiddenAt: r.hidden_at, hiddenReason: reason };
  });
}
