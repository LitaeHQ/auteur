// Readers for the files that say what a ped's clothes look like: kits (.zkit and character_kits_streamed.zmt), the
// style presets (pedgarmentpresets_v2.zmt), the palettes (settings.zmt) and the meshes (.zdd). Each takes the decoded
// bytes as `vicerpf cat` or `extract` gives them. vicerpf can write all of these as XML or glTF too, but the presets
// alone are 249 MB of XML and a mesh takes it a quarter of a second; read here, everything takes some seconds.

const ITEM = 0xF795E8BA, ITEM_SIZE = 88, VARIANT_SIZE = 184, OUTFIT = 0xA9D57751, OUTFIT_SIZE = 80;

// The two containers. A reference is a u64: the block's number (from 1) in the low 20 bits, the place in it above.
// PSO ("0DRP"): the table of blocks says where each stands. PSIN: the blocks follow the table, each padded to 16 bytes.
function container(b) {
  const U = o => b.readUInt32LE(o), blocks = [];
  if (b.toString('latin1', 0, 4) === 'PSIN') {
    let n = 0;
    while (U(16 + 16 * n) === 0xaaaaaaaa) n++;
    for (let i = 0, at = 16 * (n + 1); i < n; i++) { const size = U(12 + 16 * i); blocks.push({ type: U(8 + 16 * i), size, at }); at += (size + 15) & ~15; }
  } else {
    const at = o => Number(b.readBigUInt64LE(o) & 0xfffffffn), table = at(0x38);
    for (let i = 0, n = b.readUInt16LE(0x48); i < n; i++) blocks.push({ type: U(table + 16 * i), size: U(table + 16 * i + 4), at: at(table + 16 * i + 8) });
  }
  const ref = o => { const v = b.readBigUInt64LE(o), i = Number(v & 0xfffffn); return i ? blocks[i - 1].at + Number(v >> 20n) : -1; };
  return { blocks, ref, U };
}

const key = (b, o) => { const v = b.readBigUInt64LE(o); return v ? v.toString(16).padStart(16, '0') : null; };
// The pieces in a kit file: [{ id, parent, slot, palette, tint, preset, variants: [{ name, colour, drawable, picture }], tags }].
// A value of 0 is not set: the piece it is made from (parent) has it. known(id): the same piece stands in many kits; one
// that was read before is passed over.
export function kitItems(b, known = () => false) {
  const { blocks, ref, U } = container(b), out = [];
  const tagsOf = o => { const m = new Map(), at = ref(o + 8); for (let i = 0, n = b.readUInt16LE(o + 16); i < n; i++) { const e = at + 24 * i, vals = ref(e + 16); m.set(U(e), Array.from({ length: U(e + 8) }, (_, j) => U(vals + 4 * j))); } return m; };
  for (const { type, at, size } of blocks) if (type === ITEM) for (let o = at; o + ITEM_SIZE <= at + size; o += ITEM_SIZE) {
    if (known(U(o))) continue;
    const first = ref(o + 16);
    out.push({ id: U(o), parent: U(o + 4), slot: U(o + 0x18), palette: U(o + 0x1c), tint: [b[o + 0x20], b[o + 0x21], b[o + 0x22]], preset: U(o + 0x24), tags: tagsOf(o + 0x28),
      variants: Array.from({ length: U(o + 8) }, (_, i) => { const v = first + i * VARIANT_SIZE; return { name: U(v), colour: U(v + 4), drawable: key(b, v + 8), picture: key(b, v + 16) }; }) });
  }
  return out;
}

// The styles: { presets, materials }, id -> parameters as [name, index, area, value]. A garment has up to 8 areas, each with
// its material; index 255 and area 255 mean "any". c: colours (0xAABBGGRR), t: pictures (a key), f: numbers.
// How faded the clothes of each outfit in a kit file are: outfit -> Map slot -> 0 to 1; what is not faded is left out. An
// outfit names some of its slots, and beside them stand two lists with an amount of 0 to 255 for each. What the two are
// called is not known; the one seen alone and the other seen alone both wash the cloth out.
const SLOTS = 0x33045A8D, FADES = [0xFC1147BD, 0xD0CB1E53];
export function kitFades(b, into = new Map()) {
  const { blocks, ref, U } = container(b);
  for (const { type, at, size } of blocks) if (type === OUTFIT) for (let o = at; o + OUTFIT_SIZE <= at + size; o += OUTFIT_SIZE) {
    const find = (list, n, name) => { for (let i = 0; i < n; i++) if (U(list + 24 * i) === name) return { n: U(list + 24 * i + 8), at: ref(list + 24 * i + 16) }; };
    const slots = find(ref(o + 16), b.readUInt16LE(o + 24), SLOTS), m = new Map();
    if (!slots) continue;
    for (const name of FADES) { const f = find(ref(o + 40), b.readUInt16LE(o + 48), name); for (let i = 0; f && i < Math.min(f.n, slots.n); i++) { const v = b[f.at + i] / 255, s = U(slots.at + 4 * i); if (v > (m.get(s) ?? 0)) m.set(s, v); } }
    if (m.size) into.set(U(o), m);
  }
  return into;
}
export function stylesOf(b) {
  const { blocks, ref, U } = container(b), root = blocks[0].at;
  const list = (o, size, value) => { const at = U(o) ? ref(o + 8) : 0; return Array.from({ length: U(o) }, (_, i) => { const e = at + i * size, w = e + (size === 24 ? 16 : 8); return [U(e), b[w], b[w + 1], value(e)]; }); };
  const params = o => ({ f: list(o, 12, e => b.readFloatLE(e + 4)), c: list(o + 16, 12, e => U(e + 4)), t: list(o + 48, 24, e => key(b, e + 8)) });
  // A hash table: groups of 16 places, each group behind 16 bytes of which one below 0x80 says its place is taken.
  const map = (o, size, read) => {
    const m = new Map(), at = ref(o + 8);
    for (let g = 0; g < U(o); g++) { const p = at + g * 16 * (size + 1); for (let i = 0; i < 16; i++) if (b[p + i] < 0x80) { const e = p + 16 + i * size; m.set(U(e), read(e)); } }
    if (m.size !== U(o + 4)) throw Error(`the presets' table has ${m.size} entries where it says ${U(o + 4)}: its layout is not the one this was written for`);
    return m;
  };
  return { materials: map(root + 16, 88, e => params(e + 16)), presets: map(root + 48, 176, e => ({ materials: Array.from({ length: 8 }, (_, i) => U(e + 16 + 4 * i)), ...params(e + 112) })) };
}

// The points of a mesh, one Float32Array (x, y, z; z up, about the middle of the pelvis) per piece of it. A position is 64 bits: two
// coordinates of 24 bits and the shortest one of 16, with where they begin and their step beside the table of streams.
const AXES = [[2, 1, 0], [2, 0, 1], [0, 1, 2]];  // by which axis has the 16 bits
export function meshPoints(b) {
  const out = [], U = o => b.readUInt32LE(o), F = o => b.readFloatLE(o);
  for (let q = 0x70; q + 32 <= b.length; q += 4) {
    if (U(q + 28) !== 0x40800000 || (U(q - 0x60) & 0xff) !== 0x42) continue;  // 4.0 closes the block, and the first stream is of that kind
    const table = q - 0x60, step = [F(q + 16), F(q + 20), F(q + 24)], from = [F(q), F(q + 4), F(q + 8)], ax = AXES[U(q + 12)];
    if (!ax || !step.every(s => s > 0 && s < 0.01)) continue;
    const starts = Array.from({ length: 24 }, (_, i) => U(table + 4 * i)).filter(Boolean).map(v => (v >>> 8) * 2), first = starts[0], next = Math.min(...starts.filter(s => s > first));
    const n = (next - first) / 8, points = new Float32Array(3 * n);
    if (!Number.isInteger(n) || table + next > b.length) continue;
    let k = 0;
    for (let i = 0; i < n; i++, k += 3) {
      const o = table + first + 8 * i, v = [b.readUIntLE(o, 3), b.readUIntLE(o + 3, 3), b.readUInt16LE(o + 6)];
      if (i === n - 1 && !v[0] && !v[1] && !v[2]) break;  // a filled-up place, not a point
      for (let a = 0; a < 3; a++) points[k + ax[a]] = from[a] + v[a] * step[a];
    }
    out.push(points.subarray(0, k));
  }
  return out;
}

// The palettes a tinted garment takes its colours from: id -> [0xAABBGGRR], 256 each.
export function palettesOf(b) {
  const { blocks, ref, U } = container(b), out = new Map();
  for (const { type, at, size } of blocks) if (type === 0x3AD62CE3) for (let o = at; o + 24 <= at + size; o += 24) { const c = ref(o + 8); out.set(U(o), Array.from({ length: b.readUInt16LE(o + 16) }, (_, i) => U(c + 4 * i))); }
  return out;
}

// The average colour of each picture (0xAABBGGRR), as metaped_textures_*.zmt keeps it: key -> colour.
export function pictureAverages(b, into = new Map()) {
  for (let o = 0x40; o + 0x60 <= b.length; o += 8) { const k = key(b, o); if (k && k > '0000010000000000' && k !== 'aaaaaaaaaaaaaaaa' && b.readBigUInt64LE(o) === b.readBigUInt64LE(o + 0x20)) into.set(k, b.readUInt32LE(o + 0x58)); }
  return into;
}
