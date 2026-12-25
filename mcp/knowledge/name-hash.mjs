// The 64-bit hash the game gives names of models, interiors and parts of the map: the first half of MurmurHash3 x64 128,
// seed 0, over the name as text. Natives such as REQUEST_IPL_HASH take it whole; for an interior the game hands back its
// low 32 bits (GET_INTERIOR_LOCATION_AND_NAMEHASH), which is not the joaat of the name.
const M = (1n << 64n) - 1n, C1 = 0x87c37b91114253d5n, C2 = 0x4cf5ad432745937fn;
const rot = (x, r) => ((x << r) | (x >> (64n - r))) & M;
const mix = k => { k ^= k >> 33n; k = (k * 0xff51afd7ed558ccdn) & M; k ^= k >> 33n; k = (k * 0xc4ceb9fe1a85ec53n) & M; return k ^ (k >> 33n); };

export function name64(name) {
  const b = Buffer.from(String(name)), n = b.length; let h1 = 0n, h2 = 0n, i = 0;
  const word = o => { let v = 0n; for (let k = 7; k >= 0; k--) v = (v << 8n) | BigInt(b[o + k] ?? 0); return v; };
  const one = k => (rot((k * C1) & M, 31n) * C2) & M, two = k => (rot((k * C2) & M, 33n) * C1) & M;
  for (; i + 16 <= n; i += 16) {
    h1 = (((rot(h1 ^ one(word(i)), 27n) + h2) & M) * 5n + 0x52dce729n) & M;
    h2 = (((rot(h2 ^ two(word(i + 8)), 31n) + h1) & M) * 5n + 0x38495ab5n) & M;
  }
  if (n - i > 8) h2 ^= two(word(i + 8));
  if (n - i > 0) h1 ^= one(word(i));
  h1 ^= BigInt(n); h2 ^= BigInt(n); h1 = (h1 + h2) & M; h2 = (h2 + h1) & M; h1 = mix(h1); h2 = mix(h2);
  return (h1 + h2) & M;
}
export const interiorHash = name => Number(name64(name) & 0xffffffffn);
