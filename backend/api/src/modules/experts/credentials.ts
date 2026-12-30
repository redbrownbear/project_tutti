// 선생님 경력 — 학교(출신 · 출강) · 나이대 · 교수 형태 · 인증 서류 · 소개 영상.
// 서류는 관리자가 확인한 것만, 영상은 관리자가 승인한 것만 공개한다.
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { youtubeIdOf } from '../../lib/youtube.js';
import { notify } from '../notifications/notify.js';
import type { Career } from './profileFields.js';
import { requireCareerReviewed } from './careerReview.js';
import { hiddenSchools } from './studentView.js';
import type { StudentView } from './studentView.js';

export type DocKind = 'education' | 'employment' | 'award' | 'other';
export type SchoolRelation = 'alumni' | 'teaching';
export type ProfessorType = 'professor' | 'adjunct' | 'lecturer';

export const MAX_MEDIA = 6;
export const MAX_DOCUMENTS = 20;

export type School = { id: string; name: string; shortName: string | null; nameEn: string | null; region: 'domestic' | 'overseas'; isActive: boolean };
export type ExpertDocument = {
  id: string;
  kind: DocKind;
  title: string;
  fileId: string;
  status: 'pending' | 'verified' | 'rejected';
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};
export type ExpertMedia = { id: string; url: string; title: string | null; status: 'pending' | 'approved' | 'rejected'; reviewNote: string | null; /** 운영자가 노출을 중지한 시각 · 사유(승인된 영상만) */ hiddenAt: string | null; hiddenReason: string | null; createdAt: string };
/** 학교 상태(출신 학교만): 졸업 · 수료 · 재학 중 */
export type SchoolStatus = 'graduated' | 'completed' | 'enrolled';
export type ExpertSchool = { schoolId: string; name: string; relation: SchoolRelation; detail: string | null; status: SchoolStatus | null; region: 'domestic' | 'overseas'; shortName: string | null };

const SCHOOL_COLS = 'id, name, short_name, name_en, region, is_active';
type SchoolRow = { id: string; name: string; short_name: string | null; name_en: string | null; region: 'domestic' | 'overseas'; is_active: boolean };
export const toSchool = (r: SchoolRow): School => ({ id: r.id, name: r.name, shortName: r.short_name, nameEn: r.name_en, region: r.region, isActive: r.is_active });

const DOC_COLS = 'd.id, d.kind, d.title, d.file_id, d.status, d.review_note, d.reviewed_at::text, d.created_at::text';
type DocRow = { id: string; kind: DocKind; title: string; file_id: string; status: ExpertDocument['status']; review_note: string | null; reviewed_at: string | null; created_at: string };
export const toDoc = (r: DocRow): ExpertDocument => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  fileId: r.file_id,
  status: r.status,
  reviewNote: r.review_note,
  reviewedAt: r.reviewed_at,
  createdAt: r.created_at,
});
export { DOC_COLS };

const MEDIA_COLS = 'v.id, v.url, v.title, v.status, v.review_note, v.hidden_at::text, v.hidden_reason, v.created_at::text';
type MediaRow = { id: string; url: string; title: string | null; status: ExpertMedia['status']; review_note: string | null; hidden_at: string | null; hidden_reason: string | null; created_at: string };
export const toMedia = (r: MediaRow): ExpertMedia => ({ id: r.id, url: r.url, title: r.title, status: r.status, reviewNote: r.review_note, hiddenAt: r.hidden_at, hiddenReason: r.hidden_reason, createdAt: r.created_at });
export { MEDIA_COLS };

export async function listSchools(db: SqlExecutor, q?: string | undefined, includeInactive = false) {
  const params: unknown[] = [];
  const where: string[] = [];
  if (!includeInactive) where.push('is_active');
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    where.push(`(name ilike $1 or short_name ilike $1 or name_en ilike $1)`);
  }
  const { rows } = await db.query<SchoolRow>(
    `select ${SCHOOL_COLS} from schools ${where.length ? `where ${where.join(' and ')}` : ''} order by region, name limit 500`,
    params,
  );
  return rows.map(toSchool);
}

async function schoolsOf(db: SqlExecutor, expertId: string): Promise<ExpertSchool[]> {
  const { rows } = await db.query<{ school_id: string; name: string; relation: SchoolRelation; detail: string | null; status: SchoolStatus | null; region: 'domestic' | 'overseas'; short_name: string | null }>(
    `select es.school_id, s.name, s.short_name, es.relation, es.detail, es.status, s.region from expert_schools es join schools s on s.id = es.school_id
      where es.expert_id = $1 order by es.relation, s.name`,
    [expertId],
  );
  return rows.map((r) => ({ schoolId: r.school_id, name: r.name, relation: r.relation, detail: r.detail, status: r.status, region: r.region, shortName: r.short_name }));
}

async function requireOwnProfile(db: SqlExecutor, expertId: string, lock = false) {
  const r = (
    await db.query<{ status: string }>(`select status from expert_profiles where user_id = $1${lock ? ' for update' : ''}`, [expertId])
  ).rows[0];
  if (!r) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  if (r.status === 'suspended') throw new ApiError(403, 'expert.suspended', '정지된 프로필이에요.');
}

/** 내 경력 전부(상태 포함) */
export async function getOwnCredentials(db: SqlExecutor, expertId: string) {
  const p = (
    await db.query<{ birth_year: number | null; gender: 'female' | 'male' | null; professor_type: ProfessorType | null }>(
      'select birth_year, gender, professor_type from expert_profiles where user_id = $1',
      [expertId],
    )
  ).rows[0];
  if (!p) throw new ApiError(404, 'not_found', '전문가 프로필이 없어요.');
  const docs = (await db.query<DocRow>(`select ${DOC_COLS} from expert_documents d where d.expert_id = $1 order by d.created_at`, [expertId])).rows;
  const media = (await db.query<MediaRow>(`select ${MEDIA_COLS} from expert_media v where v.expert_id = $1 order by v.created_at`, [expertId])).rows;
  return {
    details: { birthYear: p.birth_year, gender: p.gender, professorType: p.professor_type },
    schools: await schoolsOf(db, expertId),
    documents: docs.map(toDoc),
    media: media.map(toMedia),
  };
}

const ageBand = (birthYear: number | null) => {
  if (!birthYear) return null;
  const age = new Date().getFullYear() - birthYear;
  return `${Math.max(10, Math.floor(age / 10) * 10)}대`;
};

/** 공개 경력: 확인된 서류 제목 · 승인된 영상 · 학교 · 나이대 */
/** 공개 경력 정보. 이름 가리기 승인 선생님은 얼굴이 나올 수 있는 소개 영상을 빼고 이력만(앱 v14: 사진 숨김 · 이력 표시) */
export async function getPublicCredentials(db: SqlExecutor, expertId: string, opts: { anonymous?: boolean } = {}) {
  const own = await getOwnCredentials(db, expertId);
  // 선생님이 상세에서 뺀 학교 · 소개 영상은 여기서도 뺀다(웹 v17)
  const p = (await db.query<{ career: Career | null; student_view: StudentView | null }>('select career, student_view from expert_profiles where user_id = $1', [expertId])).rows[0];
  const hidden = hiddenSchools(p?.career ?? null, p?.student_view ?? null);
  const KIND: Record<string, string> = { ed: 'education', ex: 'education', af: 'employment', pf: 'employment', jd: 'employment', aw: 'award' };
  const offKinds = new Set<string | undefined>((p?.student_view?.off ?? []).map((x) => KIND[x.split(':')[0]!]));
  const names = (s: ExpertSchool) => [s.name, s.shortName].filter(Boolean);
  const shown = own.schools.filter((s) => !names(s).some((n) => hidden[s.relation].includes(n!)));
  const noVideo = opts.anonymous || p?.student_view?.off?.includes('yt');
  const verified = own.documents.filter((d) => d.status === 'verified');
  return {
    verified: verified.length > 0,
    // 서류 제목에는 파일 이름이 들어 있어, 뺀 항목이 있는 종류는 제목을 주지 않는다
    credentials: verified.filter((d) => !offKinds.has(d.kind)).map((d) => ({ kind: d.kind, title: d.title })),
    media: noVideo ? [] : own.media.filter((m) => m.status === 'approved' && !m.hiddenAt).map((m) => ({ id: m.id, url: m.url, title: m.title })),
    schools: shown.map(({ shortName: _s, ...s }) => s),
    ageBand: ageBand(own.details.birthYear),
    gender: own.details.gender,
    professorType: own.details.professorType,
  };
}

export async function updateDetails(
  db: Db,
  expertId: string,
  input: { birthYear?: number | null | undefined; gender?: 'female' | 'male' | null | undefined; professorType?: ProfessorType | null | undefined },
) {
  await requireOwnProfile(db, expertId);
  if (input.professorType !== undefined) await requireCareerReviewed(db, expertId);
  // 올해(한국 시간) 이후 연도는 받지 않는다(QA H-3: 2030년이 '10대'로 공개되던 것)
  const thisYear = new Date(Date.now() + 9 * 3600_000).getUTCFullYear();
  if (typeof input.birthYear === 'number' && input.birthYear > thisYear) {
    throw new ApiError(400, 'validation', '태어난 해를 확인해 주세요.');
  }
  await db.query(
    `update expert_profiles set
        birth_year = case when $2::boolean then $3::int else birth_year end,
        gender = case when $4::boolean then $5::text else gender end,
        professor_type = case when $6::boolean then $7::text else professor_type end
      where user_id = $1`,
    [
      expertId,
      input.birthYear !== undefined,
      input.birthYear ?? null,
      input.gender !== undefined,
      input.gender ?? null,
      input.professorType !== undefined,
      input.professorType ?? null,
    ],
  );
  return getOwnCredentials(db, expertId);
}

export async function replaceSchools(
  db: Db,
  expertId: string,
  list: { schoolId: string; relation: SchoolRelation; detail?: string | undefined; status?: SchoolStatus | null | undefined }[],
) {
  await db.transaction(async (tx) => {
    await requireOwnProfile(tx, expertId, true);
    await requireCareerReviewed(tx, expertId);
    const ids = [...new Set(list.map((s) => s.schoolId))];
    if (ids.length) {
      const n = (await tx.query<{ n: number }>('select count(*)::int as n from schools where id = any($1::uuid[]) and is_active', [ids])).rows[0]!.n;
      if (n !== ids.length) throw new ApiError(400, 'validation', '없는 학교가 들어 있어요.');
    }
    await tx.query('delete from expert_schools where expert_id = $1', [expertId]);
    // 같은 학교 · 관계가 두 번 오면 먼저 온 것만
    const rows = [...new Map(list.map((s) => [`${s.schoolId}:${s.relation}`, s] as const).reverse()).values()];
    if (rows.length) {
      await tx.query(
        `insert into expert_schools (expert_id, school_id, relation, detail, status)
         select $1, s.* from unnest($2::uuid[], $3::text[], $4::text[], $5::text[]) as s`,
        [
          expertId,
          rows.map((s) => s.schoolId),
          rows.map((s) => s.relation),
          rows.map((s) => s.detail?.trim() || null),
          // 졸업 · 수료 · 재학 중은 출신 학교에만 둔다
          rows.map((s) => (s.relation === 'alumni' ? (s.status ?? null) : null)),
        ],
      );
    }
  });
  return schoolsOf(db, expertId);
}

/** 서류 추가: 내가 올린 verification 파일, 다른 서류에 안 쓴 것 */
export async function addDocument(db: Db, expertId: string, input: { kind: DocKind; title: string; fileId: string }) {
  return db.transaction(async (tx) => {
    await requireOwnProfile(tx, expertId, true);
    const m = (
      await tx.query<{ ok: boolean }>(
        `select (m.owner_id = $2 and m.purpose = 'verification' and m.status = 'uploaded'
                 and not exists (select 1 from expert_documents d where d.file_id = m.id)) as ok
           from media_files m where m.id = $1`,
        [input.fileId, expertId],
      )
    ).rows[0];
    if (!m?.ok) throw new ApiError(404, 'not_found', '서류 파일이 없어요.');
    const n = (await tx.query<{ n: number }>('select count(*)::int as n from expert_documents where expert_id = $1', [expertId])).rows[0]!.n;
    if (n >= MAX_DOCUMENTS) throw new ApiError(409, 'document.too_many', `서류는 ${MAX_DOCUMENTS}개까지 올릴 수 있어요.`);
    const r = (
      await tx.query<DocRow>(
        `insert into expert_documents (expert_id, kind, title, file_id) values ($1, $2, $3, $4)
         returning id, kind, title, file_id, status, review_note, reviewed_at::text, created_at::text`,
        [expertId, input.kind, input.title, input.fileId],
      )
    ).rows[0]!;
    return toDoc(r);
  });
}

export async function deleteDocument(db: SqlExecutor, expertId: string, id: string) {
  const r = await db.query('delete from expert_documents where id = $1 and expert_id = $2 returning id', [id, expertId]);
  if (!r.rows.length) throw new ApiError(404, 'not_found', '서류가 없어요.');
}

export async function addMedia(db: Db, expertId: string, input: { url: string; title?: string | undefined }) {
  return db.transaction(async (tx) => {
    await requireOwnProfile(tx, expertId, true);
    const n = (await tx.query<{ n: number }>(`select count(*)::int as n from expert_media where expert_id = $1 and status <> 'rejected'`, [expertId])).rows[0]!.n;
    if (n >= MAX_MEDIA) throw new ApiError(409, 'media.too_many', `소개 영상은 ${MAX_MEDIA}개까지 올릴 수 있어요.`);
    // 주소 모양이 달라도(watch?v= · youtu.be/) 같은 영상이면 막는다(QA L-4)
    const vid = youtubeIdOf(input.url);
    if (vid) {
      const urls = (await tx.query<{ url: string }>(`select url from expert_media where expert_id = $1 and status <> 'rejected'`, [expertId])).rows;
      if (urls.some((u) => youtubeIdOf(u.url) === vid)) throw new ApiError(409, 'media.duplicate', '이미 올린 영상이에요.');
    }
    const r = (
      await tx.query<MediaRow>(
        `insert into expert_media (expert_id, url, title) values ($1, $2, $3) returning id, url, title, status, review_note, hidden_at::text, hidden_reason, created_at::text`,
        [expertId, input.url, input.title?.trim() || null],
      )
    ).rows[0]!;
    return toMedia(r);
  });
}

export async function deleteMedia(db: SqlExecutor, expertId: string, id: string) {
  const r = await db.query('delete from expert_media where id = $1 and expert_id = $2 returning id', [id, expertId]);
  if (!r.rows.length) throw new ApiError(404, 'not_found', '영상이 없어요.');
}

// ── 관리자 확인 ──

export async function reviewDocument(db: Db, adminId: string, id: string, verify: boolean, reason?: string) {
  return db.transaction(async (tx) => {
    const d = (
      await tx.query<DocRow & { expert_id: string }>(
        `update expert_documents d set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
          where d.id = $1 and d.status = 'pending'
          returning ${DOC_COLS}, d.expert_id`,
        [id, verify ? 'verified' : 'rejected', verify ? null : (reason ?? null), adminId],
      )
    ).rows[0];
    if (!d) throw new ApiError(409, 'document.not_pending', '확인을 기다리는 서류가 아니에요.');
    await audit(tx, { actorId: adminId, action: verify ? 'expert_document.verify' : 'expert_document.reject', targetType: 'expert_document', targetId: id, detail: reason ? { reason } : {} });
    await notify(tx, d.expert_id, {
      kind: 'notice',
      title: verify ? `경력 서류를 확인했어요: ${d.title}` : `경력 서류를 확인하지 못했어요: ${d.title}`,
      body: verify ? '프로필에 "경력 확인됨"으로 보여요.' : (reason ?? ''),
      link: '#/pro/profile',
    });
    return toDoc(d);
  });
}

export async function reviewMedia(db: Db, adminId: string, id: string, approve: boolean, reason?: string) {
  return db.transaction(async (tx) => {
    const v = (
      await tx.query<MediaRow & { expert_id: string }>(
        `update expert_media v set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
          where v.id = $1 and v.status = 'pending'
          returning ${MEDIA_COLS}, v.expert_id`,
        [id, approve ? 'approved' : 'rejected', approve ? null : (reason ?? null), adminId],
      )
    ).rows[0];
    if (!v) throw new ApiError(409, 'media.not_pending', '확인을 기다리는 영상이 아니에요.');
    await audit(tx, { actorId: adminId, action: approve ? 'expert_media.approve' : 'expert_media.reject', targetType: 'expert_media', targetId: id, detail: reason ? { reason } : {} });
    await notify(tx, v.expert_id, {
      kind: 'notice',
      title: approve ? '소개 영상이 프로필에 올라갔어요' : '소개 영상을 올리지 못했어요',
      body: approve ? (v.title ?? v.url) : (reason ?? ''),
      link: '#/pro/profile',
    });
    return toMedia(v);
  });
}

/** 공개 중인 소개 영상 노출 중지(reason) · 다시 공개(null). 승인 상태는 그대로 두고 학생에게만 안 보인다. */
export async function setMediaHidden(db: Db, adminId: string, id: string, reason: string | null) {
  return db.transaction(async (tx) => {
    const hide = reason !== null;
    const v = (
      await tx.query<MediaRow & { expert_id: string }>(
        `update expert_media v set hidden_at = case when $2::boolean then now() end, hidden_reason = $3
          where v.id = $1 and v.status = 'approved' and (v.hidden_at is null) = $2::boolean
          returning ${MEDIA_COLS}, v.expert_id`,
        [id, hide, reason],
      )
    ).rows[0];
    if (!v) throw new ApiError(409, 'media.not_public', hide ? '공개 중인 영상이 아니에요.' : '노출을 중지한 영상이 아니에요.');
    await audit(tx, { actorId: adminId, action: hide ? 'expert_media.hide' : 'expert_media.show', targetType: 'expert_media', targetId: id, detail: hide ? { reason } : {} });
    await notify(tx, v.expert_id, {
      kind: 'notice',
      title: hide ? '소개 영상이 학생에게 보이지 않게 됐어요' : '소개 영상을 다시 공개했어요',
      body: [v.title ?? v.url, reason].filter(Boolean).join(' · '),
      link: '#/pro/profile',
    });
    return toMedia(v);
  });
}
