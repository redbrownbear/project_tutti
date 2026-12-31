import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import {
  addDocument,
  addMedia,
  deleteDocument,
  deleteMedia,
  DOC_COLS,
  getOwnCredentials,
  getPublicCredentials,
  listSchools,
  MEDIA_COLS,
  replaceSchools,
  reviewDocument,
  reviewMedia,
  setMediaHidden,
  toDoc,
  toMedia,
  toSchool,
  updateDetails,
} from './credentials.js';
import { linkSchoolName, linkSchoolNameIn, listSchoolsForAdmin, listUnlistedSchools, rejectSchoolName } from './schools.js';
import { getPublicExpert } from './service.js';

/** 유튜브 주소만(보기 · 짧은 주소 · 쇼츠 · 임베드) */
export const YOUTUBE = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|embed\/)|youtu\.be\/)[\w-]{6,}/;

const detailsBody = z
  .object({
    birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
    gender: z.enum(['female', 'male']).nullable().optional(),
    professorType: z.enum(['professor', 'adjunct', 'lecturer']).nullable().optional(),
  })
  .strict();
const schoolsBody = z
  .object({
    schools: z
      .array(
        z
          .object({
            schoolId: z.string().regex(UUID),
            relation: z.enum(['alumni', 'teaching']),
            detail: z.string().trim().max(50).optional(),
            status: z.enum(['graduated', 'completed', 'enrolled']).nullable().optional(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();
const documentBody = z
  .object({ kind: z.enum(['education', 'employment', 'award', 'other']), title: z.string().trim().min(1).max(100), fileId: z.string().regex(UUID) })
  .strict();
const mediaBody = z.object({ url: z.string().trim().max(300).regex(YOUTUBE, '유튜브 주소만 넣을 수 있어요.'), title: z.string().trim().max(100).optional() }).strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const schoolBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    shortName: z.string().trim().max(30).nullable().optional(),
    nameEn: z.string().trim().max(150).nullable().optional(),
    region: z.enum(['domestic', 'overseas']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const rejectSchoolBody = z.object({ name: z.string().trim().min(1).max(100), reason: z.string().trim().min(1).max(100), note: z.string().trim().min(1).max(500) }).strict();

/** 내 경력(선생님). /experts/profile/* 는 로그인 미들웨어 뒤 — registerExpertProfileRoutes 다음에 등록한다. */
export function registerCredentialRoutes(app: App, deps: AppDeps) {
  app.get('/experts/profile/credentials', async (c) => c.json(await getOwnCredentials(deps.db, c.get('user').id)));
  app.patch('/experts/profile/details', async (c) => c.json(await updateDetails(deps.db, c.get('user').id, await readBody(c, detailsBody))));
  app.put('/experts/profile/schools', async (c) => {
    const { schools } = await readBody(c, schoolsBody);
    return c.json({ schools: await replaceSchools(deps.db, c.get('user').id, schools) });
  });
  app.post('/experts/profile/documents', async (c) =>
    c.json({ document: await addDocument(deps.db, c.get('user').id, await readBody(c, documentBody)) }, 201),
  );
  app.delete('/experts/profile/documents/:id', async (c) => {
    await deleteDocument(deps.db, c.get('user').id, idParam(c, '서류가 없어요.'));
    return c.json({ ok: true });
  });
  app.post('/experts/profile/media', async (c) => c.json({ media: await addMedia(deps.db, c.get('user').id, await readBody(c, mediaBody)) }, 201));
  app.delete('/experts/profile/media/:id', async (c) => {
    await deleteMedia(deps.db, c.get('user').id, idParam(c, '영상이 없어요.'));
    return c.json({ ok: true });
  });
}

/** 공개: 학교 목록 · 선생님 경력 */
export function registerPublicCredentialRoutes(app: App, deps: AppDeps) {
  app.get('/schools', async (c) => {
    const q = c.req.query('q')?.trim().slice(0, 50) || undefined;
    return c.json({ schools: await listSchools(deps.db, q) });
  });
  app.get('/experts/:id/credentials', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    const expert = await getPublicExpert(deps.db, id);
    if (!expert) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json(await getPublicCredentials(deps.db, id, { anonymous: expert.anonymous }));
  });
}

const pickStatus = <T extends string>(raw: string | undefined, all: readonly T[], def: T): T => {
  if (raw === undefined) return def;
  if (!(all as readonly string[]).includes(raw)) throw new BadRequest('status가 올바르지 않아요.');
  return raw as T;
};

/** 관리자: 서류 확인 · 영상 승인 · 학교 관리. /admin/* 미들웨어 뒤에서 등록한다. */
export function registerAdminCredentialRoutes(app: App, deps: AppDeps) {
  app.get('/admin/expert-documents', async (c) => {
    const status = pickStatus(c.req.query('status'), ['pending', 'verified', 'rejected'] as const, 'pending');
    const expertId = c.req.query('expertId');
    if (expertId && !UUID.test(expertId)) throw new BadRequest('expertId가 올바르지 않아요.');
    const { rows } = await deps.db.query<Parameters<typeof toDoc>[0] & { expert_id: string; expert_name: string | null }>(
      `select ${DOC_COLS}, d.expert_id, u.display_name as expert_name from expert_documents d join users u on u.id = d.expert_id
        where d.status = $1 ${expertId ? 'and d.expert_id = $2' : ''} order by d.created_at ${status === 'pending' ? 'asc' : 'desc'} limit 200`,
      expertId ? [status, expertId] : [status],
    );
    return c.json({ documents: rows.map((r) => ({ ...toDoc(r), expertId: r.expert_id, expertName: r.expert_name })) });
  });
  app.get('/admin/expert-documents/:id/file', async (c) => {
    const id = idParam(c, '서류가 없어요.');
    if (!deps.storage) throw new ApiError(503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const m = (
      await deps.db.query<{ storage_path: string; status: string }>(
        'select m.storage_path, m.status from expert_documents d join media_files m on m.id = d.file_id where d.id = $1',
        [id],
      )
    ).rows[0];
    if (!m || m.status !== 'uploaded') return fail(c, 404, 'not_found', '서류 파일이 없어요.');
    await audit(deps.db, { actorId: c.get('user').id, action: 'expert_document.open', targetType: 'expert_document', targetId: id, detail: { reason: c.req.query('reason')?.trim().slice(0, 100) || null } });
    return c.json({ url: await deps.storage.createDownloadUrl(m.storage_path, { expiresInSec: 300 }), expiresInSec: 300 });
  });
  app.post('/admin/expert-documents/:id/verify', async (c) =>
    c.json({ document: await reviewDocument(deps.db, c.get('user').id, idParam(c, '서류가 없어요.'), true) }),
  );
  app.post('/admin/expert-documents/:id/reject', async (c) => {
    const id = idParam(c, '서류가 없어요.');
    const { reason } = await readBody(c, reasonBody);
    return c.json({ document: await reviewDocument(deps.db, c.get('user').id, id, false, reason) });
  });

  app.get('/admin/expert-media', async (c) => {
    const status = pickStatus(c.req.query('status'), ['pending', 'approved', 'hidden', 'rejected'] as const, 'pending');
    // expertId를 주면 그 선생님의 영상 전부(심사 패널에서 서류와 함께 본다)
    const expertId = c.req.query('expertId');
    if (expertId !== undefined && !UUID.test(expertId)) throw new BadRequest('expertId가 올바르지 않아요.');
    const { rows } = await deps.db.query<Parameters<typeof toMedia>[0] & { expert_id: string; expert_name: string | null }>(
      `select ${MEDIA_COLS}, v.expert_id, u.display_name as expert_name from expert_media v join users u on u.id = v.expert_id
        where ${expertId ? 'v.expert_id = $1' : `(case when v.hidden_at is not null then 'hidden' else v.status end) = $1`} order by v.created_at ${status === 'pending' || expertId ? 'asc' : 'desc'} limit 200`,
      [expertId ?? status],
    );
    return c.json({ media: rows.map((r) => ({ ...toMedia(r), expertId: r.expert_id, expertName: r.expert_name })) });
  });
  app.post('/admin/expert-media/:id/approve', async (c) =>
    c.json({ media: await reviewMedia(deps.db, c.get('user').id, idParam(c, '영상이 없어요.'), true) }),
  );
  app.post('/admin/expert-media/:id/reject', async (c) => {
    const id = idParam(c, '영상이 없어요.');
    const { reason } = await readBody(c, reasonBody);
    return c.json({ media: await reviewMedia(deps.db, c.get('user').id, id, false, reason) });
  });

  // 공개 중인 영상 노출 중지(사유 필수) · 다시 공개
  app.post('/admin/expert-media/:id/hide', async (c) => {
    const id = idParam(c, '영상이 없어요.');
    const { reason } = await readBody(c, reasonBody);
    return c.json({ media: await setMediaHidden(deps.db, c.get('user').id, id, reason) });
  });
  app.post('/admin/expert-media/:id/show', async (c) => c.json({ media: await setMediaHidden(deps.db, c.get('user').id, idParam(c, '영상이 없어요.'), null) }));

  app.get('/admin/schools', async (c) => c.json({ schools: await listSchoolsForAdmin(deps.db, c.req.query('q')?.trim() || undefined) }));
  app.get('/admin/schools/unlisted', async (c) => c.json({ schools: await listUnlistedSchools(deps.db) }));
  app.post('/admin/schools/:id/link', async (c) => {
    const id = idParam(c, '학교가 없어요.');
    const { name } = await readBody(c, z.object({ name: z.string().trim().min(1).max(100) }).strict());
    return c.json(await linkSchoolName(deps.db, c.get('user').id, id, name));
  });
  app.post('/admin/schools/unlisted/reject', async (c) =>
    c.json(await rejectSchoolName(deps.db, c.get('user').id, await readBody(c, rejectSchoolBody))),
  );
  app.post('/admin/schools', async (c) => {
    // linkName: 선생님이 적어 낸 이름. 정식 이름을 다르게 넣어도 그 선생님들의 출강 학교로 이어진다(추가하고 연결)
    const { linkName, ...b } = await readBody(c, schoolBody.extend({ linkName: z.string().trim().min(1).max(100).optional() }));
    const r = await deps.db.transaction(async (tx) => {
      const added = await tx.query<Parameters<typeof toSchool>[0]>(
        `insert into schools (name, short_name, name_en, region, is_active) values ($1, $2, $3, $4, $5)
         on conflict (name) do nothing returning id, name, short_name, name_en, region, is_active`,
        [b.name, b.shortName ?? null, b.nameEn ?? null, b.region ?? 'domestic', b.isActive ?? true],
      );
      if (added.rows[0]) await audit(tx, { actorId: c.get('user').id, action: 'school.create', targetType: 'school', targetId: added.rows[0].id, detail: b });
      if (added.rows[0] && linkName) await linkSchoolNameIn(tx, c.get('user').id, added.rows[0].id, linkName);
      return added;
    });
    if (!r.rows[0]) return fail(c, 409, 'school.exists', '같은 이름의 학교가 있어요.');
    return c.json({ school: toSchool(r.rows[0]) }, 201);
  });
  app.patch('/admin/schools/:id', async (c) => {
    const id = idParam(c, '학교가 없어요.');
    const b = await readBody(c, schoolBody.partial());
    const sets: string[] = [];
    const params: unknown[] = [id];
    const put = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    if (b.name !== undefined) put('name', b.name);
    if (b.shortName !== undefined) put('short_name', b.shortName);
    if (b.nameEn !== undefined) put('name_en', b.nameEn);
    if (b.region !== undefined) put('region', b.region);
    if (b.isActive !== undefined) put('is_active', b.isActive);
    if (!sets.length) throw new BadRequest('바꿀 값이 없어요.');
    const r = await deps.db
      .transaction(async (tx) => {
        const updated = await tx.query<Parameters<typeof toSchool>[0]>(
          `update schools set ${sets.join(', ')} where id = $1 returning id, name, short_name, name_en, region, is_active`,
          params,
        );
        if (updated.rows.length) await audit(tx, { actorId: c.get('user').id, action: 'school.update', targetType: 'school', targetId: id, detail: b });
        return updated;
      })
      .catch((e: unknown) => {
        if (String((e as Error).message).includes('unique')) throw new ApiError(409, 'school.exists', '같은 이름의 학교가 있어요.');
        throw e;
      });
    if (!r.rows[0]) return fail(c, 404, 'not_found', '학교가 없어요.');
    return c.json({ school: toSchool(r.rows[0]) });
  });
}
