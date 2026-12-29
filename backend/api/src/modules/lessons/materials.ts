// 레슨 미리 볼 자료(web v4 #18): 악보 · 영상 · 메모 · 유튜브 링크. 그 예약의 수강생 · 선생님만 보고,
// 올린 사람이 레슨 시작 전까지 더하거나 지운다. 파일은 media_files(용도 lesson_material), 보기는 /media/:id/access.
// 레슨 화면에서 같은 학생 · 선생님의 지난 코멘트(크리틱) 목록도 연다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { youtubeIdOf } from '../../lib/youtube.js';
import { orderKindSql } from '../../lib/sql.js';
import { ACTIVE_LESSON_STATUSES } from './schedule.js';

export type LessonMaterial = {
  id: string;
  kind: 'score' | 'video' | 'memo' | 'youtube';
  title: string | null;
  mediaFileId: string | null;
  fileType: string | null;
  youtubeUrl: string | null;
  memo: string | null;
  mine: boolean;
  byRole: 'buyer' | 'expert' | null;
  createdAt: string;
};

/** 한 예약에 올릴 수 있는 자료 수 — 입력 남용 방지선 */
const MAX_MATERIALS = 20;

async function party(db: SqlExecutor, orderId: string, userId: string) {
  const o = (
    await db.query<{ buyer_id: string; expert_id: string; status: string; starts_at: string }>(
      `select o.buyer_id, o.expert_id, o.status, b.starts_at::text from orders o join lesson_bookings b on b.order_id = o.id where o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!o || (o.buyer_id !== userId && o.expert_id !== userId)) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
  return o;
}

export async function listMaterials(db: SqlExecutor, userId: string, orderId: string): Promise<LessonMaterial[]> {
  const o = await party(db, orderId, userId);
  return (
    await db.query<{
      id: string;
      kind: LessonMaterial['kind'];
      title: string | null;
      media_file_id: string | null;
      file_type: string | null;
      youtube_url: string | null;
      memo: string | null;
      uploader_id: string | null;
      created_at: string;
    }>(
      `select l.id, l.kind, l.title, l.media_file_id, m.file_type, l.youtube_url, l.memo, l.uploader_id, l.created_at::text
         from lesson_materials l left join media_files m on m.id = l.media_file_id
        where l.order_id = $1 order by l.created_at`,
      [orderId],
    )
  ).rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    mediaFileId: r.media_file_id,
    fileType: r.file_type,
    youtubeUrl: r.youtube_url,
    memo: r.memo,
    mine: r.uploader_id === userId,
    byRole: r.uploader_id === o.buyer_id ? 'buyer' : r.uploader_id === o.expert_id ? 'expert' : null,
    createdAt: r.created_at,
  }));
}

function assertOpen(o: { status: string; starts_at: string }) {
  if (!(ACTIVE_LESSON_STATUSES as readonly string[]).includes(o.status) || Date.parse(o.starts_at) <= Date.now()) {
    throw new ApiError(409, 'lesson.materials_closed', '레슨 전까지만 자료를 올리거나 바꿀 수 있어요.');
  }
}

export async function addMaterial(
  db: SqlExecutor,
  userId: string,
  orderId: string,
  input: { kind: LessonMaterial['kind']; title?: string | undefined; fileId?: string | undefined; youtubeUrl?: string | undefined; memo?: string | undefined },
): Promise<LessonMaterial> {
  const o = await party(db, orderId, userId);
  assertOpen(o);
  const n = (await db.query<{ n: number }>('select count(*)::int as n from lesson_materials where order_id = $1', [orderId])).rows[0]!.n;
  if (n >= MAX_MATERIALS) throw new ApiError(409, 'lesson.materials_full', `자료는 ${MAX_MATERIALS}개까지 올릴 수 있어요.`);
  let fileId: string | null = null;
  let youtube: string | null = null;
  if (input.kind === 'youtube') {
    if (!input.youtubeUrl || !youtubeIdOf(input.youtubeUrl)) throw new ApiError(400, 'validation', '유튜브 주소를 확인해 주세요.');
    youtube = input.youtubeUrl.trim();
  } else if (input.kind === 'memo' && !input.fileId) {
    if (!input.memo?.trim()) throw new ApiError(400, 'validation', '메모를 적어 주세요.');
  } else {
    if (!input.fileId) throw new ApiError(400, 'validation', '파일을 올려 주세요.');
    const m = (
      await db.query<{ owner_id: string; purpose: string; status: string; file_type: string }>(
        'select owner_id, purpose, status, file_type from media_files where id = $1',
        [input.fileId],
      )
    ).rows[0];
    if (!m || m.owner_id !== userId || m.purpose !== 'lesson_material') throw new ApiError(400, 'validation', '올린 파일을 찾을 수 없어요.');
    if (m.status !== 'uploaded') throw new ApiError(409, 'upload.invalid_state', '아직 올리는 중인 파일이에요.');
    const ok =
      input.kind === 'score' ? ['image', 'document'].includes(m.file_type) : input.kind === 'video' ? ['video', 'audio'].includes(m.file_type) : true;
    if (!ok) throw new ApiError(400, 'validation', input.kind === 'score' ? '악보는 사진이나 PDF로 올려 주세요.' : '영상이나 녹음 파일을 올려 주세요.');
    fileId = input.fileId;
  }
  const id = (
    await db.query<{ id: string }>(
      `insert into lesson_materials (order_id, uploader_id, kind, title, media_file_id, youtube_url, memo)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [orderId, userId, input.kind, input.title?.trim() || null, fileId, youtube, input.memo?.trim() || null],
    )
  ).rows[0]!.id;
  return (await listMaterials(db, userId, orderId)).find((x) => x.id === id)!;
}

export async function deleteMaterial(db: SqlExecutor, userId: string, orderId: string, materialId: string): Promise<void> {
  const o = await party(db, orderId, userId);
  assertOpen(o);
  const r = await db.query('delete from lesson_materials where id = $1 and order_id = $2 and uploader_id = $3 returning id', [
    materialId,
    orderId,
    userId,
  ]);
  if (!r.rows.length) throw new ApiError(404, 'not_found', '내가 올린 자료만 지울 수 있어요.');
}

/** 이 학생이 이 선생님에게 받은 지난 코멘트(도착한 크리틱). 레슨 화면에서 연다 */
export async function pastFeedback(db: SqlExecutor, userId: string, orderId: string) {
  const o = await party(db, orderId, userId);
  const rows = (
    await db.query<{ id: string; title: string | null; delivered_at: string; submission_id: string | null }>(
      `select o.id, o.service_snapshot->>'title' as title, o.delivered_at::text,
              (select s.id from submissions s where s.order_id = o.id order by s.seq desc limit 1) as submission_id
         from orders o
        where o.buyer_id = $1 and o.expert_id = $2 and o.delivered_at is not null
          and ${orderKindSql('o.')} = 'crit' and o.status <> 'refunded'
        order by o.delivered_at desc limit 30`,
      [o.buyer_id, o.expert_id],
    )
  ).rows;
  return rows.map((r) => ({ orderId: r.id, title: r.title, deliveredAt: r.delivered_at, submissionId: r.submission_id }));
}
