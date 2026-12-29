import { defineConfig } from 'vitest/config';

// 테스트마다 PGlite에 마이그레이션을 모두 돌려서, 느린 CI에서는 기본 5초를 넘기는 테스트가 생긴다
export default defineConfig({
  test: { testTimeout: 20_000, setupFiles: ['./tests/setup.ts'] },
});
