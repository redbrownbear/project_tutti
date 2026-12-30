/**
 * 매달 세금 신고 자료 — 한 달 동안 지급을 마친 자체 정산을 선생님별로 모은다.
 *  - 원천세 신고 · 납부(다음 달 10일까지, 홈택스): 소득 구분별 인원 · 지급액 · 소득세 합계
 *  - 지방소득세 신고 · 납부(다음 달 10일까지, 위택스): 지방소득세 합계
 *  - 간이지급명세서(다음 달 말일까지): 소득자별 이름 · 주민등록번호 · 지급액 · 세액 → CSV(엑셀)
 * 머니핀 등 신고 서비스는 공개된 연결 API를 찾지 못해, 파일을 내려받아 홈택스나 신고 서비스 · 세무사에게 넣는 방식이다.
 * 달은 지급을 마친 날(한국 시간) 기준. 지급액은 수수료를 뺀 뒤(차감 반영)의 금액이다 — 세무사 확인 필요.
 */
import { audit } from '../../lib/audit.js';
import type { Db } from '../../lib/db/types.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { csvCell } from '../../lib/csv.js';
import { getSetting } from '../../lib/settings.js';
import { KST } from '../../lib/sql.js';
import { decryptAccount } from '../../lib/crypto.js';
import type { IncomeType, TaxpayerKind } from './tax.js';

export type FilingKind = 'withholding' | 'local' | 'statement';
export const FILING_KINDS = ['withholding', 'local', 'statement'] as const;
export type TaxReportRow = {
  expertId: string;
  expertName: string | null;
  legalName: string | null;
  incomeType: IncomeType;
  taxpayerKind: TaxpayerKind;
  withheld: boolean;
  rrnMasked: string | null;
  bizNumber: string | null;
  payoutCount: number;
  /** 과세 금액(정산 합 + 차감) */
  paidKrw: number;
  incomeRateBp: number | null;
  incomeTaxKrw: number;
  localTaxKrw: number;
  /** 실제 이체한 금액 */
  netKrw: number;
};
export type TaxFiling = { kind: FilingKind; dueDate: string; filedAt: string | null; note: string | null };
export type TaxReport = {
  month: string;
  rows: TaxReportRow[];
  totals: { incomeType: IncomeType; people: number; paidKrw: number; incomeTaxKrw: number; localTaxKrw: number }[];
  /** 신고 대상인데 주민등록번호가 없는 선생님 수 */
  missingRrn: number;
  /** 그 선생님들(등록한 이름, 없으면 회원 이름) */
  missingRrnExperts: { id: string; name: string | null }[];
  businessCode: number | null;
  filings: TaxFiling[];
};

type Row = {
  expert_id: string;
  expert_name: string | null;
  legal_name: string | null;
  income_type: IncomeType;
  taxpayer_kind: TaxpayerKind;
  withheld: boolean;
  rrn_masked: string | null;
  rrn_enc: string | null;
  is_foreigner: boolean | null;
  biz_number: string | null;
  payout_count: string;
  paid: string;
  income_rate_bp: number | null;
  income_tax: string;
  local_tax: string;
  net: string;
};

async function loadRows(db: SqlExecutor, month: string): Promise<Row[]> {
  return (
    await db.query<Row>(
      `select p.expert_id, u.display_name as expert_name, t.legal_name, coalesce(p.income_type, 'business') as income_type,
              coalesce(p.taxpayer_kind, 'individual') as taxpayer_kind, p.withheld, t.rrn_masked, t.rrn_enc, t.is_foreigner, t.biz_number,
              count(*)::text as payout_count, sum(coalesce(p.gross_krw, p.amount_krw) + p.adjustment_krw)::text as paid, r.income_rate_bp,
              sum(p.withholding_income_krw)::text as income_tax, sum(p.withholding_local_krw)::text as local_tax, sum(p.amount_krw)::text as net
         from payouts p
         left join users u on u.id = p.expert_id
         left join expert_tax_profiles t on t.user_id = p.expert_id
         left join tax_rules r on r.id = p.tax_rule_id
        where p.provider = 'bank' and p.status = 'completed'
          and p.completed_at >= ($1 || '-01')::date::timestamp ${KST}
          and p.completed_at < (($1 || '-01')::date + interval '1 month') ${KST}
        group by p.expert_id, u.display_name, t.legal_name, 4, 5, p.withheld, t.rrn_masked, t.rrn_enc, t.is_foreigner, t.biz_number, r.income_rate_bp
        order by t.legal_name nulls last, p.expert_id, r.income_rate_bp`,
      [month],
    )
  ).rows;
}

/** 다음 달 10일 · 다음 달 말일(공휴일이면 다음 평일이지만 여기서는 원래 날짜를 준다) */
export function dueDate(month: string, kind: FilingKind): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(kind === 'statement' ? Date.UTC(y, m + 1, 0) : Date.UTC(y, m, 10)).toISOString().slice(0, 10);
}

export async function getTaxReport(db: SqlExecutor, month: string): Promise<TaxReport> {
  const rows = await loadRows(db, month);
  const filed = (
    await db.query<{ kind: FilingKind; note: string | null; filed_at: string }>(`select kind, note, filed_at::text from tax_filings where month = $1`, [month])
  ).rows;
  const taxed = rows.filter((r) => r.withheld);
  const totals = (['business', 'other'] as const).flatMap((incomeType) => {
    const xs = taxed.filter((r) => r.income_type === incomeType);
    if (!xs.length) return [];
    const sum = (k: 'paid' | 'income_tax' | 'local_tax') => xs.reduce((a, r) => a + Number(r[k]), 0);
    return [{ incomeType, people: new Set(xs.map((r) => r.expert_id)).size, paidKrw: sum('paid'), incomeTaxKrw: sum('income_tax'), localTaxKrw: sum('local_tax') }];
  });
  const missing = new Map(taxed.filter((r) => r.taxpayer_kind === 'individual' && !r.rrn_enc).map((r) => [r.expert_id, r.legal_name ?? r.expert_name]));
  return {
    month,
    rows: rows.map((r) => ({
      expertId: r.expert_id,
      expertName: r.expert_name,
      legalName: r.legal_name,
      incomeType: r.income_type,
      taxpayerKind: r.taxpayer_kind,
      withheld: r.withheld,
      rrnMasked: r.rrn_masked,
      bizNumber: r.biz_number,
      payoutCount: Number(r.payout_count),
      paidKrw: Number(r.paid),
      incomeRateBp: r.income_rate_bp,
      incomeTaxKrw: Number(r.income_tax),
      localTaxKrw: Number(r.local_tax),
      netKrw: Number(r.net),
    })),
    totals,
    missingRrn: missing.size,
    missingRrnExperts: [...missing].map(([id, name]) => ({ id, name })),
    businessCode: await getSetting<number>(db, 'tax_business_code'),
    filings: FILING_KINDS.map((kind) => {
      const f = filed.find((x) => x.kind === kind);
      return { kind, dueDate: dueDate(month, kind), filedAt: f?.filed_at ?? null, note: f?.note ?? null };
    }),
  };
}

const INCOME = { business: '사업소득', other: '기타소득' };

/**
 * 신고용 CSV(엑셀). 주민등록번호 원문이 들어가는 유일한 곳이라 내려받을 때마다 누가 · 왜 받았는지 감사 기록을 남긴다.
 * 원천징수하지 않은 지급(사업자)은 넣지 않는다.
 */
export async function exportTaxReport(
  db: Db,
  accountKey: Buffer,
  adminId: string,
  month: string,
  reason: string,
): Promise<{ csv: string; count: number; missingRrn: number }> {
  return db.transaction(async (tx) => {
    const rows = (await loadRows(tx, month)).filter((r) => r.withheld);
    if (!rows.length) throw new ApiError(404, 'not_found', '이 달에 원천징수한 지급이 없어요.');
    const code = await getSetting<number>(tx, 'tax_business_code');
    const lines = [['번호', '지급연월', '소득구분', '업종코드', '성명', '주민(사업자)등록번호', '내외국인', '지급액', '세율(%)', '소득세', '지방소득세', '실지급액', '확인할 것']];
    let missing = 0;
    rows.forEach((r, i) => {
      const rrn = r.rrn_enc ? decryptAccount(accountKey, r.rrn_enc) : null;
      const biz = r.taxpayer_kind === 'business' ? r.biz_number : null;
      const no = biz ? biz.replace(/(\d{3})(\d{2})(\d{5})/, '$1-$2-$3') : rrn ? `${rrn.slice(0, 6)}-${rrn.slice(6)}` : '';
      if (!no) missing += 1;
      const todo = [no ? '' : '등록번호 없음', r.legal_name ? '' : '실명 없음', code ? '' : '업종코드 없음'].filter(Boolean).join(' · ');
      lines.push([
        String(i + 1),
        month,
        INCOME[r.income_type],
        code ? String(code) : '',
        r.legal_name ?? '',
        no,
        r.is_foreigner === null ? '' : r.is_foreigner ? '외국인' : '내국인',
        r.paid,
        r.income_rate_bp === null ? '' : String(r.income_rate_bp / 100),
        r.income_tax,
        r.local_tax,
        r.net,
        todo,
      ]);
    });
    await audit(tx, { actorId: adminId, action: 'tax_report.export', targetType: 'tax_report', detail: { month, count: rows.length, reason } });
    return { csv: `\uFEFF${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`, count: rows.length, missingRrn: missing };
  });
}

/** 신고를 마쳤다고 표시하거나 되돌린다 */
export async function setTaxFiling(db: Db, adminId: string, month: string, kind: FilingKind, input: { filed: boolean; note?: string | undefined }): Promise<TaxReport> {
  await db.transaction(async (tx) => {
    if (input.filed)
      await tx.query(
        `insert into tax_filings (month, kind, note, filed_by) values ($1, $2, $3, $4)
         on conflict (month, kind) do update set note = excluded.note, filed_by = excluded.filed_by, filed_at = now()`,
        [month, kind, input.note ?? null, adminId],
      );
    else await tx.query(`delete from tax_filings where month = $1 and kind = $2`, [month, kind]);
    await audit(tx, { actorId: adminId, action: input.filed ? 'tax_filing.done' : 'tax_filing.undo', targetType: 'tax_filing', detail: { month, kind, note: input.note ?? null } });
  });
  return getTaxReport(db, month);
}
