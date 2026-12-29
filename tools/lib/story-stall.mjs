// A story jump that does not end (story.jump says "not arrived"): what it waits for, read from the game's own script objects.
// The jump is a task of the game's scripts, and a task that waits holds the one it waits for: so the chain is followed from
// the jump's task, and from the story's controller, and each object is given with its type (the class of that name in the
// decompiled scripts). Moving the player, letting the saves go and starting the flow freed none of them, so nothing is tried.
// Code for a script of the language; `out` is what story.jump answered. Gives { by: null, tried, roots, nodes, ctl }.
export const FREE_A_JUMP = `(async out => {
const B = v => { try { return BigInt(v); } catch { return 0n; } };
const cells = async (a, n) => { const r = await mem.read('0x' + a.toString(16), n * 8).catch(() => null), h = String(r?.hex ?? '').replace(/^0x|\\s/g, ''); if (h.length < n * 16) return null; return Array.from({ length: n }, (_, i) => BigInt('0x' + h.slice(i * 16, i * 16 + 16).match(/../g).reverse().join(''))); };
const okp = v => v > 0x10000000n && v < 0x7FFFFFFFFFFFn && (v & 7n) === 0n;
const recs = new Map();
const typeOf = async a => { const h = await cells(a, 2); if (!h) return null; const rec = h[0] & 0x00FFFFFFFFFFFFFFn; if (!okp(rec)) return null; const k = rec.toString(16); if (!recs.has(k)) { const r = await cells(rec, 14); recs.set(k, r && r[2] > 0xFFFFFFFFn && okp(r[10]) ? r[2].toString(16) : null); } return recs.get(k); };
// A list keeps its members in an array without a type of its own: 0x20 before it stands its count.
const membersOf = async a => { const h = await cells(a - 32n, 2), n = h ? Number(h[1] & 0xffffffffn) : 0; return n > 0 && n < 4096 ? (await cells(a, Math.min(n * 2, 128)) || []) : null; };
const walk = async (roots, most, ms) => {
  const seen = new Map(), end = Date.now() + ms; let ring = roots.map(a => [B(a), null, 0]);
  while (ring.length && seen.size < most && Date.now() < end) {
    const next = [];
    for (let i = 0; i < ring.length && Date.now() < end; i += 24) await Promise.all(ring.slice(i, i + 24).map(async ([a, from, d]) => {
      const k = a.toString(16); if (seen.has(k)) return; seen.set(k, null);
      const t = await typeOf(a); if (!t) { const m = await membersOf(a); if (!m) { seen.delete(k); return; } seen.set(k, { a: k, from, d, t: 'array', c: m.map(v => v.toString(16)) }); if (d < 14) for (const v of m) if (okp(v) && !seen.has(v.toString(16))) next.push([v, k, d + 1]); return; }
      const c = await cells(a, 24) || []; seen.set(k, { a: k, from, d, t, c: c.map(v => v.toString(16)) });
      if (d < 14) for (const v of c.slice(1)) if (okp(v) && !seen.has(v.toString(16))) next.push([v, k, d + 1]);
    }));
    ring = next;
  }
  return [...seen.values()].filter(Boolean);
};

const root = re => re.exec(out || '')?.[1], task = root(/task (0x[0-9A-F]+)/i), ctl = root(/controller (0x[0-9A-F]+)/i);
// Whoever is asked for an answer at the end of a jump: the controller's jump object (+8), its service (+0x40), that one's list (+0x28).
const at = async (a, off) => (await cells(B(a) + BigInt(off), 1))?.[0] ?? 0n;
const api = ctl ? await at(ctl, 8) : 0n, service = api ? await at(api, 0x40) : 0n, asked = service ? await at(service, 0x28) : 0n;
return { by: null, tried: ['nothing: read only'], roots: { task, ctl, asked: '0x' + asked.toString(16) }, inside: await native.call('GET_INTERIOR_FROM_ENTITY', me).catch(() => null), running: await story.running().catch(e => e.message), nodes: asked ? await walk([asked], 2500, 60000) : [], ctl: ctl ? await walk([ctl], 200, 8000) : [] };
})`;
