// 정산 서류(2026-12-27 사용자 요청): 선생님이 사업자등록증 · 통장 사본을 올리고 운영팀이 확인한다.
// 어떤 서류가 해당되는지는 개인 / 사업자 구분으로 서버가 정한다. 꼭 받아야 지급할지는 정책값(기본 끔).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import type { TaxpayerKind } from './tax.js';

export const SETTLEMENT_DOC_TYPES = ['business_registration', 'bankbook'] as const;
export type SettlementDocType = (typeof SETTLEMENT_DOC_TYPES)[number];
export type SettlementDocStatus = 'pending' | 'verified' | 'rejected';

/** 구분별로 받는 서류. 개인은 통장 사본, 사업자는 사업자등록증 + 통장 사본 */
const DOCS_FOR: Record<TaxpayerKind, readonly SettlementDocType[]> = {
  individual: ['bankbook'],
  business: ['business_registration', 'bankbook'],
};
const REQUIRED_SETTING: Record<SettlementDocType, string> = {
  business_registration: 'settlement_biz_doc_required',
  bankbook: 'settlement_bankbook_doc_required',
};
export const DOC_LABEL: Record<SettlementDocType, string> = { business_registration: '사업자등록증', bankbook: '통장 사본' };

export type SettlementDocument = {
  id: string;
  type: SettlementDocType;
  fileId: string;
  status: SettlementDocStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};
export type SettlementDocSlot = { type: SettlementDocType; required: boolean; document: SettlementDocument | null };

type Row = { id: string; doc_type: SettlementDocType; file_id: string; status: SettlementDocStatus; review_note: string | null; reviewed_at: string | null; created_at: string };
const COLS = 'd.id, d.doc_type, d.file_id, d.status, d.review_note, d.reviewed_at::text, d.created_at::text';
const toDoc = (r: Row): SettlementDocument => ({
  id: r.id,
  type: r.doc_type,
  fileId: r.file_id,
  status: r.status,
  reviewNote: r.review_note,
  reviewedAt: r.reviewed_at,
  createdAt: r.created_at,
});

/** 선생님의 구분: 세무 정보가 있으면 그 값, 없으면 등록한 계좌의 값, 둘 다 없으면 개인 */
export async function settlementKind(db: SqlExecutor, expertId: string): Promise<TaxpayerKind> {
  const r = (
    await db.query<{ tax_kind: TaxpayerKind | null; business_type: string | null }>(
      `select (select taxpayer_kind from expert_tax_profiles where user_id = $1) as tax_kind,
              (select business_type from payout_accounts where expert_id = $1 and is_active and provider = 'bank') as business_type`,
      [expertId],
    )
  ).rows[0];
  return r?.tax_kind ?? (r?.business_type && r.business_type !== 'INDIVIDUAL' ? 'business' : 'individual');
}

async function requiredTypes(db: SqlExecutor, kind: TaxpayerKind): Promise<SettlementDocType[]> {
  const out: SettlementDocType[] = [];
  for (const t of DOCS_FOR[kind]) if ((await getSetting<boolean>(db, REQUIRED_SETTING[t])) === true) out.push(t);
  return out;
}

/** 이 구분에서 받는 서류 칸과 지금 올라와 있는 서류 */
export async function listSettlementDocSlots(db: SqlExecutor, expertId: string, kind: TaxpayerKind): Promise<SettlementDocSlot[]> {
  const required = await requiredTypes(db, kind);
  const rows = (await db.query<Row>(`select ${COLS} from settlement_documents d where d.expert_id = $1 and d.is_current`, [expertId])).rows;
  return DOCS_FOR[kind].map((type) => {
    const r = rows.find((x) => x.doc_type === type);
    return { type, required: required.includes(type), document: r ? toDoc(r) : null };
  });
}

/** 꼭 받아야 하는데 확인된 것이 없는 서류. 지급을 만들 때 본다 */
export async function missingSettlementDocs(db: SqlExecutor, expertId: string, kind: TaxpayerKind): Promise<SettlementDocType[]> {
  const required = await requiredTypes(db, kind);
  if (!required.length) return [];
  const ok = (
    await db.query<{ doc_type: SettlementDocType }>(`select doc_type from settlement_documents where expert_id = $1 and is_current and status = 'verified'`, [expertId])
  ).rows.map((r) => r.doc_type);
  return required.filter((t) => !ok.includes(t));
}

/** 서류를 올린다(같은 종류를 다시 올리면 새 것으로 바뀌고 다시 확인을 기다린다). 내가 올린 verification 파일만 */
export async function submitSettlementDoc(db: Db, expertId: string, input: { type: SettlementDocType; fileId: string }): Promise<SettlementDocument> {
  return db.transaction(async (tx) => {
    const st = (await tx.query<{ status: string }>('select status from expert_profiles where user_id = $1 for update', [expertId])).rows[0]?.status;
    if (!st || st === 'suspended') throw new ApiError(403, 'expert.not_approved', '선생님으로 가입한 뒤에 서류를 올릴 수 있어요.');
    if (!DOCS_FOR[await settlementKind(tx, expertId)].includes(input.type))
      throw new ApiError(400, 'settlement_doc.not_applicable', '사업자로 등록한 선생님만 올리는 서류예요.');
    const m = (
      await tx.query<{ ok: boolean }>(
        `select (m.owner_id = $2 and m.purpose = 'verification' and m.status = 'uploaded'
                 and not exists (select 1 from settlement_documents d where d.file_id = m.id)
                 and not exists (select 1 from expert_documents d where d.file_id = m.id)) as ok
           from media_files m where m.id = $1`,
        [input.fileId, expertId],
      )
    ).rows[0];
    if (!m?.ok) throw new ApiError(404, 'not_found', '서류 파일이 없어요.');
    await tx.query(`update settlement_documents set is_current = false where expert_id = $1 and doc_type = $2 and is_current`, [expertId, input.type]);
    const r = (
      await tx.query<Row>(
        `insert into settlement_documents as d (expert_id, doc_type, file_id) values ($1, $2, $3) returning ${COLS}`,
        [expertId, input.type, input.fileId],
      )
    ).rows[0]!;
    return toDoc(r);
  });
}

// --- 관리자 ---------------------------------------------------------------------------------------

export type AdminSettlementDocument = SettlementDocument & {
  expertId: string;
  expertName: string | null;
  taxpayerKind: TaxpayerKind;
  /** 사업자등록증과 견줘 볼 값(선생님이 적은 것) */
  bizNumber: string | null;
  bizName: string | null;
  bizOwner: string | null;
  holderName: string | null;
};

export async function listSettlementDocsForAdmin(db: SqlExecutor, status: SettlementDocStatus): Promise<AdminSettlementDocument[]> {
  const { rows } = await db.query<Row & { expert_id: string; expert_name: string | null; tax_kind: TaxpayerKind | null; biz_number: string | null; biz_name: string | null; biz_owner: string | null; business_type: string | null; company_name: string | null; business_number: string | null; representative_name: string | null; holder_name: string | null }>(
    `select ${COLS}, d.expert_id, u.display_name as expert_name, t.taxpayer_kind as tax_kind, t.biz_number, t.biz_name, t.biz_owner,
            a.business_type, a.company_name, a.business_number, a.representative_name, a.holder_name
       from settlement_documents d
       join users u on u.id = d.expert_id
       left join expert_tax_profiles t on t.user_id = d.expert_id
       left join payout_accounts a on a.expert_id = d.expert_id and a.is_active and a.provider = 'bank'
      where d.is_current and d.status = $1
      order by d.created_at ${status === 'pending' ? 'asc' : 'desc'} limit 200`,
    [status],
  );
  return rows.map((r) => ({
    ...toDoc(r),
    expertId: r.expert_id,
    expertName: r.expert_name,
    taxpayerKind: r.tax_kind ?? (r.business_type && r.business_type !== 'INDIVIDUAL' ? 'business' : 'individual'),
    bizNumber: r.biz_number ?? r.business_number,
    bizName: r.biz_name ?? r.company_name,
    bizOwner: r.biz_owner ?? r.representative_name,
    holderName: r.holder_name,
  }));
}

/** 서류 파일 경로(관리자가 열어 볼 때). 올린 파일이 지워졌으면 null */
export async function settlementDocFilePath(db: SqlExecutor, id: string): Promise<string | null> {
  const m = (
    await db.query<{ storage_path: string; status: string }>(
      'select m.storage_path, m.status from settlement_documents d join media_files m on m.id = d.file_id where d.id = $1',
      [id],
    )
  ).rows[0];
  return m && m.status === 'uploaded' ? m.storage_path : null;
}

export async function reviewSettlementDoc(db: Db, adminId: string, id: string, verify: boolean, reason?: string): Promise<SettlementDocument> {
  return db.transaction(async (tx) => {
    const d = (
      await tx.query<Row & { expert_id: string }>(
        `update settlement_documents d set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
          where d.id = $1 and d.status = 'pending' and d.is_current
          returning ${COLS}, d.expert_id`,
        [id, verify ? 'verified' : 'rejected', verify ? null : (reason ?? null), adminId],
      )
    ).rows[0];
    if (!d) throw new ApiError(409, 'document.not_pending', '확인을 기다리는 서류가 아니에요.');
    await tx.query('insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, $3, $4, $5)', [
      adminId,
      verify ? 'settlement_document.verify' : 'settlement_document.reject',
      'settlement_document',
      id,
      JSON.stringify(reason ? { reason } : {}),
    ]);
    await notify(tx, d.expert_id, {
      kind: 'notice',
      title: verify ? `정산 서류를 확인했어요: ${DOC_LABEL[d.doc_type]}` : `정산 서류를 다시 올려 주세요: ${DOC_LABEL[d.doc_type]}`,
      body: verify ? '' : (reason ?? ''),
      link: '#/pro/settle',
    });
    return toDoc(d);
  });
}
