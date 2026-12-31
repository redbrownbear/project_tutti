// 마이 페이지 — 내 정보(수강생 프로필) · 나이 확인 · 탈퇴 · 튜토리얼.
// 결제 내역 payments.ts · 찜 favorites.ts · 알림 notifications.ts · 내 파일 files.ts · 고객센터 support.ts
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import { clearRrnOnWithdraw } from '../settlements/rrn.js';
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { customerInfoOpen, mayBeUnder14 } from './customer.js';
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
  /** 배우고 싶은 음악(실용음악 취미, 웹 v17). 값은 화면 목록의 한국어 글자 그대로 */
  musicStyle: MusicStyle | null;
  onboardedAt: string | null;
};
export type MusicStyle = { music: string[]; wants: string[]; other: string };
/** 고객정보(웹 v17). 본인과 관리자만 본다 — 선생님에게 나가는 응답에는 넣지 않는다 */
export type CustomerInfo = {
  /** 지금 고객정보를 받는지(false면 화면이 묻지 않는다) */
  open: boolean;
  joinedBy: 'self' | 'guardian' | null;
  birthDate: string | null;
  /** 만 나이(한국 시간 오늘 기준) */
  age: number | null;
  guardianName: string | null;
  phone: string | null;
  /** 연락받을 이메일. 따로 적지 않았으면 로그인 계정 이메일 */
  email: string | null;
  guardianConsentAt: string | null;
  /** 필수 칸이 모두 채워졌는지(옛 회원은 false) */
  complete: boolean;
};
export type MyProfile = {
  id: string;
  email: string | null;
  displayName: string | null;
  englishName: string | null;
  nickname: string | null;
  customer: CustomerInfo;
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
      music_style: MusicStyle | null;
      tutorial_student_at: string | null;
      tutorial_teacher_at: string | null;
      english_name: string | null;
      nickname: string | null;
      joined_by: CustomerInfo['joinedBy'];
      birth_date: string | null;
      guardian_name: string | null;
      phone: string | null;
      contact_email: string | null;
      guardian_consent_at: string | null;
    }>(
      `select u.id, u.email, u.display_name, s.category_ids, s.goals, s.level, s.genre, s.levels, s.methods, s.region, s.music_style,
              s.onboarded_at::text, u.tutorial_student_at::text, u.tutorial_teacher_at::text,
              u.english_name, u.nickname, u.joined_by, u.birth_date::text, u.guardian_name, u.phone, u.contact_email, u.guardian_consent_at::text
         from users u left join student_profiles s on s.user_id = u.id where u.id = $1`,
      [userId],
    )
  ).rows[0]!;
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    englishName: r.english_name,
    nickname: r.nickname,
    customer: {
      open: await customerInfoOpen(db),
      joinedBy: r.joined_by,
      birthDate: r.birth_date,
      age: r.birth_date ? ageOn(r.birth_date) : null,
      guardianName: r.guardian_name,
      phone: r.phone,
      email: r.contact_email ?? r.email,
      guardianConsentAt: r.guardian_consent_at,
      complete: !!(r.joined_by && r.birth_date && r.phone && (r.contact_email ?? r.email) && (r.joined_by === 'self' || r.guardian_name)),
    },
    student: {
      categoryIds: r.category_ids ?? [],
      goals: r.goals ?? [],
      level: r.level,
      genre: r.genre,
      levels: r.levels,
      methods: r.methods ?? [],
      region: r.region,
      musicStyle: r.music_style,
      onboardedAt: r.onboarded_at,
    },
    tutorial: { student: r.tutorial_student_at, teacher: r.tutorial_teacher_at },
  };
}

export type CustomerPatch = {
  joinedBy: 'self' | 'guardian';
  birthDate: string;
  guardianName?: string | null | undefined;
  phone: string;
  email: string;
  guardianConsent?: true | undefined;
};
export type ProfilePatch = {
  englishName?: string | null | undefined;
  nickname?: string | null | undefined;
  customer?: CustomerPatch | undefined;
  displayName?: string | undefined;
  email?: string | null | undefined;
  categoryIds?: string[] | undefined;
  goals?: string[] | undefined;
  level?: string | null | undefined;
  genre?: StudentProfile['genre'] | undefined;
  levels?: Record<string, string> | null | undefined;
  methods?: StudentProfile['methods'] | undefined;
  region?: string | null | undefined;
  musicStyle?: MusicStyle | null | undefined;
  /** 가입 질문을 끝냈다고 표시 */
  onboarded?: true | undefined;
};

export async function updateMyProfile(db: Db, userId: string, p: ProfilePatch): Promise<MyProfile> {
  await db.transaction(async (tx) => {
    if (!(await customerInfoOpen(tx))) {
      if (p.customer) throw new ApiError(409, 'user.customer_not_open', '고객정보는 아직 받지 않아요.');
      p = { ...p, englishName: undefined, nickname: undefined, musicStyle: undefined };
    }
    if (p.displayName !== undefined) await tx.query('update users set display_name = $2 where id = $1', [userId, p.displayName]);
    if (p.email !== undefined) await tx.query('update users set email = $2 where id = $1', [userId, p.email]);
    if (p.englishName !== undefined) await tx.query('update users set english_name = $2 where id = $1', [userId, p.englishName]);
    if (p.nickname !== undefined) await tx.query('update users set nickname = $2 where id = $1', [userId, p.nickname]);
    if (p.customer) await saveCustomer(tx, userId, p.customer);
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
    if (p.genre !== undefined || p.levels !== undefined || p.methods !== undefined || p.region !== undefined || p.musicStyle !== undefined || p.onboarded) {
      await tx.query(`insert into student_profiles (user_id) values ($1) on conflict (user_id) do nothing`, [userId]);
      const cols: [string, unknown][] = [];
      if (p.genre !== undefined) cols.push(['genre', p.genre]);
      if (p.levels !== undefined) cols.push(['levels', p.levels === null ? null : JSON.stringify(p.levels)]);
      if (p.methods !== undefined) cols.push(['methods', [...new Set(p.methods)]]);
      if (p.region !== undefined) cols.push(['region', p.region]);
      if (p.musicStyle !== undefined) cols.push(['music_style', p.musicStyle === null ? null : JSON.stringify(p.musicStyle)]);
      const sets = cols.map(([c], i) => `${c} = $${i + 2}`);
      if (p.onboarded) sets.push('onboarded_at = coalesce(onboarded_at, now())');
      await tx.query(`update student_profiles set ${sets.join(', ')} where user_id = $1`, [userId, ...cols.map(([, v]) => v)]);
    }
  });
  return getMyProfile(db, userId);
}

/** 만 나이('YYYY-MM-DD', 한국 시간 오늘 기준) */
export function ageOn(birthDate: string, now = new Date()): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now);
  return Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
}

/**
 * 고객정보 저장. 네 칸(가입한 사람 · 생년월일 · 휴대폰 · 이메일)은 모두 필수라 통째로 받는다.
 * 만 14세 미만은 본인이 가입할 수 없고, 보호자(법정대리인)가 대신 가입하며 동의한 시각을 남긴다(이미 동의했으면 그대로).
 */
async function saveCustomer(tx: SqlExecutor, userId: string, c: CustomerPatch): Promise<void> {
  const age = ageOn(c.birthDate);
  if (c.birthDate < '1900-01-01' || age < 0) throw new ApiError(400, 'validation', '생년월일을 확인해 주세요.');
  const guardian = c.joinedBy === 'guardian';
  if (guardian && !c.guardianName) throw new ApiError(400, 'validation', '보호자 성명을 입력해 주세요.');
  const minor = age < 14;
  if (minor && !guardian) throw new ApiError(400, 'user.guardian_required', '만 14세 미만은 보호자가 가입해야 해요.');
  if (minor && !c.guardianConsent) {
    const had = (await tx.query('select 1 from users where id = $1 and guardian_consent_at is not null', [userId])).rows.length;
    if (!had) throw new ApiError(400, 'user.guardian_consent_required', '만 14세 미만은 법정대리인(보호자) 동의가 필요해요.');
  }
  await tx.query(
    `update users set joined_by = $2, birth_date = $3::date, guardian_name = $4, phone = $5, contact_email = $6,
            birth_year = $7, age_confirmed_at = now(),
            guardian_consent_at = case when $8::boolean then coalesce(guardian_consent_at, now()) else null end
      where id = $1`,
    [userId, c.joinedBy, c.birthDate, guardian ? c.guardianName : null, c.phone, c.email, Number(c.birthDate.slice(0, 4)), minor],
  );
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
    // 회사가 돌려받을 차감(지급 뒤 환불)이나 아직 반영하지 않은 조정이 남아 있으면 정리한 뒤에
    const adjustments = await tx.query(`select 1 from settlement_adjustments where expert_id = $1 and status in ('open', 'in_payout') limit 1`, [userId]);
    if (adjustments.rows.length) {
      throw new ApiError(409, 'user.has_open_adjustments', '정산에서 정리할 금액이 남아 있어요. 고객센터로 알려 주시면 정리한 뒤에 탈퇴할 수 있어요.');
    }
    await tx.query(
      `update users set status = 'deleted', deleted_at = now(), email = null, display_name = null,
              joined_by = null, birth_date = null, birth_year = null, guardian_name = null, phone = null, contact_email = null, english_name = null, nickname = null, admin_memo = null,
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
    await audit(tx, { actorId: userId, action: 'user.withdraw', targetType: 'user', targetId: userId, detail: { reason: reason ?? null } });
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
