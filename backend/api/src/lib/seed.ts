// SEED-CBC(PKCS#7) 풀기 — 국내 인증 업체(KG이니시스 통합인증)가 이름 · 생년월일을 이 방식으로 잠가 보낸다.
// Node의 OpenSSL 3에는 SEED가 빠져 있어(legacy provider) RFC 4269대로 직접 푼다. 시험 벡터는 tests/seed.test.ts.
const S0 = Buffer.from(
  'a985d6d3541dac255d43181e51fcca632844209de0e2c817a58f037bbb13d2ee708c3fa832ddf674ec950b575c5bbd01241c739810ccf2d92ce772839bd186c9' +
  '6050a3eb0db69e4fb75ac678a612afd561c3b441527d8d081f9900190453f7e1fd762f27b08b0eaba26e934d697c090abfeff3c58714fe64de2e4b1a06216b66' +
  '02f5928a0cb37ed07a4796e52680addfa13037ae36152238f4a7454c81e9849735cbce3c7111c78975fbdaf8945982c4ff493967c0cfd7b80f8e4223916cdba4' +
  '34f148c26f3d2d40be3ebcc1aaba4e553bdc687f9cd84a5677a0ed46b52b65fae3b9b19f5ef9e6b231ea6d5fe4f0cd88163a58d462290733e81b0579906a2a9a',
  'hex',
);
const S1 = Buffer.from(
  '38e82da6cfdeb3b8af6055c7446f6b5bc36233b529a0e2a7d39111061cbc364bef886ca817c416f4c245e1d63f3d8e98284ef63ea5f90ddfd82b667a272ff172' +
  '42d441c07367ac8bf7ad801fca2caa34d20beee95d9418f857ae08c513cd86b9ff7dc131f58a6ab1d120d7022204687107db9d9961bee659dd5190dc9aa3abd0' +
  '810f471ae3ec8dbf967b5ca2a163234dc89e9c3a0c2eba6e9f5af292f34978cc15fb70757f351003646dc674d5b4ea097619fe4012e0bd05fa01f02a5ea95643' +
  '8514899bb0e5487997fc1e82218c1b5f7754b21d254f0046ed5852eb7edac9fd3095653cb6e4bb7c0e5039263284699337e724a4cb530a87d94c838fce3b4ab7',
  'hex',
);

const g = (x: number): number => {
  const y0 = S0[x & 255]!;
  const y1 = S1[(x >>> 8) & 255]!;
  const y2 = S0[(x >>> 16) & 255]!;
  const y3 = S1[x >>> 24]!;
  return (
    (((y0 & 0xfc) ^ (y1 & 0xf3) ^ (y2 & 0xcf) ^ (y3 & 0x3f)) |
      (((y0 & 0xf3) ^ (y1 & 0xcf) ^ (y2 & 0x3f) ^ (y3 & 0xfc)) << 8) |
      (((y0 & 0xcf) ^ (y1 & 0x3f) ^ (y2 & 0xfc) ^ (y3 & 0xf3)) << 16) |
      (((y0 & 0x3f) ^ (y1 & 0xfc) ^ (y2 & 0xf3) ^ (y3 & 0xcf)) << 24)) >>>
    0
  );
};
const add = (a: number, b: number) => (a + b) >>> 0;
const sub = (a: number, b: number) => (a - b) >>> 0;

function roundKeys(key: Buffer): [number, number][] {
  let [a, b, c, d] = [0, 4, 8, 12].map((i) => key.readUInt32BE(i)) as [number, number, number, number];
  const out: [number, number][] = [];
  for (let i = 0; i < 16; i += 1) {
    const kc = ((0x9e3779b9 << i) | (i ? 0x9e3779b9 >>> (32 - i) : 0)) >>> 0;
    out.push([g(sub(add(a, c), kc)), g(add(sub(b, d), kc))]);
    if (i % 2 === 0) [a, b] = [((a >>> 8) | (b << 24)) >>> 0, ((b >>> 8) | (a << 24)) >>> 0];
    else [c, d] = [((c << 8) | (d >>> 24)) >>> 0, ((d << 8) | (c >>> 24)) >>> 0];
  }
  return out;
}

/** 16바이트 한 덩어리. 풀 때는 라운드 키를 거꾸로 준다 */
function block(keys: [number, number][], input: Buffer): Buffer {
  let [l0, l1, r0, r1] = [0, 4, 8, 12].map((i) => input.readUInt32BE(i)) as [number, number, number, number];
  for (const [k0, k1] of keys) {
    let t0 = (r0 ^ k0) >>> 0;
    let t1 = g((r1 ^ k1 ^ t0) >>> 0);
    t0 = g(add(t0, t1));
    t1 = g(add(t1, t0));
    t0 = add(t0, t1);
    [l0, l1, r0, r1] = [r0, r1, (l0 ^ t0) >>> 0, (l1 ^ t1) >>> 0];
  }
  const out = Buffer.alloc(16);
  for (const [i, v] of [r0, r1, l0, l1].entries()) out.writeUInt32BE(v, i * 4);
  return out;
}

const xor = (a: Buffer, b: Buffer) => Buffer.from(a.map((v, i) => v ^ b[i]!));
function check(key: Buffer, iv: Buffer) {
  if (key.length !== 16 || iv.length !== 16) throw new Error('SEED key · iv must be 16 bytes');
}

export function seedCbcEncrypt(key: Buffer, iv: Buffer, plain: Buffer): Buffer {
  check(key, iv);
  const keys = roundKeys(key);
  const pad = 16 - (plain.length % 16);
  const data = Buffer.concat([plain, Buffer.alloc(pad, pad)]);
  const out: Buffer[] = [];
  let prev = iv;
  for (let i = 0; i < data.length; i += 16) out.push((prev = block(keys, xor(data.subarray(i, i + 16), prev))));
  return Buffer.concat(out);
}

/** 키 · iv가 틀리면(패딩이 맞지 않으면) 던진다 */
export function seedCbcDecrypt(key: Buffer, iv: Buffer, data: Buffer): Buffer {
  check(key, iv);
  if (!data.length || data.length % 16) throw new Error('SEED data length');
  const keys = roundKeys(key).reverse();
  const out: Buffer[] = [];
  let prev = iv;
  for (let i = 0; i < data.length; i += 16) {
    const c = data.subarray(i, i + 16);
    out.push(xor(block(keys, c), prev));
    prev = c;
  }
  const all = Buffer.concat(out);
  const pad = all.at(-1)!;
  if (pad < 1 || pad > 16 || !all.subarray(-pad).every((v) => v === pad)) throw new Error('SEED padding');
  return all.subarray(0, -pad);
}
