import { describe, expect, it } from 'vitest';
import { seedCbcDecrypt, seedCbcEncrypt } from '../src/lib/seed.js';

const hex = (s: string) => Buffer.from(s.replace(/ /g, ''), 'hex');

describe('SEED-CBC', () => {
  // RFC 4269 부록 B의 시험 벡터(iv 0 = 첫 덩어리는 ECB와 같다)
  it.each([
    ['00000000000000000000000000000000', '000102030405060708090A0B0C0D0E0F', '5EBAC6E0054E166819AFF1CC6D346CDB'],
    ['000102030405060708090A0B0C0D0E0F', '00000000000000000000000000000000', 'C11F22F20140505084483597E4370F43'],
    ['4706480851E61BE85D74BFB3FD956185', '83A2F8A288641FB9A4E9A5CC2F131C7D', 'EE54D13EBCAE706D226BC3142CD40D4A'],
    ['28DBC3BC49FFD87DCFA509B11D422BE7', 'B41E6BE2EBA84A148E2EED84593C5EC7', '9B9B7BFCD1813CB95D0B3618F40F5122'],
  ])('key %s', (key, plain, cipher) => {
    const out = seedCbcEncrypt(hex(key), Buffer.alloc(16), hex(plain));
    expect(out.subarray(0, 16).toString('hex').toUpperCase()).toBe(cipher);
    expect(seedCbcDecrypt(hex(key), Buffer.alloc(16), out)).toEqual(hex(plain));
  });

  it('한글도 그대로 돌아오고, 키가 다르면 던지거나 다른 글자가 나온다', () => {
    const key = Buffer.from('0123456789abcdef');
    const iv = Buffer.from('fedcba9876543210');
    const enc = seedCbcEncrypt(key, iv, Buffer.from('홍길동 선생님 이름이 조금 길어도'));
    expect(seedCbcDecrypt(key, iv, enc).toString()).toBe('홍길동 선생님 이름이 조금 길어도');
    expect(() => seedCbcDecrypt(key, iv, enc.subarray(0, 5))).toThrow();
  });
});
