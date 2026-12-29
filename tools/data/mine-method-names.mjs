// Names engine method hashes by guessing: builds candidate names (method-call identifiers in the decompiled scripts,
// CamelCase words of native names, verb x noun combinations of known names), hashes each with joaatExact and matches
// them against the live method hashes of an engine type. Matches are sanity-checked against argCells/resultCells
// (Get* returns something, Set* takes arguments, Is*/Has*/Can* return one cell).
//
//   node tools/data/mine-method-names.mjs [--fetch] [--cache methods.json] [--write]
//     --fetch   read the live method list of AnimScene (0xC000003A) from the running game (a few seconds) into the cache,
//               and of the types of the objects its GetBlackboard (and --follow A,B: other no-argument methods) return
//     --cache   JSON file of { "<typeToken>": [[slot, "0xHASH", argCells, resultCells, "0xKINDS"], ...] }
//     --write   save matched names in the local data directory for the next MCP session
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { METHOD_NAMES, joaatExact, namesFile } from '../../mcp/lang/method_names.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const argv = process.argv.slice(2);
const opt = k => { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : null; };
const cache = typeof opt('--cache') === 'string' ? opt('--cache') : path.join(os.tmpdir(), 'auteur-method-hashes.json');

if (opt('--fetch')) {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
  const host = new LanguageHost();
  // AnimScene itself, then the objects its methods hand back (an engine object's +0x00 is its type record, which is
  // all object.methods reads, so any returned object pointer names another type without creating one of it).
  const follow = JSON.stringify(['GetBlackboard', ...String(typeof opt('--follow') === 'string' ? opt('--follow') : '').split(',').filter(Boolean)]);
  const r = await host.run(`const rows = m => m.methods.map(x => [x.slot, x.hash, x.argCells, x.resultCells, x.kinds]);
    const sc = await anim.scene.create("0x8BD45BC8");
    try {
      const m = await scripts.methods(sc), out = { [m.typeToken]: rows(m) }, notes = [];
      for (const name of ${follow}) {
        try {
          const r = await sc.call(name), a = r.cells && r.cells[0];
          if (!a || a === "0x0" || a === 0) { notes.push(name + ": null"); continue }
          const t = await scripts.methods({ address: typeof a === "string" ? a : "0x" + BigInt(a).toString(16) });
          out[t.typeToken] = rows(t); notes.push(name + " -> " + t.typeToken + " (" + t.count + ")");
        } catch (e) { notes.push(name + ": " + String(e && e.message || e).slice(0, 160)) }
      }
      return { out, notes };
    } finally { await sc.release() }`, { timeoutMs: 30000 });
  if (!r.ok) { console.error('fetch failed:', r.error); process.exit(1); }
  const prev = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : {};
  for (const [type, list] of Object.entries(r.value.out)) { prev[type] = list; console.log(`cached ${list.length} methods of ${type} in ${cache}`); }
  for (const n of r.value.notes) console.log('follow', n);
  fs.writeFileSync(cache, JSON.stringify(prev));
  process.exit(0);
}
if (!fs.existsSync(cache)) { console.error(`no cache at ${cache}: run with --fetch first`); process.exit(1); }
const live = JSON.parse(fs.readFileSync(cache, 'utf8'));

// --- candidates ---
const words = new Set();
// hand-reviewed from their slot families: IsEntityInVolume beside IsPointInVolume; IsAbortPending beside IsAborted /
// WasAborted; HasEntityExited and OwnsEntity (one entity cell in, one out) beside GetExitType and RemoveEntity
const cands = new Set([...METHOD_NAMES, 'IsEntityInVolume', 'IsAbortPending', 'HasEntityExited', 'OwnsEntity']);
const splitCamel = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[\s_]+/).filter(Boolean);
const title = w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;
// 1. method-call identifiers in the decompiled scripts
const sdir = path.join(root, 'mcp/knowledge/data/scripts-1794606036');
if (fs.existsSync(sdir)) for (const f of fs.readdirSync(sdir)) {
  const t = fs.readFileSync(path.join(sdir, f), 'utf8');
  for (const m of t.matchAll(/\.([A-Z][A-Za-z0-9]+)\(/g)) cands.add(m[1]);
  for (const m of t.matchAll(/"([A-Za-z][A-Za-z0-9_]{2,40})"/g)) for (const w of splitCamel(m[1])) words.add(title(w));
}
// 2. native names split into words (SET_ENTITY_COORDS -> Set Entity Coords), and their joined forms
const nf = path.join(root, 'mcp/knowledge/data/natives.json');
if (fs.existsSync(nf)) for (const n of Object.values(JSON.parse(fs.readFileSync(nf, 'utf8')).natives)) {
  const ws = String(n.n || '').replace(/^_+/, '').split('_').filter(Boolean).map(title);
  ws.forEach(w => words.add(w));
  for (let i = 0; i < ws.length; i++) for (let j = i + 1; j <= Math.min(ws.length, i + 4); j++) cands.add(ws.slice(i, j).join(''));
}
for (const n of [...cands]) for (const w of splitCamel(n)) words.add(title(w));
// 3. verb x noun (x noun)
const verbs = ['Get', 'Set', 'Is', 'Has', 'Can', 'Add', 'Remove', 'Clear', 'Load', 'Unload', 'Start', 'Stop', 'Play', 'Pause', 'Resume', 'Reset', 'Enable', 'Disable', 'Find', 'Create', 'Release', 'Request', 'Update', 'Trigger', 'Skip', 'Force', 'Apply', 'Attach', 'Detach', 'Register', 'Unregister', 'Should', 'Was', 'Are', 'Use', 'Allow', 'Block', 'Wait', 'Check', 'Begin', 'End', 'Toggle', 'Init', 'Abort', 'Cancel', 'Activate', 'Deactivate', 'Show', 'Hide', 'Spawn', 'Bind', 'Unbind', 'Link', 'Unlink'];
const core = ['Bool', 'Int', 'Float', 'String', 'Hash', 'Uint', 'Vector', 'Vector2', 'Vector3', 'Vector4', 'Entity', 'Ped', 'Vehicle', 'Object', 'Prop', 'Phase', 'Rate', 'Duration', 'Origin', 'Variable', 'Clip', 'Dict', 'Role', 'Camera', 'Cam', 'Event', 'Tag', 'Loop', 'Looping', 'Section', 'Scene', 'Playback', 'List', 'Time', 'Speed', 'Blend', 'Flag', 'Flags', 'State', 'Position', 'Pos', 'Rotation', 'Rot', 'Heading', 'Name', 'Id', 'Index', 'Count', 'Data', 'Weight', 'Filter', 'Priority', 'Context', 'Hint', 'Skip', 'Exit', 'Entry', 'Start', 'End', 'Range', 'Target', 'Offset', 'Bone', 'Attachment', 'Owner', 'Network', 'Net', 'Synced', 'Sync', 'Audio', 'Sound', 'Facial', 'Face', 'Task', 'Lead', 'In', 'Out', 'Leadin', 'Valid', 'Ready', 'Playing', 'Paused', 'Stopped', 'Started', 'Finished', 'Loaded', 'Active', 'Enabled', 'Visible', 'Interruptible', 'Interrupt', 'Holding', 'Hold', 'Matrix', 'Transform', 'Quaternion', 'Scale', 'Local', 'World', 'Relative', 'Ragdoll', 'Physics', 'Collision', 'Locked', 'Lock', 'Model', 'Asset', 'Request', 'Group', 'Track', 'Channel', 'Signal', 'Metadata', 'Property', 'Properties', 'Value', 'Default', 'Current', 'Next', 'Previous', 'Last', 'First', 'Total', 'Remaining', 'Elapsed', 'Delta', 'Step', 'Frame'];
const nouns = [...new Set([...core, ...[...words].filter(w => /^[A-Z][a-z]{1,14}$/.test(w))])];
const smallNouns = core;
for (const v of verbs) {
  cands.add(v);
  for (const n of nouns) { cands.add(v + n); }
  for (const a of smallNouns) for (const b of smallNouns) cands.add(v + a + b);
}
for (const a of smallNouns) for (const b of smallNouns) cands.add(a + b);
// --deep: verb x any word x a short suffix (slower; tens of millions of hashes, streamed instead of stored)
const deep = [];
if (opt('--deep')) {
  const dv = ['Get', 'Set', 'Is', 'Has', 'Was', 'Are', 'Can', 'Should', 'Add', 'Remove', 'Clear', 'Start', 'Stop', 'Enable', 'Disable', 'Attach', 'Detach', 'Request', 'Trigger'];
  const ds = ['Entity', 'Ped', 'Object', 'Vehicle', 'Prop', 'Loaded', 'Active', 'Enabled', 'Valid', 'Variable', 'Section', 'Volume', 'Point', 'Event', 'Tag', 'Color', 'Colour', 'Vector', 'Vector3', 'Id', 'Name', 'Index', 'Count', 'Time', 'Phase', 'Playing', 'Finished', 'Started', 'Running', 'To', 'From', 'In', 'On', 'Bool', 'Int', 'Float', 'Hash', 'String', 'Flag', 'State', 'List', 'Data', 'Info', 'Pos', 'Rot', 'Offset', 'Bone', 'Role', 'Clip', 'Camera', 'Loop', 'Playback', 'Signal', 'Range', 'Exists', 'Set', 'Ready'];
  const want = new Set(Object.values(live).flatMap(l => l.map(m => parseInt(m[1], 16) >>> 0)));
  for (const v of dv) for (const w of nouns) for (const x of ds) { const c = v + w + x; if (want.has(joaatExact(c))) deep.push(c); }
  deep.forEach(c => cands.add(c));
}

// --- match ---
const byHash = new Map();
for (const c of cands) { const h = joaatExact(c); if (!byHash.has(h)) byHash.set(h, []); byHash.get(h).push(c); }
const plausible = (name, argc, retc) => {
  if (/^(Is|Has|Can|Should|Was|Are)[A-Z]/.test(name)) return retc >= 1;
  if (/^Get[A-Z]/.test(name)) return retc >= 1;
  if (/^Set[A-Z]/.test(name)) return argc >= 1;
  return true;
};
// Hash matches rejected on review: a script-specific word that cannot name an engine method
const DENY = new Set(['RegisterDda747', 'StartBridgejumpersSection', 'HasMirroredTackle', 'RequestSlottedJacker']);


const known = new Set(METHOD_NAMES.map(joaatExact));
const confirmed = new Set(), doubtful = [];
for (const [type, list] of Object.entries(live)) {
  let named = 0, fresh = 0;
  for (const [slot, hx, argc, retc, kinds] of list) {
    const h = parseInt(hx, 16) >>> 0;
    const names = byHash.get(h) || [];
    if (known.has(h)) { named++; continue; }
    const ok = names.filter(n => plausible(n, argc, retc) && !DENY.has(n));
    if (ok.length === 1) { confirmed.add(ok[0]); named++; fresh++; console.log(`${type} slot ${slot} ${hx} (${argc}->${retc} ${kinds}) = ${ok[0]}`); }
    else if (names.length) doubtful.push(`${type} slot ${slot} ${hx} (${argc}->${retc}) ? ${names.join(' | ')}`);
  }
  console.log(`${type}: ${named}/${list.length} named (${fresh} new) from ${cands.size} candidates`);
}
for (const d of doubtful) console.log('doubtful:', d);

if (opt('--write') && confirmed.size) {
  const all = [...new Set([...METHOD_NAMES, ...confirmed])].sort();
  fs.mkdirSync(path.dirname(namesFile), { recursive: true });
  fs.writeFileSync(namesFile, JSON.stringify(all) + '\n');
  console.log(`Method names: ${METHOD_NAMES.length} -> ${all.length} in ${namesFile}`);
}
