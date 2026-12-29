// Points to arrive at, drawn from the map files by a seed: the same seed gives the same list on every machine that has
// the local data. tools/check/check-arrive.mjs goes to them.
//
// None of them was looked at first; wilderness is plants and rocks above the sea, far from every place with a name. A street is a map label moved up to 60 m in any direction, which is a yard, a pond
// or a wall as often as a pavement; a roof is the top of a building's box, which is a chimney as often as a roof.
import fs from 'node:fs';
import { loadInstances } from '../../mcp/knowledge/instances.mjs';

export const KINDS = { street: 60, roof: 50, 'water edge': 50, wilderness: 50, interior: 50, 'under a bridge': 40 };
export const random = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const r1 = v => Math.round(v * 10) / 10;

export function targets(seed = 1, share = 1) {
  const rnd = random(seed), pick = l => l[Math.floor(rnd() * l.length)], off = m => { const a = rnd() * 2 * Math.PI, d = Math.sqrt(rnd()) * m; return [Math.cos(a) * d, Math.sin(a) * d]; };
  const facts = JSON.parse(fs.readFileSync(new URL('../../mcp/knowledge/data/facts.json', import.meta.url), 'utf8')), all = Array.isArray(facts) ? facts : facts.records || Object.values(facts).flat();
  const of = kind => all.filter(r => r.kind === kind).sort((a, b) => (a.id < b.id ? -1 : 1));
  const places = of('place').filter(p => p.coords), rooms = of('interior').filter(i => i.roomPoints?.length && !(i.pos?.[2] >= 250)), features = of('feature');
  const wet = features.filter(f => /^(pier|marina)$/.test(f.featureType)), bridges = features.filter(f => f.featureType === 'bridge' && f.lengthM > 15);
  const D = loadInstances(), N = D.count, at = i => ({ model: D.models[D.v.getUint32(i * 28 + 12, true)], pos: [0, 4, 8].map(o => D.v.getFloat32(i * 28 + o, true)), inside: D.v.getUint16(i * 28 + 22, true) !== 65535 });
  const placed = ok => { for (let k = 0; k < 200000; k++) { const p = at(Math.floor(rnd() * N)); if (!p.inside && ok(p)) return p; } throw new Error('nothing of that sort is placed'); };
  const town = places.map(p => p.coords), far = p => town.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 350);
  const draw = {
    street: () => { const p = pick(places), o = off(60); return { pos: [p.coords[0] + o[0], p.coords[1] + o[1]], near: p.name }; },
    roof: () => { const b = placed(p => p.model[1] === 'building' && p.model[3] - Math.max(0, p.model[2]) > 6 && !/lod|glass|proxy|occl/.test(p.model[0])); return { pos: [b.pos[0], b.pos[1], b.pos[2] + b.model[3]], arrive: 'roof', near: b.model[0] }; },
    'water edge': () => { const f = pick(wet), o = off(30); return { pos: [f.pos[0] + o[0], f.pos[1] + o[1], Math.max(1, f.pos[2] + 1)], near: f.name }; },
    wilderness: () => { const b = placed(p => /^(veg|rock_field|rock_grp|rock_group|tree|log)/.test(p.model[0]) && p.pos[2] > 1 && far(p.pos)), o = off(40); return { pos: [b.pos[0] + o[0], b.pos[1] + o[1]], near: b.model[0] }; },
    interior: () => { const i = pick(rooms), r = pick(i.roomPoints), o = off(2); return { pos: [r.centre[0] + o[0], r.centre[1] + o[1], r.centre[2]], near: `${i.name}, ${r.name}`, arrive: 'inside' }; },
    'under a bridge': () => { const f = pick(bridges), a = f.headingDeg * Math.PI / 180, d = (rnd() - 0.5) * 0.8 * f.lengthM; return { pos: [f.pos[0] - Math.sin(a) * d, f.pos[1] + Math.cos(a) * d], arrive: 'under', near: f.name }; },
  };
  const out = [];
  for (const [kind, n] of Object.entries(KINDS)) for (let i = 0; i < Math.round(n * share); i++) { const t = draw[kind](); out.push({ kind, ...t, pos: t.pos.map(r1) }); }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out.map((t, i) => ({ n: i + 1, ...t }));
}
