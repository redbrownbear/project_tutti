/**
 * 선생님 가입 v15(웹): 연락처(학생에게 안 보임)와 임시저장. 심사 신청하면 임시저장은 지운다(service.submitProfile).
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';

export type Contact = { phone: string | null; email: string | null; emailPublic: boolean };
export type OnboardingDraft = { step: number; data: unknown; savedAt: string };

export async function getContact(db: SqlExecutor, userId: string): Promise<Contact | null> {
  const r = (
    await db.query<{ contact_phone: string | null; contact_email: string | null; contact_email_public: boolean }>(
      'select contact_phone, contact_email, contact_email_public from expert_profiles where user_id = $1',
      [userId],
    )
  ).rows[0];
  return r ? { phone: r.contact_phone, email: r.contact_email, emailPublic: r.contact_email_public } : null;
}

/** 휴대폰은 숫자만(하이픈 허용해서 받고 지운다) */
export async function setContact(
  db: SqlExecutor,
  userId: string,
  input: { phone: string; email: string; emailPublic?: boolean | undefined },
): Promise<Contact> {
  const phone = input.phone.replace(/\D/g, '');
  if (!/^0\d{9,10}$/.test(phone)) throw new ApiError(400, 'validation', '휴대폰 번호를 확인해 주세요.');
  const r = await db.query(
    `update expert_profiles set contact_phone = $2, contact_email = $3, contact_email_public = coalesce($4, contact_email_public)
      where user_id = $1 returning user_id`,
    [userId, phone, input.email.trim().toLowerCase(), input.emailPublic ?? null],
  );
  if (!r.rows.length) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  return (await getContact(db, userId))!;
}

export async function getDraft(db: SqlExecutor, userId: string): Promise<OnboardingDraft | null> {
  const r = (
    await db.query<{ step: number; data: unknown; saved_at: string }>(
      'select step, data, saved_at::text from expert_onboarding_drafts where user_id = $1',
      [userId],
    )
  ).rows[0];
  return r ? { step: r.step, data: r.data, savedAt: r.saved_at } : null;
}

export async function saveDraft(db: SqlExecutor, userId: string, step: number, data: unknown): Promise<OnboardingDraft> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0]?.status;
  if (st && st !== 'draft' && st !== 'rejected') throw new ApiError(409, 'expert.not_editable', '심사 중이거나 승인된 뒤에는 임시저장하지 않아요.');
  await db.query(
    `insert into expert_onboarding_drafts (user_id, step, data) values ($1, $2, $3)
     on conflict (user_id) do update set step = excluded.step, data = excluded.data, saved_at = now()`,
    [userId, step, JSON.stringify(data)],
  );
  return (await getDraft(db, userId))!;
}

export async function deleteDraft(db: SqlExecutor, userId: string): Promise<void> {
  await db.query('delete from expert_onboarding_drafts where user_id = $1', [userId]);
}
