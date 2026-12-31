// 산 악보 PDF: 쪽 이미지를 한 PDF로 묶어 산 사람 · 올린 선생님에게 내려받기 주소를 준다.
// 처음 요청 때 만들어 저장소에 두고(노트의 pdf_file_id) 다음부터는 그 파일을 쓴다.
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { toJpeg } from '../../lib/images.js';
import type { FileStorage } from '../../lib/storage.js';
import { DOWNLOAD_URL_TTL_SEC, requireStorage } from '../uploads/service.js';

// A4 가로(pt). 쪽마다 이 너비에 맞추고 세로는 그림 비율대로
const PAGE_WIDTH_PT = 595.28;

/** 쪽 이미지를 순서대로 한 PDF로 묶는다(산 악보 · 코멘트 노트가 같이 쓴다) */
export async function buildPdf(storage: FileStorage, pages: { storage_path: string; mime_type: string }[], title: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer('LessonLink');
  pdf.setCreator('LessonLink');
  for (const p of pages) {
    const data = await storage.read(p.storage_path);
    const image =
      p.mime_type === 'image/png' ? await pdf.embedPng(data) : p.mime_type === 'image/jpeg' ? await pdf.embedJpg(data) : await pdf.embedJpg(await toJpeg(data));
    const height = (PAGE_WIDTH_PT * image.height) / image.width;
    pdf.addPage([PAGE_WIDTH_PT, height]).drawImage(image, { x: 0, y: 0, width: PAGE_WIDTH_PT, height });
  }
  return Buffer.from(await pdf.save());
}

/**
 * 산 악보 PDF 내려받기 주소. 산 사람(결제 끝난 주문)과 올린 선생님만.
 * 산 사람이 처음 받으면 주문에 받은 시각을 남긴다.
 */
export async function notePdfDownload(db: Db, storage: FileStorage | undefined, userId: string, id: string): Promise<{ url: string; expiresInSec: number; pageCount: number }> {
  const store = requireStorage(storage);
  const note = (
    await db.query<{ expert_id: string; title: string; pdf_file_id: string | null; pdf_path: string | null; order_id: string | null }>(
      `select n.expert_id, n.title, n.pdf_file_id,
              (select m.storage_path from media_files m where m.id = n.pdf_file_id and m.status = 'uploaded') as pdf_path,
              (select o.id from orders o where o.note_id = n.id and o.buyer_id = $2 and o.status in ('paid', 'completed')
                order by o.paid_at desc nulls last limit 1) as order_id
         from comment_notes n where n.id = $1`,
      [id, userId],
    )
  ).rows[0];
  if (!note || (note.expert_id !== userId && !note.order_id)) throw new ApiError(404, 'not_found', '악보가 없어요.');
  const pages = (
    await db.query<{ storage_path: string; mime_type: string }>(
      `select m.storage_path, m.mime_type from comment_note_pages p join media_files m on m.id = p.file_id
        where p.note_id = $1 and m.status = 'uploaded' order by p.page_no`,
      [id],
    )
  ).rows;
  if (!pages.length) throw new ApiError(409, 'note.no_pages', '악보 쪽이 없어요.');
  let path = note.pdf_path;
  if (!path) {
    let data: Buffer;
    try {
      data = await buildPdf(store, pages, note.title);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(503, 'note.pdf_failed', 'PDF를 만들지 못했어요. 잠시 후 다시 해 주세요.');
    }
    const fileId = randomUUID();
    path = `notes/${id}/score-${fileId}.pdf`;
    await store.write(path, data, 'application/pdf');
    await db.transaction(async (tx) => {
      await tx.query(
        `insert into media_files (id, owner_id, purpose, storage_path, file_type, mime_type, file_size, status, uploaded_at)
         values ($1, $2, 'note_pdf', $3, 'document', 'application/pdf', $4, 'uploaded', now())`,
        [fileId, note.expert_id, path, data.length],
      );
      // 두 사람이 동시에 처음 받으면 두 번 만들어질 수 있다. 나중 것을 쓰고 앞의 기록은 지움으로 바꾼다
      await tx.query(`update media_files set status = 'deleted', deleted_at = now() where id = (select pdf_file_id from comment_notes where id = $1)`, [id]);
      await tx.query('update comment_notes set pdf_file_id = $2 where id = $1', [id, fileId]);
    });
  }
  if (note.order_id) await db.query('update orders set note_downloaded_at = coalesce(note_downloaded_at, now()) where id = $1', [note.order_id]);
  const url = await store.createDownloadUrl(path, { expiresInSec: DOWNLOAD_URL_TTL_SEC, downloadName: `lessonlink-score-${id.slice(0, 8)}.pdf` });
  return { url, expiresInSec: DOWNLOAD_URL_TTL_SEC, pageCount: pages.length };
}
