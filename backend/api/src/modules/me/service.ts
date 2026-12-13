// 마이 페이지 — 내 정보(수강생 프로필) · 결제 내역 · 찜 · 알림함 · 알림 설정 · 내 파일 · 탈퇴 · 1:1 문의 · 신고 · FAQ.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import type { FileStorage } from '../../lib/storage.js';
import { getPublicExpert } from '../experts/service.js';
import type { PublicExpert } from '../experts/service.js';
import type { OrderStatus } from '../orders/orderStates.js';
import type { PaymentStatus } from '../payments/service.js';

/** 진행 중인 주문(탈퇴 · 파일 삭제를 막는다) — 끝난 상태가 아닌 것 */
const OPEN_ORDER = `status not in ('completed', 'cancelled', 'refunded')`;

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
    const open = await tx.query(`select 1 from orders where (buyer_id = $1 or expert_id = $1) and ${OPEN_ORDER} limit 1`, [userId]);
    if (open.rows.length) {
      throw new ApiError(409, 'user.has_open_orders', '진행 중인 주문이 있어요. 끝나거나 취소한 뒤에 탈퇴할 수 있어요.');
    }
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
          and purpose not in ('voice_feedback', 'feedback_page', 'note_page')
          and (expires_at is null or expires_at > now())`,
      [userId],
    );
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

// ── 결제 내역 ────────────────────────────────────────────

export type MyPayment = {
  id: string;
  orderId: string;
  orderTitle: string;
  expertDisplayName: string | null;
  amountKrw: number;
  canceledKrw: number;
  status: PaymentStatus;
  orderStatus: OrderStatus;
  approvedAt: string | null;
  createdAt: string;
};

/** 내가 낸 결제(결제 전 · 실패는 빼고). 최신 먼저. */
export async function listMyPayments(db: SqlExecutor, userId: string, limit: number, cursor?: Cursor) {
  const params: unknown[] = [userId, limit + 1];
  let where = `o.buyer_id = $1 and p.status in ('done', 'canceled', 'partial_canceled')`;
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    where += ` and (p.created_at, p.id) < ($3::timestamptz, $4::uuid)`;
  }
  const { rows } = await db.query<{
    id: string;
    order_id: string;
    title: string | null;
    expert: string | null;
    amount_krw: string | number;
    canceled_krw: string | number;
    status: PaymentStatus;
    order_status: OrderStatus;
    approved_at: string | null;
    created_at: string;
  }>(
    `select p.id, p.order_id, o.service_snapshot->>'title' as title, o.service_snapshot->>'expertDisplayName' as expert,
            p.amount_krw, p.canceled_krw, p.status, o.status as order_status, p.approved_at::text, p.created_at::text
       from payments p join orders o on o.id = p.order_id
      where ${where} order by p.created_at desc, p.id desc limit $2`,
    params,
  );
  const items: MyPayment[] = rows.slice(0, limit).map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderTitle: r.title ?? '',
    expertDisplayName: r.expert,
    amountKrw: Number(r.amount_krw),
    canceledKrw: Number(r.canceled_krw),
    status: r.status,
    orderStatus: r.order_status,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
  }));
  const last = items[items.length - 1];
  return { payments: items, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}

// ── 찜 ───────────────────────────────────────────────────

export async function listFavorites(db: SqlExecutor, userId: string): Promise<(PublicExpert & { favoritedAt: string })[]> {
  const { rows } = await db.query<{ expert_id: string; created_at: string }>(
    'select expert_id, created_at::text from favorites where user_id = $1 order by created_at desc limit 200',
    [userId],
  );
  const out: (PublicExpert & { favoritedAt: string })[] = [];
  for (const r of rows) {
    const e = await getPublicExpert(db, r.expert_id); // 승인이 풀린 선생님은 목록에서 빠진다
    if (e) out.push({ ...e, favoritedAt: r.created_at });
  }
  return out;
}

export async function setFavorite(db: SqlExecutor, userId: string, expertId: string, on: boolean) {
  if (on) {
    if (!(await getPublicExpert(db, expertId))) throw new ApiError(404, 'not_found', '선생님이 없어요.');
    if (expertId === userId) throw new ApiError(400, 'validation', '나를 찜할 수는 없어요.');
    await db.query('insert into favorites (user_id, expert_id) values ($1, $2) on conflict do nothing', [userId, expertId]);
  } else {
    await db.query('delete from favorites where user_id = $1 and expert_id = $2', [userId, expertId]);
  }
  return { expertId, favorite: on };
}

export async function favoriteIds(db: SqlExecutor, userId: string): Promise<string[]> {
  return (await db.query<{ expert_id: string }>('select expert_id from favorites where user_id = $1', [userId])).rows.map((r) => r.expert_id);
}

// ── 알림함 ───────────────────────────────────────────────

export type Notification = { id: string; kind: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

export async function listNotifications(db: SqlExecutor, userId: string, limit: number, cursor?: Cursor) {
  const params: unknown[] = [userId, limit + 1];
  let where = 'user_id = $1';
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    where += ' and (created_at, id) < ($3::timestamptz, $4::uuid)';
  }
  const { rows } = await db.query<{ id: string; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }>(
    `select id, kind, title, body, link, read_at::text, created_at::text from notifications where ${where}
      order by created_at desc, id desc limit $2`,
    params,
  );
  const items: Notification[] = rows.slice(0, limit).map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    link: r.link,
    readAt: r.read_at,
    createdAt: r.created_at,
  }));
  const unread = (await db.query<{ n: number }>('select count(*)::int as n from notifications where user_id = $1 and read_at is null', [userId])).rows[0]!.n;
  const last = items[items.length - 1];
  return { notifications: items, unread, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}

/** ids가 없으면 모두 읽음 */
export async function markNotificationsRead(db: SqlExecutor, userId: string, ids?: string[]) {
  const r = ids
    ? await db.query('update notifications set read_at = now() where user_id = $1 and id = any($2) and read_at is null returning id', [userId, ids])
    : await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null returning id', [userId]);
  return { updated: r.rows.length };
}

// ── 알림 설정 ────────────────────────────────────────────

export type NotificationSettings = {
  browser: boolean;
  alimtalk: boolean;
  marketing: boolean;
  marketingAgreedAt: string | null;
  night: boolean;
  nightAgreedAt: string | null;
};

export async function getNotificationSettings(db: SqlExecutor, userId: string): Promise<NotificationSettings> {
  const r = (
    await db.query<{ browser: boolean; alimtalk: boolean; marketing: boolean; marketing_agreed_at: string | null; night: boolean; night_agreed_at: string | null }>(
      `select browser, alimtalk, marketing, marketing_agreed_at::text, night, night_agreed_at::text from notification_settings where user_id = $1`,
      [userId],
    )
  ).rows[0];
  return r
    ? { browser: r.browser, alimtalk: r.alimtalk, marketing: r.marketing, marketingAgreedAt: r.marketing_agreed_at, night: r.night, nightAgreedAt: r.night_agreed_at }
    : { browser: true, alimtalk: true, marketing: false, marketingAgreedAt: null, night: false, nightAgreedAt: null };
}

/** 마케팅 · 야간 수신은 켤 때 동의 시각을 남기고, 끄면 지운다 */
export async function updateNotificationSettings(db: SqlExecutor, userId: string, p: { [K in 'browser' | 'alimtalk' | 'marketing' | 'night']?: boolean | undefined }) {
  const cur = await getNotificationSettings(db, userId);
  const next = { ...cur, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) };
  const agreed = (key: 'marketing' | 'night', at: string | null) => (next[key] ? (cur[key] ? at : 'now') : null);
  await db.query(
    `insert into notification_settings (user_id, browser, alimtalk, marketing, marketing_agreed_at, night, night_agreed_at)
     values ($1, $2, $3, $4, case when $5::text = 'now' then now() else $5::timestamptz end, $6, case when $7::text = 'now' then now() else $7::timestamptz end)
     on conflict (user_id) do update set browser = excluded.browser, alimtalk = excluded.alimtalk, marketing = excluded.marketing,
       marketing_agreed_at = excluded.marketing_agreed_at, night = excluded.night, night_agreed_at = excluded.night_agreed_at`,
    [userId, next.browser, next.alimtalk, next.marketing, agreed('marketing', cur.marketingAgreedAt), next.night, agreed('night', cur.nightAgreedAt)],
  );
  return getNotificationSettings(db, userId);
}

// ── 내 파일 ──────────────────────────────────────────────

export type MyFile = {
  id: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  status: string;
  uploadedAt: string | null;
  expiresAt: string | null;
  order: { id: string; title: string; status: OrderStatus } | null;
  /** 진행 중인 주문에 낸 파일은 지울 수 없다 */
  deletable: boolean;
};

/** 내가 제출용으로 올린 파일(연주 · 악보). 지운 것 · 올리다 만 것은 빼고 최신 먼저. */
export async function listMyFiles(db: SqlExecutor, userId: string): Promise<MyFile[]> {
  const { rows } = await db.query<{
    id: string;
    file_type: string;
    mime_type: string;
    file_size: string;
    status: string;
    uploaded_at: string | null;
    expires_at: string | null;
    order_id: string | null;
    title: string | null;
    order_status: OrderStatus | null;
  }>(
    `select m.id, m.file_type, m.mime_type, m.file_size::text, m.status, m.uploaded_at::text, m.expires_at::text,
            o.id as order_id, o.service_snapshot->>'title' as title, o.status as order_status
       from media_files m
       left join lateral (
         select s.order_id from submissions s where s.media_file_id = m.id or s.score_file_id = m.id
          order by s.created_at desc limit 1) s on true
       left join orders o on o.id = s.order_id
      where m.owner_id = $1 and m.purpose = 'submission' and m.status in ('uploaded', 'expired')
      order by m.created_at desc limit 200`,
    [userId],
  );
  const done = (s: OrderStatus | null) => s === null || ['completed', 'cancelled', 'refunded'].includes(s);
  return rows.map((r) => ({
    id: r.id,
    fileType: r.file_type,
    mimeType: r.mime_type,
    fileSize: Number(r.file_size),
    status: r.status,
    uploadedAt: r.uploaded_at,
    expiresAt: r.expires_at,
    order: r.order_id ? { id: r.order_id, title: r.title ?? '', status: r.order_status! } : null,
    deletable: done(r.order_status),
  }));
}

/** 내 파일을 지운다. 진행 중인 주문의 파일은 막는다. 저장소에서 못 지우면 delete_failed로 두고 정리 작업이 다시 한다. */
export async function deleteMyFile(db: Db, storage: FileStorage | undefined, userId: string, fileId: string) {
  const f = (await listMyFiles(db, userId)).find((x) => x.id === fileId);
  if (!f) throw new ApiError(404, 'not_found', '파일이 없어요.');
  if (!f.deletable) throw new ApiError(409, 'media.in_use', '진행 중인 주문에 낸 파일이라 지금은 지울 수 없어요.');
  const path = (await db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [fileId])).rows[0]!.storage_path;
  try {
    if (!storage) throw new Error('storage unavailable');
    await storage.delete(path);
    await db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [fileId]);
    return { status: 'deleted' as const };
  } catch (err) {
    await db.query(
      `update media_files set status = 'delete_failed', delete_attempts = delete_attempts + 1, last_delete_error = $2 where id = $1`,
      [fileId, err instanceof Error ? err.message.slice(0, 500) : 'error'],
    );
    return { status: 'delete_failed' as const };
  }
}

// ── 고객센터 ─────────────────────────────────────────────

export type Inquiry = {
  id: string;
  category: string;
  title: string;
  body: string;
  orderId: string | null;
  status: string;
  answer: string | null;
  answeredAt: string | null;
  createdAt: string;
};

type InquiryRow = {
  id: string;
  category: string;
  title: string;
  body: string;
  order_id: string | null;
  status: string;
  answer: string | null;
  answered_at: string | null;
  created_at: string;
};
export const INQUIRY_COLS = 'id, category, title, body, order_id, status, answer, answered_at::text, created_at::text';
export const toInquiry = (r: InquiryRow): Inquiry => ({
  id: r.id,
  category: r.category,
  title: r.title,
  body: r.body,
  orderId: r.order_id,
  status: r.status,
  answer: r.answer,
  answeredAt: r.answered_at,
  createdAt: r.created_at,
});

export async function listMyInquiries(db: SqlExecutor, userId: string) {
  const { rows } = await db.query<InquiryRow>(`select ${INQUIRY_COLS} from inquiries where user_id = $1 order by created_at desc limit 100`, [userId]);
  return rows.map(toInquiry);
}

export async function createInquiry(
  db: SqlExecutor,
  userId: string,
  input: { category: string; title: string; body: string; orderId?: string | undefined },
) {
  if (input.orderId) {
    const mine = await db.query('select 1 from orders where id = $1 and (buyer_id = $2 or expert_id = $2)', [input.orderId, userId]);
    if (!mine.rows.length) throw new ApiError(404, 'not_found', '주문이 없어요.');
  }
  const { rows } = await db.query<InquiryRow>(
    `insert into inquiries (user_id, category, title, body, order_id) values ($1, $2, $3, $4, $5) returning ${INQUIRY_COLS}`,
    [userId, input.category, input.title, input.body, input.orderId ?? null],
  );
  return toInquiry(rows[0]!);
}

export const REPORT_TARGETS = ['expert', 'review', 'intro_video', 'note', 'order', 'comment', 'user'] as const;

/** 신고. 같은 대상을 처리 전에 또 신고하면 같은 건으로 본다 */
export async function createReport(
  db: SqlExecutor,
  userId: string,
  input: { targetType: (typeof REPORT_TARGETS)[number]; targetId: string; reason: string; detail?: string | undefined },
) {
  const { rows } = await db.query<{ id: string; status: string; created_at: string }>(
    `insert into reports (reporter_id, target_type, target_id, reason, detail) values ($1, $2, $3, $4, $5)
     on conflict (reporter_id, target_type, target_id) where status in ('open', 'reviewing') do update set detail = coalesce(excluded.detail, reports.detail)
     returning id, status, created_at::text`,
    [userId, input.targetType, input.targetId, input.reason, input.detail ?? null],
  );
  return { id: rows[0]!.id, status: rows[0]!.status, createdAt: rows[0]!.created_at };
}

export async function listFaqs(db: SqlExecutor) {
  const { rows } = await db.query<{ id: string; category: string; question: string; answer: string }>(
    'select id, category, question, answer from faqs where is_active order by sort_order, created_at',
  );
  return rows;
}

/** 이용 안내를 봤다고 표시(역할마다 한 번 자동으로 보여 준다. 다시 보기는 언제든) */
export async function markTutorialSeen(db: SqlExecutor, userId: string, role: 'student' | 'teacher'): Promise<MyProfile> {
  const col = role === 'student' ? 'tutorial_student_at' : 'tutorial_teacher_at';
  await db.query(`update users set ${col} = coalesce(${col}, now()) where id = $1`, [userId]);
  return getMyProfile(db, userId);
}
