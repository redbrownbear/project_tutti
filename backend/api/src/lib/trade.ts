import type { SqlExecutor } from './db/migrate.js';
import { ApiError } from './errors.js';
import { getSetting } from './settings.js';

// 환경에서 거래를 늘 열어 두는 값(Cloud Run TRADE_OPEN=1, 서버가 뜰 때 한 번 정한다). 있으면 정책 trade_open보다 먼저다.
// DEV는 테스트 PG 키로 주문 · 악보 구매 · 결제를 끝까지 해 봐야 해서 켠다. LIVE에는 넣지 않는다(정책으로만 연다)
let forcedOpen = false;
export function setTradeForcedOpen(on: boolean): void {
  forcedOpen = on;
}
export const tradeForcedOpen = (): boolean => forcedOpen;

/** 정책 trade_open: 꺼져 있으면(false) 새 주문 · 악보 구매 · 결제를 받지 않는다. 이미 결제창을 연 건의 승인 · 환불 · 진행 중 주문은 그대로 */
export async function tradeOpen(db: SqlExecutor): Promise<boolean> {
  return forcedOpen || (await getSetting<boolean>(db, 'trade_open')) !== false;
}

export async function assertTradeOpen(db: SqlExecutor): Promise<void> {
  if (!(await tradeOpen(db))) throw new ApiError(503, 'trade.closed', '아직 결제를 열지 않았어요. 곧 만나요!');
}
