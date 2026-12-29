import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { readBody } from '../../lib/http.js';
import { getSettings } from '../../lib/settings.js';
import { isTextEvent, TEXT_EVENTS, variablesOf } from './events.js';

const putBody = z.object({ templateId: z.string().trim().min(1).max(100).nullable(), enabled: z.boolean() }).strict();

/** 관리자 › 알림톡 · 문자: 종류마다 등록할 문구 · 템플릿 id · 켬/끔 · 최근 발송 기록(권한 확인은 /admin/* 미들웨어) */
export function registerAdminTextRoutes(app: App, deps: AppDeps) {
  app.get('/admin/text-alerts', async (c) => {
    const saved = new Map(
      (await deps.db.query<{ event: string; template_id: string | null; enabled: boolean }>('select event, template_id, enabled from text_alert_settings')).rows.map((r) => [r.event, r]),
    );
    const s = await getSettings(deps.db, ['text_alerts_enabled', 'text_test_numbers']);
    const recent = (
      await deps.db.query<{ id: string; event: string; channel: string; provider: string; phone_last4: string | null; state: string; note: string | null; created_at: string; name: string | null }>(
        `select t.id, t.event, t.channel, t.provider, t.phone_last4, t.state, t.note, t.created_at::text, u.display_name as name
           from text_messages t left join users u on u.id = t.user_id order by t.created_at desc, t.id desc limit 50`,
      )
    ).rows;
    return c.json({
      provider: deps.texts?.client.name ?? null,
      alimtalk: deps.texts?.client.alimtalk ?? false,
      testNumbersOnly: !!deps.texts?.testNumbersOnly,
      hasTestNumbers: !!s.text_test_numbers,
      enabled: s.text_alerts_enabled === true,
      events: Object.entries(TEXT_EVENTS).map(([event, d]) => ({
        event,
        to: d.to,
        label: d.label,
        body: d.body,
        variables: variablesOf(d.body),
        templateId: saved.get(event)?.template_id ?? null,
        enabled: saved.get(event)?.enabled ?? true,
      })),
      recent: recent.map((r) => ({
        id: r.id,
        event: r.event,
        label: isTextEvent(r.event) ? TEXT_EVENTS[r.event].label : r.event,
        channel: r.channel,
        provider: r.provider,
        phoneLast4: r.phone_last4,
        state: r.state,
        note: r.note,
        name: r.name,
        createdAt: r.created_at,
      })),
    });
  });

  app.put('/admin/text-alerts/:event', async (c) => {
    const event = c.req.param('event');
    if (!isTextEvent(event)) throw new ApiError(404, 'not_found', '없는 알림 종류예요.');
    const body = await readBody(c, putBody);
    const adminId = c.get('user').id;
    await deps.db.transaction(async (tx) => {
      await tx.query(
        `insert into text_alert_settings (event, template_id, enabled, updated_by) values ($1, $2, $3, $4)
         on conflict (event) do update set template_id = excluded.template_id, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`,
        [event, body.templateId, body.enabled, adminId],
      );
      await tx.query('insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, $3, $4, $5)', [
        adminId,
        'text_alert.update',
        'text_alert',
        event,
        JSON.stringify(body),
      ]);
    });
    return c.json({ ok: true });
  });
}
