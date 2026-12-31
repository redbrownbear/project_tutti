// LIVE 배포 전 DB 확인(읽기만). deploy-live.yml의 preflight가 Cloud Run 작업으로 돌린다. 문제가 있으면 1로 끝나 배포가 멈춘다.
//  - devices: 0108이 지우는 표. 줄이 있으면 0108이 멈추므로 미리 본다
//  - old_disputes: 새 서버의 첫 자동 확정 때 한꺼번에 확정될, 신고 처리가 끝난 옛 주문
const { Client } = require("pg");
(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 20000, options: "-c default_transaction_read_only=on" });
  await db.connect();
  if (!(await db.query("select to_regclass('devices') as t")).rows[0].t) {
    console.log("preflight: 이미 0108이 적용된 DB라 확인하지 않음");
    return db.end();
  }
  const r = (
    await db.query(`select (select count(*) from devices)::int as devices,
      (select count(*) from (
        select o.id from orders o join reports r on r.target_type = 'order' and r.target_id = o.id and r.reporter_id = o.buyer_id
         where o.status = 'feedback_completed' and o.issue_reported_at is not null
         group by o.id
        having bool_and(r.status in ('resolved', 'dismissed')) and greatest(o.delivered_at, max(r.resolved_at)) <= now() - interval '7 days') t)::int as old_disputes`)
  ).rows[0];
  console.log(`preflight: devices ${r.devices} · old_disputes ${r.old_disputes}`);
  await db.end();
  if (r.devices || r.old_disputes) process.exit(1);
})().catch((e) => {
  console.error("preflight: 실패", e.message);
  process.exit(1);
});
