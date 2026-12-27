// 환경 초기값(DEV 전용): Cloud Run 환경 값 POLICY_PRESET(JSON)에 적힌 정책값 · 수수료를 이 환경의 DB에 '한 번' 넣는다.
//  - LIVE에는 이 환경 값을 두지 않는다. LIVE의 정책 · 수수료는 관리자 웹에서만 바꾼다.
//  - 같은 내용은 다시 넣지 않는다(넣은 내용의 지문을 app_settings.policy_preset_applied에 적어 둔다).
//    그래서 넣은 뒤 관리자 웹에서 바꾼 값은 서버가 다시 떠도 그대로이고, 배포 설정의 내용을 바꾸면 그때 한 번 더 넣는다.
//  - 모양: { "settings": { "<정책 키>": 값 }, "fees": { "crit" | "lesson" | "note": { "rateBp": 1500, "fixedKrw": 0 } } }
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../../lib/db/types.js';
import { POLICY_KEYS } from './admin.js';

const MARK = 'policy_preset_applied';
const feeSchema = z.object({ rateBp: z.number().int().min(0).max(10000), fixedKrw: z.number().int().min(0) }).strict();
const presetSchema = z
  .object({
    settings: z.record(z.string(), z.unknown()).default({}),
    fees: z.object({ crit: feeSchema.optional(), lesson: feeSchema.optional(), note: feeSchema.optional() }).strict().default({}),
  })
  .strict();

export type PresetResult = { applied: boolean; settings: string[]; fees: string[] };

/** raw가 비어 있으면 아무것도 하지 않는다. 모양이 틀리면 던진다(잘못된 값으로 서버를 띄우지 않는다) */
export async function applyPolicyPreset(db: Db, raw: string | undefined): Promise<PresetResult> {
  const none: PresetResult = { applied: false, settings: [], fees: [] };
  if (!raw?.trim()) return none;
  const preset = presetSchema.parse(JSON.parse(raw));
  const settings = Object.entries(preset.settings).map(([key, value]) => {
    const def = (POLICY_KEYS as Record<string, { schema: z.ZodTypeAny } | undefined>)[key];
    if (!def) throw new Error(`POLICY_PRESET: 모르는 정책 키 ${key}`);
    return [key, def.schema.parse(value)] as const;
  });
  const mark = createHash('sha256').update(raw.trim()).digest('hex');
  return db.transaction(async (tx) => {
    // 여러 인스턴스가 함께 떠도 지문을 먼저 바꾼 하나만 넣는다
    const first = await tx.query(
      `insert into app_settings (key, value) values ($1, $2)
       on conflict (key) do update set value = excluded.value, updated_at = now() where app_settings.value is distinct from excluded.value returning key`,
      [MARK, JSON.stringify(mark)],
    );
    if (!first.rows.length) return none;
    const changed: PresetResult = { applied: true, settings: [], fees: [] };
    for (const [key, value] of settings) {
      const before = (await tx.query<{ value: unknown }>('select value from app_settings where key = $1', [key])).rows[0];
      if (JSON.stringify(before?.value ?? null) === JSON.stringify(value)) continue;
      await tx.query(
        `insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_by = null, updated_at = now()`,
        [key, JSON.stringify(value)],
      );
      await tx.query(`insert into audit_logs (actor_id, action, target_type, target_id, detail) values (null, 'setting.update', 'app_setting', $1, $2)`, [
        key,
        JSON.stringify({ before: before?.value ?? null, after: value, by: 'POLICY_PRESET' }),
      ]);
      changed.settings.push(key);
    }
    for (const [productType, fee] of Object.entries(preset.fees)) {
      if (!fee) continue;
      const now = (
        await tx.query<{ rate_bp: number; fixed_krw: string | number }>(
          `select rate_bp, fixed_krw from fee_policies where product_type = $1 and effective_from <= now() and (effective_to is null or effective_to > now())
            order by effective_from desc limit 1`,
          [productType],
        )
      ).rows[0];
      if (now && now.rate_bp === fee.rateBp && Number(now.fixed_krw) === fee.fixedKrw) continue;
      // 관리자 웹에서 수수료를 바꿀 때와 같다: 이전 정책은 지금 끝내고 새 정책을 지금부터. 이미 만든 정산은 그대로
      await tx.query(`update fee_policies set effective_to = now() where product_type = $1 and (effective_to is null or effective_to > now())`, [productType]);
      const row = (
        await tx.query<{ id: string }>(
          `insert into fee_policies (product_type, rate_bp, fixed_krw, effective_from, note) values ($1, $2, $3, now(), $4) returning id`,
          [productType, fee.rateBp, fee.fixedKrw, '환경 초기값(POLICY_PRESET)'],
        )
      ).rows[0]!;
      await tx.query(`insert into audit_logs (actor_id, action, target_type, target_id, detail) values (null, 'fee_policy.create', 'fee_policy', $1, $2)`, [
        row.id,
        JSON.stringify({ productType, ...fee, by: 'POLICY_PRESET' }),
      ]);
      changed.fees.push(productType);
    }
    return changed;
  });
}
