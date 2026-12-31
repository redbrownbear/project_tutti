/**
 * 운영 공용 데이터 옮기기(DEV → LIVE). 관리자가 DEV에 넣은 값 중 사용자와 상관없는 것만:
 * 분야 · FAQ · 정책값(app_settings) · 수수료 정책 · 학교 · 일정 · 콩쿠르 출처.
 * 사용자 · 주문 · 결제 같은 데이터는 옮기지 않는다(2026-12-14 사용자: LIVE는 빈 DB로 시작, 공용 값만 이전).
 *
 * 내보내기는 행을 JSON으로 그대로 준다. 가져오기는 한 트랜잭션에서 덮어쓴다(upsert, 지우지 않음):
 *  - 마이그레이션이 이미 넣은 분야 · 학교 · 콩쿠르 출처는 id가 환경마다 달라서 slug · name · url로 맞춘다.
 *    분야 id가 바뀌면 상위 분야 · 일정 · 콩쿠르 출처의 category_id도 LIVE id로 바꿔 넣는다.
 *  - 만든 사람(created_by · updated_by)은 환경마다 사용자가 달라서 비운다.
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';

type Row = Record<string, unknown>;

/** 옮기는 순서(참조하는 쪽이 뒤). key = 같은 행을 찾는 열 */
const TABLES = [
  { table: 'categories', key: 'slug' },
  { table: 'schools', key: 'name' },
  { table: 'faqs', key: 'id' },
  { table: 'app_settings', key: 'key' },
  { table: 'fee_policies', key: 'id' },
  // 일정이 콩쿠르 출처(source_id)를 가리키므로 출처가 먼저
  { table: 'competition_sources', key: 'url' },
  { table: 'schedules', key: 'id' },
] as const;

/**
 * 옮기지 않는 정책값: 환경마다 따로 켜고 끄는 스위치. DEV에서 시험하려고 켠 값이 LIVE로 넘어가 거래 · 송금 · 개인정보 수집이 열리면 안 된다
 */
export const ENV_SWITCHES = new Set([
  'trade_open',
  'payment_test_mode',
  'lesson_room_test_mode',
  'payout_account_open',
  'self_settlement_enabled',
  'bank_auto_transfer_enabled',
  'tax_rrn_open',
  // 2026-12-27: DEV에서만 시안대로 먼저 써 보는 돈 규칙(주 1회 정산 · 사업자 선생님 원천징수). LIVE는 세무사 답 · 회의 결정 뒤 관리자 웹에서 정한다
  'settlement_weekly',
  'settlement_week_start',
  'settlement_week_payday',
  'business_teacher_withholding',
  // 알림톡 · 문자 스위치와 개발용 시험 번호(개인 번호라 옮기지 않는다)
  'text_alerts_enabled',
  'text_test_numbers',
  // 고객정보를 받기 시작하는 때(LIVE는 처리방침 시행일)
  'customer_info_from',
  // 환경 초기값을 넣었다는 표시(환경마다 따로)
  'policy_preset_applied',
]);

export type SharedTable = (typeof TABLES)[number]['table'];
export type SharedData = { version: 1; exportedAt: string; tables: Partial<Record<SharedTable, Row[]>> };

/** 사용자를 가리키는 열은 비운다 */
const USER_COLS = new Set(['created_by', 'updated_by']);

export async function exportSharedData(db: SqlExecutor): Promise<SharedData> {
  const tables: SharedData['tables'] = {};
  for (const { table } of TABLES) {
    tables[table] = (await db.query<{ r: Row }>(`select to_jsonb(t) as r from ${table} t`)).rows.map((x) => x.r);
  }
  tables.app_settings = (tables.app_settings ?? []).filter((r) => !ENV_SWITCHES.has(String(r.key)));
  return { version: 1, exportedAt: new Date().toISOString(), tables };
}

async function columnsOf(tx: SqlExecutor, table: string): Promise<string[]> {
  const r = await tx.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = current_schema() and table_name = $1 order by ordinal_position`,
    [table],
  );
  return r.rows.map((x) => x.column_name);
}

/** 상위 분야가 먼저 오게(몇 단계든) */
function parentsFirst(rows: Row[]): Row[] {
  const ids = new Set(rows.map((r) => r.id));
  const done = new Set<unknown>();
  const out: Row[] = [];
  let left = rows;
  while (left.length) {
    const ready = left.filter((r) => !r.parent_id || !ids.has(r.parent_id) || done.has(r.parent_id));
    if (!ready.length) throw new ApiError(400, 'validation', '분야의 상위 관계가 순환해요.');
    for (const r of ready) {
      out.push(r);
      done.add(r.id);
    }
    left = left.filter((r) => !done.has(r.id));
  }
  return out;
}

export type ImportResult = Record<string, { inserted: number; updated: number }>;

export async function importSharedData(db: Db, data: SharedData): Promise<ImportResult> {
  if (data?.version !== 1 || typeof data.tables !== 'object' || data.tables === null) {
    throw new ApiError(400, 'validation', '공용 데이터 형식이 아니에요.');
  }
  return db.transaction(async (tx) => {
    const result: ImportResult = {};
    /** DEV 분야 id → LIVE 분야 id */
    const catId = new Map<string, string>();
    const mapCat = (v: unknown) => (typeof v === 'string' ? (catId.get(v) ?? null) : null);
    /** DEV 콩쿠르 출처 id → LIVE 출처 id(url로 맞춤) */
    const sourceId = new Map<string, string>();
    for (const { table, key } of TABLES) {
      const given = data.tables[table];
      if (!given) continue;
      const rows =
        table === 'categories' ? parentsFirst(given) : table === 'app_settings' ? given.filter((r) => !ENV_SWITCHES.has(String(r.key))) : given;
      const cols = await columnsOf(tx, table);
      if (!cols.includes(key)) throw new Error(`${table}.${key} 열이 없어요.`);
      const counts = { inserted: 0, updated: 0 };
      for (const src of rows) {
        const row: Row = { ...src };
        for (const c of USER_COLS) if (c in row) row[c] = null;
        if (table === 'categories' && row.parent_id) row.parent_id = mapCat(row.parent_id);
        if ((table === 'schedules' || table === 'competition_sources') && row.category_id) row.category_id = mapCat(row.category_id);
        if (table === 'schedules' && row.source_id) row.source_id = typeof row.source_id === 'string' ? (sourceId.get(row.source_id) ?? null) : null;
        // 받은 행에 있고 LIVE 표에도 있는 열만
        const use = cols.filter((c) => c in row);
        const existing = (
          await tx.query<{ id?: string }>(`select ${cols.includes('id') ? 'id' : `${key} as id`} from ${table} where ${key} = $1`, [row[key]])
        ).rows[0];
        // 자연 키로 맞춘 행은 LIVE id를 그대로 둔다
        const set = use.filter((c) => c !== key && !(c === 'id' && key !== 'id'));
        const cast = (c: string, i: number) => `(jsonb_populate_record(null::${table}, jsonb_build_object('${c}', $${i + 1}::jsonb))).${c}`;
        const json = (cs: string[]) => cs.map((c) => JSON.stringify(row[c] ?? null));
        if (existing) {
          if (set.length) {
            const assigns = set.map((c, i) => `${c} = ${cast(c, i)}`).join(', ');
            await tx.query(`update ${table} set ${assigns} where ${key} = ${cast(key, set.length)}`, json([...set, key]));
          }
          counts.updated++;
        } else {
          const ins = use.map((c, i) => cast(c, i)).join(', ');
          await tx.query(`insert into ${table} (${use.join(', ')}) values (${ins})`, json(use));
          counts.inserted++;
        }
        if (table === 'categories' && typeof src.id === 'string') {
          const live = (await tx.query<{ id: string }>('select id from categories where slug = $1', [row.slug])).rows[0]!;
          catId.set(src.id, live.id);
        }
        if (table === 'competition_sources' && typeof src.id === 'string') {
          const live = (await tx.query<{ id: string }>('select id from competition_sources where url = $1', [row.url])).rows[0]!;
          sourceId.set(src.id, live.id);
        }
      }
      result[table] = counts;
    }
    return result;
  });
}
