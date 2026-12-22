import type { SqlExecutor } from './db/migrate.js';
import { ApiError } from './errors.js';
import { getSetting } from './settings.js';

/** 정책 trade_open: 꺼져 있으면(false) 새 주문 · 악보 구매 · 결제를 받지 않는다. 이미 결제창을 연 건의 승인 · 환불 · 진행 중 주문은 그대로 */
export async function tradeOpen(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'trade_open')) !== false;
}

export async function assertTradeOpen(db: SqlExecutor): Promise<void> {
  if (!(await tradeOpen(db))) throw new ApiError(503, 'trade.closed', '아직 결제를 열지 않았어요. 곧 만나요!');
}
