/**
 * 연습용 송금(돈이 나가지 않는다). 송금 업체 계약 전에 DEV에서 승인 → 송금 중 → 완료 흐름을 눌러 보는 용도.
 * 실제로 보내지 않고 '완료'가 되므로 LIVE에서는 쓰면 안 된다 — index.ts가 DEV 접속 제한(DEV_ACCESS=1)이 켜진 환경에서만 만든다.
 */
import type { BankTransferClient } from './bankTransfer.js';

export function createTestTransferClient(): BankTransferClient {
  return {
    name: 'test',
    send: async () => ({ state: 'pending', note: '연습용 송금' }),
    lookup: async (id) => ({ state: 'success', bankRef: `TEST-${id.slice(0, 8)}` }),
  };
}
