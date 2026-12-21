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

export type SetupState = { hasProduct: boolean; hasAccount: boolean; hasNote: boolean };

/**
 * 승인 뒤 시작 준비(웹 v15 ⑤⑦): 악보 코멘트 상품 · 정산 계좌가 있어야 선생님 메뉴가 열린다. 악보마켓 악보는 선택.
 */
export async function getSetupState(db: SqlExecutor, userId: string): Promise<SetupState> {
  const r = (
    await db.query<{ product: boolean; account: boolean; note: boolean }>(
      `select exists(select 1 from expert_services where expert_id = $1 and kind = 'crit' and status <> 'deleted') as product,
              exists(select 1 from payout_accounts where expert_id = $1 and is_active) as account,
              exists(select 1 from comment_notes where expert_id = $1 and status <> 'rejected') as note`,
      [userId],
    )
  ).rows[0];
  return { hasProduct: r?.product === true, hasAccount: r?.account === true, hasNote: r?.note === true };
}

/** 프로필 사진 바꾸기: 내가 올린 이미지(purpose 'profile', 올리기 끝남)만. null이면 뺀다 */
export async function setPhoto(db: SqlExecutor, userId: string, fileId: string | null): Promise<{ photoId: string | null }> {
  if (fileId) {
    const m = (
      await db.query<{ ok: boolean }>(
        `select (owner_id = $2 and purpose = 'profile' and status = 'uploaded' and file_type = 'image') as ok from media_files where id = $1`,
        [fileId, userId],
      )
    ).rows[0];
    if (!m?.ok) throw new ApiError(400, 'validation', '사진 파일을 다시 올려 주세요.');
  }
  const r = await db.query('update expert_profiles set photo_file_id = $2 where user_id = $1 returning user_id', [userId, fileId]);
  if (!r.rows.length) throw new ApiError(404, 'not_found', '선생님 가입을 먼저 시작해 주세요.');
  return { photoId: fileId };
}

/** 공개 사진 주소: 승인된 선생님 · 이름을 가리지 않은 경우만. 없으면 null */
export async function publicPhotoPath(db: SqlExecutor, expertId: string): Promise<string | null> {
  const r = (
    await db.query<{ storage_path: string }>(
      `select m.storage_path from expert_profiles p join media_files m on m.id = p.photo_file_id
        where p.user_id = $1 and p.status = 'approved' and p.anon_status <> 'approved' and m.status = 'uploaded'`,
      [expertId],
    )
  ).rows[0];
  return r?.storage_path ?? null;
}
