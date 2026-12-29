// What the game's own files say about how clothes go together, piece by piece and state by state.
//
// Every piece lies on a layer, and its shape is divided into numbered regions (a sleeve is 10 and 12, the back of the neck 1).
// A piece says which regions of which layers it covers: a jacket hides the sleeves of shirts and T-shirts. What is covered is
// not drawn. A shirt has a second shape for that, cut open at the back and with the regions marked; it is the one that is
// drawn as soon as something lies over it. A piece can also ask the others for a state: a cap wants hair without volume.
const ITEM = 0xF795E8BA, ITEM_SIZE = 88, STATE_SIZE = 184, MASK_SIZE = 36, UNDER = 0x46E1A048;  // joaat("cull_drawable")

// A file is a row of blocks. A reference is 64 bits: the block's number (from 1) in the low 20, the place in it above.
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
  const ref = o => { const v = b.readBigUInt64LE(o), i = Number(v & 0xfffffn); return i && i <= blocks.length ? blocks[i - 1].at + Number(v >> 20n) : -1; };
  return { blocks, ref, U };
}
const shapeAt = (b, o) => { const v = b.readBigUInt64LE(o); return v ? v.toString(16).toUpperCase().padStart(16, '0') : null; };
const regionsAt = (b, o) => { const out = []; for (let i = 0; i < 256; i++) if (b[o + (i >> 3)] >> (i & 7) & 1) out.push(i + 1); return out; };

// into: Map of a piece's number to { parent, kind (its category's hash), states: [{ name, shape, under, layer, asks, covers: [[layer, regions]] }] }
export function readKit(b, into = new Map()) {
  const { blocks, ref, U } = container(b);
  for (const { type, at, size } of blocks) if (type === ITEM) for (let o = at; o + ITEM_SIZE <= at + size; o += ITEM_SIZE) {
    if (into.has(U(o))) continue;
    const first = ref(o + 16);
    into.set(U(o), { parent: U(o + 4), kind: U(o + 0x18), states: Array.from({ length: U(o + 8) }, (_, i) => {
      const v = first + i * STATE_SIZE, more = ref(v + 0x30), asks = ref(v + 0x50), masks = ref(v + 0x60);
      let under = null;
      for (let j = 0, n = b.readUInt16LE(v + 0x38); j < n; j++) if (U(more + 16 * j) === UNDER) { const e = ref(more + 16 * j + 8); if (e >= 0) under = shapeAt(b, e + 8); }
      return { name: U(v), shape: shapeAt(b, v + 8), under, layer: U(v + 0x40), asks: Array.from({ length: U(v + 0x48) }, (_, j) => U(asks + 4 * j)),
        covers: Array.from({ length: b.readUInt16LE(v + 0x68) }, (_, j) => [U(masks + MASK_SIZE * j), regionsAt(b, masks + MASK_SIZE * j + 4)]).filter(([, r]) => r.length) };
    }) });
  }
  return into;
}

// A piece as the game has it: what it does not say itself comes from the piece it is made from.
export function pieceOf(items, id) {
  const chain = [], states = new Map();
  for (let i = id >>> 0; i && items.has(i) && chain.length < 12; i = items.get(i).parent) chain.push(items.get(i));
  for (const p of chain) for (const s of p.states) {
    const had = states.get(s.name);
    if (!had) { states.set(s.name, { ...s }); continue; }
    for (const k of ['shape', 'under', 'layer']) had[k] ||= s[k];
    for (const k of ['asks', 'covers']) if (!had[k].length) had[k] = s[k];
  }
  return chain.length ? { id: id >>> 0, kind: chain.find(p => p.kind)?.kind || 0, states: [...states.values()] } : null;
}

// What of a piece is drawn beside the others. worn: [{ id, kit: a state from pieceOf, or null }]. hidden: the regions left out.
export function drawnOf(piece, worn) {
  const hidden = new Set();
  if (piece.kit?.layer) for (const o of worn) if (o !== piece && o.kit) for (const [layer, regions] of o.kit.covers) if (layer === piece.kit.layer) for (const r of regions) hidden.add(r);
  return { shape: hidden.size && piece.kit.under || piece.kit?.shape || null, hidden };
}
