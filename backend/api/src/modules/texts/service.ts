// 알림톡 · 문자 발송. 알림함에 쌓인 알림 중 event가 있는 것을 예약 작업(/jobs/push)이 1분마다 보낸다.
// 알림은 상태 변경과 같은 트랜잭션에서 남으므로 되돌려진 변경의 문자는 나가지 않는다.
import type { Db } from '../../lib/db/types.js';
import { getSettings } from '../../lib/settings.js';
import { isNightKst } from '../push/service.js';
import { isTextEvent, render, TEXT_EVENTS, variablesOf } from './events.js';
import type { TextClient, TextResult } from './solapi.js';

export type TextDeps = {
  client: TextClient;
  /** 링크 앞부분(예: https://lesson-link.co) */
  webBaseUrl: string;
  /** 개발 환경: 정책 text_test_numbers에 적은 번호로만 실제로 보낸다(테스트 계정에 적힌 번호가 남의 번호일 수 있다) */
  testNumbersOnly?: boolean | undefined;
};

const BATCH = 50;
/** 이보다 오래된 알림은 보내지 않는다 */
const STALE_HOURS = 24;
const MOBILE = /^01[0-9]{8,9}$/;

export type TextJobResult = { sent: number; skipped: number; failed: number };

const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');
export const parseNumbers = (v: unknown): string[] => (typeof v === 'string' ? v.split(/[,\s]+/).map(digits).filter((n) => MOBILE.test(n)) : []);

type Claimed = { id: string; user_id: string; event: string; link: string | null; body: string | null };

/** 아직 문자로 보내지 않은 알림을 보낸다. 먼저 표시하고 보내므로 여러 번 · 동시에 불려도 두 번 가지 않는다 */
export async function dispatchTexts(db: Db, deps: TextDeps | undefined, now = new Date()): Promise<TextJobResult> {
  const result: TextJobResult = { sent: 0, skipped: 0, failed: 0 };
  const s = await getSettings(db, ['text_alerts_enabled', 'text_test_numbers']);
  const on = !!deps && s.text_alerts_enabled === true;
  // 꺼져 있는 동안 쌓인 알림은 건너뛴 것으로 표시한다 — 나중에 켰을 때 지난 알림이 한꺼번에 나가지 않게
  const skipped = await db.query(
    `update notifications n set text_state = 'skipped', text_at = now()
      where n.event is not null and n.text_state is null
        and (not $1::boolean
             or n.created_at < now() - make_interval(hours => $2)
             or exists (select 1 from notification_settings s where s.user_id = n.user_id and not s.alimtalk)
             or exists (select 1 from text_alert_settings t where t.event = n.event and not t.enabled)
             or exists (select 1 from users u where u.id = n.user_id and u.status = 'deleted'))
      returning n.id`,
    [on, STALE_HOURS],
  );
  result.skipped = skipped.rows.length;
  if (!deps || !on) return result;

  // 한국 밤(21~8시)에는 야간 알림에 동의한 사람에게만, 나머지는 아침에
  const rows = (
    await db.query<Claimed>(
      `with cand as (
         select n.id from notifications n
          where n.event is not null and n.text_state is null
            and (not $1::boolean or exists (select 1 from notification_settings s where s.user_id = n.user_id and s.night))
          order by n.created_at limit ${BATCH} for update skip locked)
       update notifications n set text_state = 'sent', text_at = now()
         from cand where n.id = cand.id
       returning n.id, n.user_id, n.event, n.link, n.body`,
      [isNightKst(now)],
    )
  ).rows;
  if (!rows.length) return result;

  const templates = new Map(
    (await db.query<{ event: string; template_id: string | null }>('select event, template_id from text_alert_settings')).rows.map((r) => [r.event, r.template_id]),
  );
  const allowed = new Set(parseNumbers(s.text_test_numbers));
  for (const n of rows) {
    const r = await sendOne(db, deps, n, templates.get(n.event) ?? null, allowed);
    if (r === 'sent') result.sent++;
    else {
      result[r === 'skipped' ? 'skipped' : 'failed']++;
      await db.query('update notifications set text_state = $2 where id = $1', [n.id, r === 'skipped' ? 'skipped' : 'failed']);
    }
  }
  return result;
}

async function sendOne(db: Db, deps: TextDeps, n: Claimed, templateId: string | null, allowed: Set<string>): Promise<TextResult['state'] | 'skipped'> {
  const { client } = deps;
  let phone = '';
  const channel = templateId && client.alimtalk ? 'alimtalk' : 'sms';
  const log = (state: TextResult['state'] | 'skipped', ref: string | null, note: string | null) =>
    db.query(
      `insert into text_messages (notification_id, user_id, event, channel, provider, phone_last4, state, provider_ref, note) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [n.id, n.user_id, n.event, channel, client.name, phone.slice(-4) || null, state, ref, note],
    );
  if (!isTextEvent(n.event)) return 'skipped';
  const def = TEXT_EVENTS[n.event];
  const who = (
    await db.query<{ phone: string | null; contact_phone: string | null }>(
      'select u.phone, p.contact_phone from users u left join expert_profiles p on p.user_id = u.id where u.id = $1',
      [n.user_id],
    )
  ).rows[0];
  phone = digits(def.to === 'expert' ? (who?.contact_phone ?? who?.phone) : who?.phone);
  // 해외 번호(+...)는 숫자만 남아도 아래 모양이 아니라 걸러진다
  if (!MOBILE.test(phone)) {
    await log('skipped', null, '받을 휴대폰 번호가 없음');
    return 'skipped';
  }
  if (deps.testNumbersOnly && client.name !== 'test' && !allowed.has(phone)) {
    await log('skipped', null, '개발 환경 — 시험용 번호가 아님');
    return 'skipped';
  }
  const vars = await variables(db, deps.webBaseUrl, n);
  const used = Object.fromEntries(variablesOf(def.body).map((k) => [k, vars[k] ?? '-']));
  let r: TextResult;
  try {
    r = await client.send({ to: phone, text: render(def.body, used), template: channel === 'alimtalk' ? { id: templateId!, variables: used } : undefined });
  } catch (err) {
    r = { state: 'unknown', note: (err instanceof Error ? err.message : String(err)).slice(0, 200) };
  }
  if (r.state !== 'sent') console.error('text send', client.name, n.event, r.state, r.note);
  await log(r.state, r.ref ?? null, r.note ?? null);
  return r.state;
}

const KST_WHEN = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function variables(db: Db, webBaseUrl: string, n: Claimed): Promise<Record<string, string>> {
  const orderId = /^#\/orders\/([0-9a-f-]{36})$/.exec(n.link ?? '')?.[1];
  const o = orderId
    ? (await db.query<{ title: string | null; due_at: Date | string | null }>(`select service_snapshot->>'title' as title, due_at from orders where id = $1`, [orderId])).rows[0]
    : undefined;
  return {
    상품명: (o?.title ?? n.body ?? '').slice(0, 60) || '-',
    기한: o?.due_at ? KST_WHEN.format(new Date(o.due_at)) : '주문 화면에서 확인',
    주소: `${webBaseUrl.replace(/\/$/, '')}/${n.link ?? ''}`,
  };
}
