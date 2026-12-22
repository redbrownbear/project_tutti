// 마이 페이지 — 내 정보(수강생 프로필) · 나이 확인 · 탈퇴 · 튜토리얼.
// 결제 내역 payments.ts · 찜 favorites.ts · 알림 notifications.ts · 내 파일 files.ts · 고객센터 support.ts
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import { clearRrnOnWithdraw } from '../settlements/rrn.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { cancelCritDrafts, critDraftSql } from '../orders/orderStates.js';

/** 진행 중인 주문(탈퇴 · 파일 삭제를 막는다) — 끝난 상태가 아닌 것 */
export const OPEN_ORDER = `status not in ('completed', 'cancelled', 'refunded')`;

// ── 내 정보 ──────────────────────────────────────────────

export type StudentProfile = {
  categoryIds: string[];
  goals: string[];
  level: string | null;
  /** 앱 v14 가입 질문 */
  genre: 'classical' | 'popular' | 'gugak' | null;
  levels: Record<string, string> | null;
  methods: ('comment' | 'online' | 'offline')[];
  region: string | null;
  onboardedAt: string | null;
};
export type MyProfile = {
  id: string;
  email: string | null;
  displayName: string | null;
  student: StudentProfile;
  /** 이용 안내(튜토리얼)를 본 시각, 역할마다 */
  tutorial: { student: string | null; teacher: string | null };
};

export async function getMyProfile(db: SqlExecutor, userId: string): Promise<MyProfile> {
  const r = (
    await db.query<{
      id: string;
      email: string | null;
      display_name: string | null;
      category_ids: string[] | null;
      goals: string[] | null;
      level: string | null;
      genre: StudentProfile['genre'];
      levels: Record<string, string> | null;
      methods: StudentProfile['methods'] | null;
      region: string | null;
      onboarded_at: string | null;
      tutorial_student_at: string | null;
      tutorial_teacher_at: string | null;
    }>(
      `select u.id, u.email, u.display_name, s.category_ids, s.goals, s.level, s.genre, s.levels, s.methods, s.region,
              s.onboarded_at::text, u.tutorial_student_at::text, u.tutorial_teacher_at::text
         from users u left join student_profiles s on s.user_id = u.id where u.id = $1`,
      [userId],
    )
  ).rows[0]!;
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    student: {
      categoryIds: r.category_ids ?? [],
      goals: r.goals ?? [],
      level: r.level,
      genre: r.genre,
      levels: r.levels,
      methods: r.methods ?? [],
      region: r.region,
      onboardedAt: r.onboarded_at,
    },
    tutorial: { student: r.tutorial_student_at, teacher: r.tutorial_teacher_at },
  };
}

export type ProfilePatch = {
  displayName?: string | undefined;
  email?: string | null | undefined;
  categoryIds?: string[] | undefined;
  goals?: string[] | undefined;
  level?: string | null | undefined;
  genre?: StudentProfile['genre'] | undefined;
  levels?: Record<string, string> | null | undefined;
  methods?: StudentProfile['methods'] | undefined;
  region?: string | null | undefined;
  /** 가입 질문을 끝냈다고 표시 */
  onboarded?: true | undefined;
};

export async function updateMyProfile(db: Db, userId: string, p: ProfilePatch): Promise<MyProfile> {
  await db.transaction(async (tx) => {
    if (p.displayName !== undefined) await tx.query('update users set display_name = $2 where id = $1', [userId, p.displayName]);
    if (p.email !== undefined) await tx.query('update users set email = $2 where id = $1', [userId, p.email]);
    if (p.categoryIds?.length) {
      const ok = await tx.query<{ n: number }>('select count(*)::int as n from categories where id = any($1) and is_active', [p.categoryIds]);
      if (ok.rows[0]!.n !== new Set(p.categoryIds).size) throw new ApiError(400, 'validation', '고를 수 없는 분야가 있어요.');
    }
    if (p.categoryIds !== undefined || p.goals !== undefined || p.level !== undefined) {
      await tx.query(
        `insert into student_profiles (user_id, category_ids, goals, level) values ($1, coalesce($2::uuid[], '{}'), coalesce($3::text[], '{}'), $4)
         on conflict (user_id) do update set
           category_ids = coalesce($2::uuid[], student_profiles.category_ids),
           goals = coalesce($3::text[], student_profiles.goals),
           level = case when $5 then $4 else student_profiles.level end`,
        [userId, p.categoryIds ? [...new Set(p.categoryIds)] : null, p.goals ? [...new Set(p.goals)] : null, p.level ?? null, p.level !== undefined],
      );
    }
    if (p.genre !== undefined || p.levels !== undefined || p.methods !== undefined || p.region !== undefined || p.onboarded) {
      await tx.query(`insert into student_profiles (user_id) values ($1) on conflict (user_id) do nothing`, [userId]);
      const cols: [string, unknown][] = [];
      if (p.genre !== undefined) cols.push(['genre', p.genre]);
      if (p.levels !== undefined) cols.push(['levels', p.levels === null ? null : JSON.stringify(p.levels)]);
      if (p.methods !== undefined) cols.push(['methods', [...new Set(p.methods)]]);
      if (p.region !== undefined) cols.push(['region', p.region]);
      const sets = cols.map(([c], i) => `${c} = $${i + 2}`);
      if (p.onboarded) sets.push('onboarded_at = coalesce(onboarded_at, now())');
      await tx.query(`update student_profiles set ${sets.join(', ')} where user_id = $1`, [userId, ...cols.map(([, v]) => v)]);
    }
  });
  return getMyProfile(db, userId);
}

/** 만 14세 미만일 수 있는 태어난 해인지(한국 시간 올해 기준, 태어난 해만 알므로 넉넉히) */
export function mayBeUnder14(birthYear: number, now = new Date()): boolean {
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(now));
  return year - birthYear <= 14;
}

/**
 * 가입 정보(웹 v4 #22): 태어난 해를 적는다. 만 14세 미만일 수 있으면 법정대리인 동의가 있어야 하고, 그 시각을 남긴다.
 */
export async function confirmAge(db: SqlExecutor, userId: string, input: { birthYear: number; guardianConsent?: boolean | undefined }) {
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(new Date()));
  if (input.birthYear < 1900 || input.birthYear > year) throw new ApiError(400, 'validation', '태어난 해를 확인해 주세요.');
  const minor = mayBeUnder14(input.birthYear);
  if (minor && input.guardianConsent !== true) {
    throw new ApiError(400, 'user.guardian_consent_required', '만 14세 미만은 법정대리인(보호자) 동의가 필요해요.');
  }
  const r = (
    await db.query<{ birth_year: number; age_confirmed_at: string; guardian_consent_at: string | null }>(
      `update users set birth_year = $2, age_confirmed_at = now(),
              guardian_consent_at = case when $3 then coalesce(guardian_consent_at, now()) else null end
        where id = $1 returning birth_year, age_confirmed_at::text, guardian_consent_at::text`,
      [userId, input.birthYear, minor],
    )
  ).rows[0]!;
  return { birthYear: r.birth_year, ageConfirmedAt: r.age_confirmed_at, guardianConsentAt: r.guardian_consent_at };
}

/**
 * 회원 탈퇴. 진행 중인 주문(수강생 · 선생님 모두)이 있으면 막는다. 이름 · 이메일을 지우고, 같은 카카오 · 네이버 계정으로
 * 다시 들어오면 새 회원으로 시작하도록 로그인 연결(firebase_uid)을 끊는다. 주문 · 결제 기록은 법정 보관을 위해 남긴다.
 * 선생님은 받지 못한 정산금이 있어도 막는다. 올린 파일은 만료 처리(삭제는 예약 작업).
 */
export async function withdraw(db: Db, userId: string, reason: string | undefined): Promise<{ firebaseUid: string }> {
  return db.transaction(async (tx) => {
    const u = (await tx.query<{ is_admin: boolean; firebase_uid: string }>(
      `select u.firebase_uid, exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') as is_admin
         from users u where id = $1 for update`,
      [userId],
    )).rows[0]!;
    if (u.is_admin) throw new ApiError(409, 'user.is_admin', '관리자 계정은 탈퇴할 수 없어요.');
    const open = await tx.query(`select 1 from orders where (buyer_id = $1 or expert_id = $1) and ${OPEN_ORDER} and not ${critDraftSql()} limit 1`, [userId]);
    if (open.rows.length) {
      throw new ApiError(409, 'user.has_open_orders', '진행 중인 주문이 있어요. 끝나거나 취소한 뒤에 탈퇴할 수 있어요.');
    }
    // 결제 전 코멘트(주문 아님)는 탈퇴하면서 정리한다
    await cancelCritDrafts(tx, 'buyer_id', userId, '회원 탈퇴');
    await cancelCritDrafts(tx, 'expert_id', userId, '회원 탈퇴');
    // 선생님: 아직 받지 못한 정산금이 있으면(지급 예정 · 지급 대상 · 지급 중 · 실패 · 보류) 받은 뒤에
    const unpaid = await tx.query(
      `select 1 from settlements where expert_id = $1 and not is_test and status in ('pending', 'payable', 'processing', 'failed', 'held') limit 1`,
      [userId],
    );
    if (unpaid.rows.length) {
      throw new ApiError(409, 'user.has_unpaid_settlements', '남은 정산금을 받은 뒤에 탈퇴할 수 있어요.');
    }
    await tx.query(
      `update users set status = 'deleted', deleted_at = now(), email = null, display_name = null,
              firebase_uid = 'deleted:' || id::text where id = $1`,
      [userId],
    );
    await tx.query(`update expert_profiles set status = 'suspended' where user_id = $1 and status <> 'suspended'`, [userId]);
    // 판매 중인 코멘트 노트는 판매 중지
    await tx.query(`update comment_notes set status = 'paused' where expert_id = $1 and status in ('pending', 'on_sale')`, [userId]);
    // 내가 올린 영상 · 악보 · 서류 · 프로필 파일은 지금 만료 — API 접근이 바로 막히고, 원본은 파일 작업(/jobs/files)이 지운다.
    // 선생님이 남긴 음성 · 필기 피드백과 판매한 노트 쪽은 받은 수강생 것이라 원래 보관 기간을 따른다.
    await tx.query(
      `update media_files set expires_at = now(),
              status = case when status = 'pending_upload' then 'expired' else status end
        where owner_id = $1 and status in ('uploaded', 'pending_upload')
          and purpose not in ('voice_feedback', 'feedback_page', 'note_page', 'note_preview', 'note_pdf')
          and (expires_at is null or expires_at > now())`,
      [userId],
    );
    // 선생님 연락처와 정산 계좌번호 원문은 바로 지운다. 지급 기록에 필요한 끝 4자리 · 예금주 · 세무 정보는 법정 보관 기간 동안 남는다
    await tx.query(`update expert_profiles set contact_phone = null, contact_email = null where user_id = $1`, [userId]);
    await tx.query(`delete from expert_onboarding_drafts where user_id = $1`, [userId]);
    await tx.query(`update payout_accounts set is_active = false, account_number_enc = null where expert_id = $1`, [userId]);
    await clearRrnOnWithdraw(tx, userId);
    await tx.query(`delete from favorites where user_id = $1`, [userId]);
    await tx.query(`delete from push_tokens where user_id = $1`, [userId]);
    await tx.query(
      `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, 'user.withdraw', 'user', $2, $3)`,
      [userId, userId, JSON.stringify({ reason: reason ?? null })],
    );
    // 탈퇴 전 로그인 연결(카카오 연결 끊기에 쓴다). DB에는 남기지 않는다
    return { firebaseUid: u.firebase_uid };
  });
}

/** 이용 안내를 봤다고 표시(역할마다 한 번 자동으로 보여 준다. 다시 보기는 언제든) */
export async function markTutorialSeen(db: SqlExecutor, userId: string, role: 'student' | 'teacher'): Promise<MyProfile> {
  const col = role === 'student' ? 'tutorial_student_at' : 'tutorial_teacher_at';
  await db.query(`update users set ${col} = coalesce(${col}, now()) where id = $1`, [userId]);
  return getMyProfile(db, userId);
}
