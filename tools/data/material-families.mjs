#!/usr/bin/env node
// The table of every kind of material that the game's props carry: can setMaterial give it any colour, by which way, on how
// many props, and what was seen of it in the game. Reads three files in a folder and writes families.json, families.md there:
//   props.json   { model: [kinds] }, from the game's own files
//   slots.json   { kind: { textures: [name or hash], values: [name or hash] } }, from its effect databases
//   seen.jsonl   one line for each kind measured in the game: { type, model, before, colour, back } (shares of the picture
//                that have the asked colour before, with it, and after the restore) or { type, model, note }
// The rule is the language's own (colourPlan), so the table is what setMaterial answers: node tools/data/material-families.mjs <folder>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { colourPlan } from '../../mcp/lang/modules/materials.mjs';

const SEEN = 0.01;  // so much more of the picture has the colour with it than without
const WAYS = { texture: 'a texture of the colour', glow: 'the colour of its light', replace: 'a plain material in its place', palette: 'the letters\' palette', liquid: 'what the liquid scatters (whole model)' };

export function families({ props, slots, seen, hashOf = {} }) {
  const hash = n => /^0x/i.test(n) ? '0x' + n.slice(2).toUpperCase() : hashOf[n] ?? n, plan = {}, rows = {}, bare = new Map();
  for (const [t, s] of Object.entries(slots)) plan[t] = colourPlan({ name: t, textures: s.textures.map(n => ({ paramHash: hash(n), bound: true })), params: s.values.map(n => ({ hash: hash(n) })) }, true);
  // The same prop lies in the files once for each level of detail and quality: counted once.
  for (const [m, kinds] of Object.entries(props)) { const k = m.replace(/(_hi)?\.\w+$/, ''), set = bare.get(k) ?? bare.set(k, new Set()).get(k); for (const t of kinds) set.add(t); }
  for (const set of bare.values()) for (const t of set) (rows[t] ??= { type: t, props: 0 }).props++;
  // Of several rounds on one kind: one that saw the colour come and go before one that did not wait for the restore, then the clearest.
  const gain = r => (r.colour ?? -1) - (r.before ?? 0), worth = r => gain(r) + (gain(r) > SEEN && r.back <= r.before + SEEN ? 10 : 0);
  const best = {}; for (const r of seen) if (!best[r.type] || worth(r) > worth(best[r.type])) best[r.type] = r;
  const list = Object.values(rows).sort((a, b) => b.props - a.props || a.type.localeCompare(b.type)).map(r => {
    const p = plan[r.type] ?? { via: null, why: 'not in the effect databases' }, s = best[r.type], shown = !!s && (s.colour ?? 0) > (s.before ?? 0) + SEEN, back = shown && s.back <= s.before + SEEN;
    return { ...r, settable: !!p.via, way: p.via ? WAYS[p.via] : null, ...(p.via ? {} : { why: p.why }), seen: shown ? back ? 'yes' : 'colour yes, not measured back' : 'no', ...(s ? { model: s.model, before: s.before, colour: s.colour, back: s.back, note: s.note ?? s.why } : {}) };
  });
  const share = keep => { const c = { props: 0, every: 0, some: 0, none: 0 }; for (const [k, set] of bare) { if (!set.size || !keep(k)) continue; const n = [...set].filter(t => plan[t]?.via).length; c.props++; c[n === set.size ? 'every' : n ? 'some' : 'none']++; } return c; };
  return { kinds: list.length, settable: list.filter(r => r.settable).length, seen: list.filter(r => r.seen === 'yes').length, share: { all: share(() => true), withoutStandIns: share(k => !/slod|batchlod|_lod/i.test(k)) }, list };
}

export function table(r) {
  const n = v => v === undefined ? '' : v, c = x => String(x ?? '').replace(/\|/g, '/');
  return [`# Every kind of material on the game's props`, '', `${r.kinds} kinds, ${r.settable} take any colour, ${r.seen} of them measured in a picture of their own.`, '',
    '| Props | every material | some | none |', '|---|---|---|---|', ...Object.entries(r.share).map(([k, s]) => `| ${k === 'all' ? 'all' : 'without distant stand-ins'}: ${s.props} | ${s.every} | ${s.some} | ${s.none} |`), '',
    'Share of the picture that has the asked colour: before, with it, after the restore.', '', '| Kind | Props | Takes any colour | Seen | On | Before | With | Back | Why, or a note |', '|---|---|---|---|---|---|---|---|---|',
    ...r.list.map(x => `| ${x.type} | ${x.props} | ${x.way ?? 'no'} | ${x.seen} | ${n(x.model)} | ${n(x.before)} | ${n(x.colour)} | ${n(x.back)} | ${c(x.why ?? (x.seen === 'yes' ? '' : x.note))} |`), ''].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2]; if (!dir) { console.error('node tools/data/material-families.mjs <folder with props.json, slots.json, seen.jsonl>'); process.exit(2); }
  const read = f => fs.readFileSync(path.join(dir, f), 'utf8'), names = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'mcp', 'knowledge', 'data', 'material-names.json');
  const hashOf = { DiffuseTex: '0xC8E8C282', DiffuseTex2: '0x0DF47048', TintPaletteTex: '0x2C8D7182', DirtDiffuseTex: '0x7485DAFB' };
  if (fs.existsSync(names)) for (const [h, name] of Object.entries(JSON.parse(fs.readFileSync(names, 'utf8')).params ?? {})) hashOf[name] ??= '0x' + h.slice(2).toUpperCase();
  const r = families({ props: JSON.parse(read('props.json')), slots: JSON.parse(read('slots.json')), seen: read('seen.jsonl').split('\n').filter(Boolean).map(l => JSON.parse(l)), hashOf });
  fs.writeFileSync(path.join(dir, 'families.json'), JSON.stringify(r, null, 1)); fs.writeFileSync(path.join(dir, 'families.md'), table(r));
  console.log(JSON.stringify({ ...r, list: undefined })); for (const x of r.list) if (!x.settable || x.seen !== 'yes') console.log(x.type, x.props, x.settable ? 'takes it, seen: ' + x.seen : 'no: ' + x.why, x.note ?? '');
}
