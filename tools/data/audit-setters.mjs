// Which options of the language change something in the game, what they use for it, and whether the game says it back.
//
//   node tools/data/audit-setters.mjs              writes docs/readback.md
//   node tools/data/audit-setters.mjs --json FILE  the whole table as data
//   node tools/data/audit-setters.mjs --check      exits 1 when an option has no class, a setting with a getter has no row, a row
//                                             has no passing check, or docs/readback.md is old
//   node tools/data/audit-setters.mjs --list       the same for the classes and rows alone, without the runs and the page
//   ... --record FILE,FILE                    counts the runs in these records too; of each check the latest one
//   node tools/data/audit-setters.mjs --call NAME  one call: its natives, operations, getter candidates and options
//
// The calls and their options come from the registry (mcp/lang/api.mjs) and the functions' own parameter lists, what each
// one does from the code of the function that runs for it (and of the helpers and addon operations it reaches), the getters
// from the names and signatures of the build's natives. What no code can tell, whether an option is a setting, an action or
// a wait, stands in one table with a reason each: tools/data/setter-classes.mjs. The pairs that a check proves in the game are the
// rows of mcp/lang/modules/setters.mjs, which that check runs from; the last run of every check is read from mcp/data.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] ?? true; };

// The language wraps every call in a Proxy to count it. The wrapped function is what is read here, so it is remembered.
const inner = new WeakMap(), RealProxy = globalThis.Proxy;
globalThis.Proxy = new RealProxy(RealProxy, { construct(T, [target, handler]) { const p = new T(target, handler); if (typeof target === 'function') inner.set(p, target); return p; } });
const { Engine } = await import('../../mcp/lang/engine.mjs');
const { GameError } = await import('../../mcp/bridge.mjs');
const { API } = await import('../../mcp/lang/api.mjs');
const { MODULES } = await import('../../mcp/lang/modules.mjs');
const { isCore, areaOf, callsOf } = await import('../../mcp/lang/areas.mjs');
const { optionKeys } = await import('../../mcp/lang/options.mjs');
const bare = f => { while (inner.has(f)) f = inner.get(f); return f; };

// ---- natives --------------------------------------------------------------------------------------------------
const natives = JSON.parse(read('upstream', 'vicehook', 'data', 'natives-1794606036.json')).natives;
const known = JSON.parse(read('mcp', 'knowledge', 'data', 'natives.json')).natives;
const byName = new Map(), byId = new Map();
const put = (name, n) => { if (name && !byName.has(name)) byName.set(name, n); };
for (const [name, n] of Object.entries(natives)) { const x = { name, id: n.id.toUpperCase().replace('0X', '0x'), params: n.params || [], ret: n.ret, space: n.namespace }; byId.set(x.id, x); put(name, x); }
for (const [id, k] of Object.entries(known)) { const x = byId.get(id.toUpperCase().replace('0X', '0x')); if (!x) continue; if (k.n) { x.name = k.n; put(k.n, x); } for (const a of k.a || []) put(a, x); if (k.p) x.params = k.p.map(p => (typeof p === 'string' ? p : p.t || p[0])); if (k.r) x.ret = k.r; }
const NO_VALUE = new Set([null, undefined, 'void', 'None', '']);
const READS = /^_?(GET|IS|HAS|DOES|ARE|WAS|CAN|ANY|NUM|COUNT|FIND|TIMECYCLE_GET|NETWORK_IS)_|^(PLAYER_PED_ID|PLAYER_ID)$|_(IS|HAS|GET|DOES)_|^PED_HAS_/;
const isGetter = n => READS.test(n.name) && (!NO_VALUE.has(n.ret) || /^_?GET_/.test(n.name));
const VERBS = new Set(['SET', 'GET', 'IS', 'HAS', 'DOES', 'ARE', 'WAS', 'CAN', 'ENABLE', 'DISABLE', 'CLEAR', 'START', 'STOP', 'ADD', 'REMOVE', 'DELETE', 'CREATE', 'REQUEST', 'FORCE', 'TASK', 'GIVE', 'APPLY', 'RESET', 'ACTIVATE', 'PLAY', 'NATIVE', 'THE', 'A', 'OF', 'FOR', 'TO', 'ON', 'OFF', 'IN', 'AT', 'BE', 'STATE', 'ENTITY', 'PED', 'VEHICLE', 'OBJECT', 'PLAYER', 'NOT', 'THIS', 'FRAME', 'NOW', 'WITH', 'HAVE', 'ACTIVE', 'ACTIVATED', 'CURRENT', 'NO', 'OFFSET', 'HASH', 'INTO', 'FROM']);
const SAME = { FROZEN: 'FREEZE', INTACT: 'WINDOW', RUNNING: 'ENGINE', DAMAGED: 'DAMAGE', INVINCIBLE: 'DAMAGE', DAMAGABLE: 'DAMAGE', LOCKED: 'LOCK', DOORS: 'DOOR', SHUT: 'DOOR', OPEN: 'DOOR', ANGLE: 'DOOR', VISIBLE: 'VISIBILITY', ATTACH: 'ATTACHED', DETACH: 'ATTACHED', COORDS: 'COORDS', VELOCITY: 'SPEED', LIGHTS: 'LIGHT', WEAPONS: 'WEAPON', BLOCKING: 'BLOCKING', FIXED: 'DAMAGE', DEAD: 'HEALTH', OUTLINE: 'OUTLINE' };
const words = n => new Set(n.name.replace(/^_/, '').split('_').filter(w => w && !VERBS.has(w)).map(w => SAME[w] || w));
const getters = [...new Set(byName.values())].filter(isGetter).map(n => ({ n, w: words(n) }));
const pairCache = new Map();
export function gettersFor(setter) {
  if (pairCache.has(setter)) return pairCache.get(setter);
  const w = words(setter), first = setter.params[0];
  const found = !w.size ? [] : getters.filter(g => g.n.space === setter.space || g.w.size).map(g => {
    let both = 0; for (const x of g.w) if (w.has(x)) both++;
    return { n: g.n, score: both / Math.max(1, new Set([...w, ...g.w]).size) + (g.n.space === setter.space ? 0.05 : 0) + (g.n.params[0] === first ? 0.05 : 0), both };
  }).filter(x => x.both && x.score >= 0.6).sort((a, b) => b.score - a.score).slice(0, 3).map(x => x.n.name);
  pairCache.set(setter, found);
  return found;
}

// ---- source: the text a function runs, with the helpers of its own file ------------------------------------------
const bodyAt = (text, at) => {  // from a definition to the end of its braces (or of its line when it has none)
  let i = at, depth = 0, seen = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') { const q = c; for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; if (!depth && seen) break; continue; }
    if ('{(['.includes(c)) { depth++; seen = true; } else if ('})]'.includes(c)) { depth--; if (depth < 0) break; }
    else if (c === ';' && depth === 0) break;
  }
  return text.slice(at, i);
};
const helpersIn = text => {
  const out = new Map();
  for (const m of text.matchAll(/(?:^|[\s;{])(?:const|let)\s+(\w+)\s*=\s*(?=async\b|\(|\w+\s*=>|function)|(?:^|\s)(?:async\s+)?function\s+(\w+)/g)) {
    const name = m[1] || m[2];
    if (!out.has(name)) out.set(name, bodyAt(text, m.index + (m[0].match(/^[\s;{]/) ? 1 : 0)));
  }
  return out;
};
const engineText = read('mcp', 'lang', 'engine.mjs');
const files = new Map([['core', { text: engineText, helpers: helpersIn(engineText) }]]);
for (const m of MODULES) { const text = read('mcp', 'lang', 'modules', m.name + '.mjs'); files.set(m.name, { text, helpers: helpersIn(text) }); }
const ownerOf = src => { const probe = src.slice(0, 400); for (const [name, f] of files) if (f.text.includes(probe)) return name; return null; };
const GENERAL = new Set(['until', 'entity', 'typed', 'handleOf', 'point', 'vec', 'log', 'check', 'expect', 'shot', 'sleep', 'calls', 'call1', 'req', 'op', 'cond', 'awaitConds', 'callsWithUntil', 'settled', 'bound', 'wrap', 'round', 'deg']);  // what every call is made with
// What a call did for an addon older than protocol 4 is no evidence of what it does now.
const today = src => {
  for (let m; (m = /if \(\(s\.h\.protocol \|\| 3\) < 4\) \{/.exec(src));) src = src.slice(0, m.index) + src.slice(m.index + m[0].length + inBraces(src, m.index + m[0].length - 1).length + 1);
  const m = /if \(\(s\.h\.protocol \|\| 3\) >= 4\) \{/.exec(src);
  if (m) { const body = inBraces(src, m.index + m[0].length - 1); if (/\breturn\b/.test(body)) src = src.slice(0, m.index + m[0].length + body.length + 1); }
  return src;
};
const spread = (src, file, depth = 2) => {  // the function's own text and that of the helpers it names
  src = today(src); const f = files.get(file); let all = src; const done = new Set(); let layer = [src];
  for (let d = 0; f && d < depth && layer.length; d++) {
    const next = [];
    for (const t of layer) for (const w of new Set(t.match(/\b[a-zA-Z_]\w*(?=\s*\()/g) || [])) if (!done.has(w) && !GENERAL.has(w) && f.helpers.has(w) && f.helpers.get(w).length < 14000) { done.add(w); const b = f.helpers.get(w); next.push(b); all += '\n' + b; }
    layer = next;
  }
  return all;
};

// ---- the addon's operations: which natives and which kind of answer --------------------------------------------------
const cpp = [];
for (const d of ['engine', 'runtime']) for (const f of fs.readdirSync(path.join(ROOT, 'addon', 'src', d))) if (f.endsWith('.cpp')) cpp.push({ file: `${d}/${f}`, text: read('addon', 'src', d, f) });
// Names are looked up in the file they are used in first: two files may each have a kRemove of their own.
const constantsIn = text => { const out = new Map(); for (const m of text.matchAll(/constexpr\s+uint64_t\s+(\w+)\s*=\s*(0x[0-9A-Fa-f]{12,16})ull/g)) { const n = byId.get('0x' + m[2].slice(2).toUpperCase().padStart(16, '0')) || byId.get('0x' + m[2].slice(2).toUpperCase()); if (n) out.set(m[1], n); } return out; };
const shared = constantsIn(read('addon', 'src', 'engine', 'builds', 'b1794606036.h'));
const cfun = new Map(), homeOf = new Map();  // file -> its functions; an operation's function -> its file
for (const c of cpp) {
  c.constants = constantsIn(c.text); const own = new Map(); cfun.set(c.file, own);
  for (const m of c.text.matchAll(/^(?:static\s+|inline\s+)?[\w:<>*&]+(?:\s+[\w:<>*&]+)*\s+\**(\w+)\([^;{}]*\)\s*(?:const\s*)?\{/gm)) if (!own.has(m[1])) { own.set(m[1], bodyAt(c.text, m.index)); if (!homeOf.has(m[1])) homeOf.set(m[1], c); }
}
const opFn = new Map(), opSays = new Map();
for (const c of cpp) {
  for (const m of c.text.matchAll(/\{"([a-zA-Z]+(?:\.[a-zA-Z]+)?)",\s*(\w+),\s*((?:"(?:[^"\\]|\\.)*"\s*)+)(?:,\s*((?:"(?:[^"\\]|\\.)*"\s*)+))?/g)) { opFn.set(m[1], m[2]); opSays.set(m[1], (m[4] || '').replace(/"\s*"/g, '').replace(/^"|"\s*$/g, '')); }
  for (const m of c.text.matchAll(/op == "([\w.]+)"\)\s*\{?\s*(?:res|return|out|immediateOut)?\s*=?\s*(\w+)\(/g)) if (!opFn.has(m[1])) opFn.set(m[1], m[2]);
  for (const m of c.text.matchAll(/op == "([\w.]+)"\)\s*\{[^\n]*?:\s*(op\w+)\(/g)) opFn.set(m[1], m[2]);  // now or some frames later: the later one is what the language uses
}
// The operations of the ledger stand in no table: the function that settles one under its name is the one that does it.
for (const own of cfun.values()) for (const [f, body] of own) for (const m of body.matchAll(/\b(?:settleLater|answerLater|startReadback|envelope)\("([a-z]+\.[\w.]+)"/g)) if (!opFn.has(m[1])) opFn.set(m[1], f);
const opCache = new Map();
const opUses = op => {
  if (opCache.has(op)) return opCache.get(op);
  const out = { natives: new Set(), readable: false, memory: false }; opCache.set(op, out);
  const start = opFn.get(op); if (!start) return out;
  const c = homeOf.get(start); if (!c) return out;
  const own = cfun.get(c.file), seen = new Set(); let layer = [start];
  for (let d = 0; d < 4 && layer.length; d++) {
    const next = [];
    for (const f of layer) {
      if (seen.has(f) || !own.has(f)) continue; seen.add(f);  // the shared runtime is no part of what an operation sets
      const body = own.get(f);
      for (const k of body.match(/\bk[A-Z]\w+/g) || []) { const n = c.constants.get(k) || shared.get(k); if (n) out.natives.add(n); }
      if (/readMem\(|seh[A-Z]\w*\(|VH\(/.test(body)) out.memory = true;
      if (/startReadback|settleLater|answerLater|readSettings|"verified"/.test(body)) out.readable = true;
      for (const w of new Set(body.match(/\b[a-zA-Z_]\w*(?=\()/g) || [])) next.push(w);
    }
    layer = next;
  }
  return out;
};

// ---- the calls ------------------------------------------------------------------------------------------------
const classes = {};  // Entity, Ped, ... and the modules' own (Door, Rope), caught while the language puts itself together
let ctx = null;
for (const m of MODULES) if (m.install) { const real = m.install; m.install = c => { ctx = c; const out = real(c); Object.assign(classes, out?.classes); return out; }; }
const engine = new Engine();
engine.hello = async () => { throw new GameError('offline'); };
engine.natives.load = () => false;
await engine.run('return 1');
const context = engine._shared.context;
for (const k of ['Entity', 'Ped', 'Vehicle', 'Player', 'Group']) classes[k] = ctx[k];
const find = name => {
  const [root, ...rest] = name.split('.');
  if (classes[root]) { const v = rest.length ? classes[root].prototype[rest[0]] : null; return typeof v === 'function' ? bare(v) : null; }
  let v = context; for (const p of [root, ...rest]) { v = v?.[p]; if (v === undefined) return null; }
  return typeof v === 'function' ? bare(v) : null;
};
const nativesIn = src => { const out = new Set(); for (const m of src.matchAll(/['"`.]([A-Z_][A-Z0-9_]{5,})\b/g)) if (byName.has(m[1])) out.add(byName.get(m[1])); return out; };
// An operation counts when it is sent, not when its name only stands in a message: garage's ask(who asks, operation, ...)
// carries both.
const SENT = /\b(?:req|op|send|ask|settled|task|ownPaint)\(\s*(?:what|['"`]([\w.]+)['"`])(?:\s*,\s*['"`]([\w.]+)['"`])?/g;
const opsIn = src => { const out = new Set(); for (const m of src.matchAll(SENT)) { const o = [m[2], m[1]].find(x => x && opFn.has(x)); if (o) out.add(o); } return out; };
// A call that hands its work to another call of the language (this.setPos(...), G.world.population(...)) does what that one does.
const handsTo = (src, root) => {
  const out = new Set();
  for (const m of src.matchAll(/\bthis\.(\w+)\(/g)) { const f = classes[root] && classes[root].prototype[m[1]]; if (typeof f === 'function') out.add(bare(f)); }
  for (const m of src.matchAll(/\b(?:G|globals|ctx\.globals)\.(\w+)(?:\?)?\.(\w+)(?:\?\.)?\(/g)) { const f = context[m[1]]?.[m[2]]; if (typeof f === 'function') out.add(bare(f)); }
  return out;
};

// The options of a call: the names in the braces of its signature and in the function's own parameter list.
const commas = text => { const out = []; let d = 0, from = 0; for (let i = 0; i < text.length; i++) { const c = text[i]; if ("'\"`".includes(c)) { for (i++; i < text.length && text[i] !== c; i++); } else if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && !d) { out.push(text.slice(from, i)); from = i + 1; } } out.push(text.slice(from)); return out.map(x => x.trim()).filter(Boolean); };
const inBraces = (text, open) => { let d = 0; for (let i = open; i < text.length; i++) { const c = text[i]; if ("'\"`".includes(c)) { for (i++; i < text.length && text[i] !== c; i++); } else if ('([{'.includes(c)) d++; else if (')]}'.includes(c) && !--d) return text.slice(open + 1, i); } return ''; };
// What a call takes without its signature or its parameter list saying so: the fields it checks against a list of its own,
// the names it goes through in a loop over its options, and what it reads from a parameter that is one name (opts = {}).
const NAMES = "((?:\\s*'\\w+'\\s*,?)+)", quoted = s => [...s.matchAll(/'(\w+)'/g)].map(k => k[1]);
const ownList = src => {
  const out = [];
  for (const m of src.matchAll(new RegExp('\\b(?:known|allowed|fields|takes)\\s*=\\s*(?:new Set\\()?\\[' + NAMES + '\\]', 'gi'))) out.push(...quoted(m[1]));
  for (const m of src.matchAll(new RegExp('noLostOptions\\(\\w+, \\[' + NAMES + '\\]', 'g'))) out.push(...quoted(m[1]));
  const head = src.slice(0, src.search(/\)\s*(?:=>\s*)?\{/) + 1), bags = [...head.matchAll(/\b(\w+)\s*=\s*\{\}/g)].map(m => m[1]);
  for (const bag of bags) {
    for (const m of src.matchAll(new RegExp('for \\(const (\\w+) of \\[' + NAMES + '\\]\\)[^;]*?\\b' + bag + '\\[\\1\\]', 'g'))) out.push(...quoted(m[2]));
    for (const m of src.matchAll(new RegExp('(?<![\\w.])' + bag + '\\??\\.(\\w+)\\b(?!\\()', 'g'))) out.push(m[1]);
  }
  return out;
};
// The same for a method of a class that only the running language makes (Group, Assembly): read from the file it is written in.
const CLASS_FILES = [path.join(ROOT, 'mcp', 'lang', 'engine.mjs'), ...fs.readdirSync(path.join(ROOT, 'mcp', 'lang', 'modules')).filter(f => f.endsWith('.mjs')).map(f => path.join(ROOT, 'mcp', 'lang', 'modules', f))].map(f => fs.readFileSync(f, 'utf8'));
function ownListOf(call) {
  const [cls, member] = call.split('.'); if (!/^[A-Z]/.test(cls)) return [];
  for (const text of CLASS_FILES) {
    const at = text.search(new RegExp(`\\bclass ${cls}\\b`)); if (at < 0) continue;
    const body = text.slice(at), m = new RegExp(`\\n( +)(?:async )?${member}\\(`).exec(body); if (!m) continue;
    const rest = body.slice(m.index + 1), end = rest.search(new RegExp(`\\n${m[1]}(?:(?:async |get |static )?[\\w\\[]|//)|\\n {0,${m[1].length - 1}}\\}`));
    return ownList(end < 0 ? rest : rest.slice(0, end));
  }
  return [];
}
function optionsOf(call, sig, fn) {
  const [root, member] = call.split('.'), isClass = member && /^[A-Z]/.test(root), out = new Set();
  const take = braces => { for (const f of commas(braces)) { const k = f.split(/[:=\s?|]/)[0].replace(/['"]/g, ''); if (/^\w+$/.test(k)) out.add(k); } };
  for (const name of [call, ...(isClass ? [`${root[0].toLowerCase()}${root.slice(1)}.${member}`, ` .${member}`] : [])]) for (let i = -1; (i = sig.indexOf(name + '(', i + 1)) >= 0;) {
    if (i && /[\w.]/.test(sig[i - 1]) && name[0] !== ' ') continue;
    for (const arg of commas(inBraces(sig, i + name.length))) for (let k = arg.indexOf('{'); k >= 0; k = arg.indexOf('{', k + inBraces(arg, k).length + 1)) if (!/[[{:]\s*$/.test(arg.slice(0, k))) take(inBraces(arg, k));
  }
  for (const list of fn ? optionKeys(fn) : []) for (const k of list || []) out.add(k);
  for (const k of ownList(fn ? Function.prototype.toString.call(fn) : '')) out.add(k);
  return [...out];
}

export function audit() {
  const rows = [];
  for (const a of API) {
    if (!isCore(a.name) && !a.contract.changes) continue;
    // Members told in another entry's text (world.field in entity.field's) belong to the list as well.
    const more = [...a.sig.matchAll(/(?:^|\|)\s*(?:await )?([a-z]\w*\.\w+|[A-Z]\w+\.\w+)\(/g)].map(m => m[1]).filter(n => !callsOf(a).includes(n) && find(n) && a.contract.changes);
    for (const call of [...callsOf(a), ...more]) {
      const fn = find(call), src = fn && Function.prototype.toString.call(fn), file = (src && ownerOf(src)) || a.module || 'core';
      let text = src ? spread(src, file) : '';
      if (src) for (const f of handsTo(src, call.split('.')[0] === 'me' ? 'Player' : call.split('.')[0])) if (f !== fn) { const t = Function.prototype.toString.call(f); text += '\n' + spread(t, ownerOf(t), 1); }
      const direct = nativesIn(text), ops = opsIn(text), all = new Set(direct), opNatives = new Set();
      let memory = false, opReads = false;
      for (const o of ops) { const u = opUses(o); for (const n of u.natives) { all.add(n); opNatives.add(n); } memory ||= u.memory; opReads ||= u.readable; }
      const setters = [...all].filter(n => !isGetter(n)), reads = [...all].filter(isGetter);
      rows.push({ call, entry: a.name, area: areaOf(a.name), module: file, changes: a.contract.changes, found: !!src, ops: [...ops], opSays: [...ops].map(o => opSays.get(o)).filter(Boolean),
        setters: setters.map(n => n.name), reads: reads.map(n => n.name), candidates: Object.fromEntries(setters.map(n => [n.name, gettersFor(n)]).filter(x => x[1].length)),
        memory, opReads, saysVerified: /verified/.test(text), saysDispatched: /'dispatched'|"dispatched"/.test(text), returns: a.returns, options: optionsOf(call, a.sig, fn) });
    }
  }
  return rows;
}
const audited = audit();
if (arg('call')) { console.log(JSON.stringify(audited.filter(r => r.call === arg('call')), null, 1)); process.exit(0); }
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(audited, null, 1));
// ---- the decisions ---------------------------------------------------------------------------------------------
const { PAIRS, MEASURED = [], EXCEPTIONS = [], READ_ELSEWHERE = {}, checkOf, unitsOf } = await import('../../mcp/lang/modules/setters.mjs');
// The record of the runs. --record adds others (a lane's own, comma between them): of each check the latest run counts.
const { CORE_CHECKS } = await import('../lib/core-checks.mjs');
const proven = {};
for (const f of [path.join(ROOT, 'mcp', 'data', 'verified-1794606036.json'), ...(arg('record') ? arg('record').split(',') : [])]) for (const [k, c] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')).checks)) if (!proven[k] || c.at > proven[k].at) proven[k] = c;
// Judges one set of decisions on the rows found above and gives the exit code. The rows are the same for every set, and take
// nearly all of the time: --classes a,b,c judges several, which is how the test shows that a missing or false one is noticed.
function judge(DECISIONS) {
const rows = structuredClone(audited);
const changing = rows.filter((r, i) => (r.setters.length || r.changes) && rows.findIndex(x => x.call === r.call) === i);
for (const r of changing) r.options = [...new Set(rows.filter(x => x.call === r.call).flatMap(x => x.options))];
const wrong = [], unit = (call, o) => (o === '$' ? call : `${call} ${o}`), byCall = new Map(changing.map(r => [r.call, r])), decided = new Map();
for (const l of DECISIONS.trim().split('\n')) {
  const m = /^(.+?) \| ([GNAOR]) (.+?)(?: : (.+))?$/.exec(l);
  if (!m) { wrong.push(`not a decision: ${l}`); continue; }
  const [, calls, kind, options, reason] = m, list = options.split(' ');
  if (kind !== 'G' && !reason) wrong.push(`no reason: ${l}`);
  const used = new Set();
  for (let call of calls.replace(/ \/ /g, '/').split(' ').map(c => c.replace(/\//g, ' / '))) {
    let r = byCall.get(call);
    // + names a call whose entry does not say that it changes something, or that is told in another entry's text.
    if (!r && call[0] === '+') { call = call.slice(1); r = byCall.get(call); if (!r && (find(call) || API.some(a => a.name === call.split('.')[0]))) { r = rows.find(x => x.call === call) || { call, setters: [], reads: [], ops: [], options: [] }; r.options = [...new Set([...r.options, ...ownListOf(call)])]; changing.push(r); byCall.set(call, r); } }
    if (!r) { wrong.push(`no call that changes something: ${call}`); continue; }
    // * stands for every option the call has.
    for (const o of list.flatMap(x => (x === '*' ? [...r.options] : [x]))) {
      if (o !== '$' && !r.options.includes(o)) { if (o[0] !== '+') continue; if (!r.options.includes(o.slice(1))) r.options.push(o.slice(1)); }  // + names an option that no signature tells
      const name = o.replace(/^\+/, ''), u = unit(call, name); used.add(o); used.add('*');
      if (decided.has(u)) wrong.push(`decided twice: ${u}`);
      decided.set(u, { call, option: name, kind, reason });
    }
  }
  for (const o of list) if (o !== '*' && !used.has(o)) wrong.push(`no such option: ${calls.slice(0, 60)} ${o}`);
}
const units = changing.flatMap(r => ['$', ...r.options].map(o => unit(r.call, o)));
const unclassified = units.filter(u => !decided.has(u));
for (const u of new Set(units.filter((u, i) => units.indexOf(u) !== i))) wrong.push(`counted twice: ${u}`);
const rowFor = new Map(); for (const p of [...PAIRS, ...MEASURED]) for (const u of unitsOf(p)) if (!rowFor.has(u)) rowFor.set(u, p);
const nameOf = p => p.check ?? 'setters: ' + checkOf(p.area);
// A run counts for the check as it is written now: one of an older text says nothing about the rows added since.
const textNow = new Map(MODULES.flatMap(m => (m.checks || []).map(c => [`${m.name}: ${c.name}`, createHash('sha256').update(String(c.code ?? '')).digest('hex')])));
const runOf = p => { const c = proven[nameOf(p)]; return c && (!c.code || textNow.get(nameOf(p))?.startsWith(c.code)) ? c : undefined; };
const settings = [...decided].filter(([, d]) => d.kind === 'G').map(([u]) => u);
const noRow = settings.filter(u => !rowFor.has(u)), noPass = settings.filter(u => rowFor.has(u) && !runOf(rowFor.get(u))?.ok);
const stray = [...rowFor.keys()].filter(u => decided.get(u)?.kind !== 'G');

// The check that shows an action: it ran in the game and passed, and its code names the call, and the option inside it.
const WRITTEN = [...CORE_CHECKS.map(c => ({ name: c.name, code: String(c.code ?? '') })), ...MODULES.flatMap(m => (m.checks || []).map(c => ({ name: `${m.name}: ${c.name}`, code: String(c.code ?? '') })))];
const CHECKS = WRITTEN.filter(c => proven[c.name]?.ok && proven[c.name].where === 'game');
const uses = new Map();
const showsIt = ({ call, option }) => {
  const member = call.split('.').at(-1), whole = /^[A-Z]/.test(call) || call.startsWith('me.') ? `\\.${member}\\(` : `\\b${call.replace('.', '\\.')}\\(`;
  if (!uses.has(call)) uses.set(call, CHECKS.flatMap(c => { const ran = proven[c.name]; if (![...(ran.methods || []), ...(ran.invoked || [])].some(m => m === call || (call.startsWith('me.') && m.endsWith('.' + member)))) return []; return [{ name: c.name, args: [...c.code.matchAll(new RegExp(whole, 'g'))].map(m => inBraces(c.code, m.index + m[0].length - 1)) }]; }).filter(c => c.args.length));
  const found = uses.get(call).filter(c => option === '$' || c.args.some(a => new RegExp(`(?<![\\w.])${option}\\s*[:,}]`).test(a)));
  return found[0]?.name;
};

// ---- the page -------------------------------------------------------------------------------------------------
const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const code = s => (s ? '`' + s + '`' : '');
const day = c => (c ? `${c.ok ? 'passed' : 'FAILED'} ${String(c.at).slice(0, 10)}` : 'no run recorded');
const says = r => r.saysVerified && r.saysDispatched ? 'verified, or dispatched when it cannot read' : r.saysVerified || r.opReads ? 'verified when it reads as asked' : r.saysDispatched ? 'dispatched' : 'no state';
const few = (list, n = 4) => list.slice(0, n).map(code).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
// Read by the call that sets: a whole area is, and a row elsewhere whose getter is that very call.
const again = PAIRS.filter(p => /^asked again/.test(p.area) || new RegExp(`\\b${p.call.replace('.', '\\.')}\\b`, 'i').test(p.getter)).length;
const count = k => [...decided.values()].filter(d => d.kind === k).length;
const told = d => (d.option === '$' ? 'the call' : code(d.option));
const grouped = kind => { const out = new Map(); for (const d of decided.values()) if (d.kind === kind) { const k = `${d.call}|${d.reason}`; if (!out.has(k)) out.set(k, { call: d.call, reason: d.reason, list: [] }); out.get(k).list.push(d); } return [...out.values()]; };
const actions = grouped('A').map(g => ({ ...g, shown: g.list.map(d => [d, showsIt(d)]) }));
const unshown = actions.flatMap(g => g.shown.filter(([, c]) => !c).map(([d]) => unit(d.call, d.option)));
const works = changing.filter(r => ['$', ...r.options].some(o => decided.get(unit(r.call, o))?.kind !== 'R'));
const page = `# What is read back

Made by \`node tools/data/audit-setters.mjs\` from the language's own code, the decisions in \`tools/data/setter-classes.mjs\` and the rows of \`mcp/lang/modules/setters.mjs\`; do not edit it by hand.

The unit is one option of one call. ${changing.length} calls can change something in the game or belong to an entry that can; with their options they are ${units.length} units, and each has one class:

| Class | Units | What it means |
|---|---|---|
| setting with a getter | ${count('G')} | the game says the value back. ${settings.length - noRow.length} have a row below; ${noRow.length} have none |
| setting without a getter | ${count('N')} | nothing on this build says it back; what was looked for is told |
| action | ${count('A')} | something is done once or for a while, or this says how, how long and on whom; a check shows the effect |
| one-way | ${count('O')} | it cannot be undone |
| changes nothing | ${count('R')} | it reads, chooses, limits or waits |
${unclassified.length ? `| **without a class** | ${unclassified.length} | ${unclassified.map(code).join(', ')} |\n` : ''}
- ${PAIRS.length} rows measure the settings in the game. Each asks for an impossible value first (refused, nothing changed), sets the value, reads it from a later request than the one that set it, asks for the impossible value again, puts the old value back and reads that too. ${PAIRS.length - again} rows read by something else than the call that sets. ${MEASURED.length ? `${MEASURED.length} more is measured by a check of its own. ` : ''}The other ${again} are read by the same call, asked again without a value: weaker. Some calls share a row: one sets and another puts back (metaped.remove and equip), and the impossible value is then tried on one of them.
- ${noPass.length} of the settings with a getter lack a passing check on record.
- An action's check is the first one on record that passed in the game and passes that option to that call. It shows the call at work with the option, and is no proof that the option alone made the difference. ${unshown.length} of ${count('A')} have none: they are named below.

## Settings with a getter

"Check" is the last run on record (mcp/data/verified-1794606036.json${arg('record') ? ' and the records of the test lanes, which the next full run takes over' : ''}) of the check that runs the row, as it is written now.

| Call | Option | What it sets | Read by | Check |
|---|---|---|---|---|
${settings.map(u => { const d = decided.get(u), p = rowFor.get(u); return `| ${code(d.call)} | ${d.option === '$' ? '' : code(d.option)} | ${cell(p?.sets)} | ${cell(p?.getter ?? 'NO ROW')} | ${p ? `${cell(p.check ?? checkOf(p.area).split(':')[0])}: ${day(runOf(p))}` : ''} |`; }).join('\n')}

## Settings without a getter

| Call | Option | What was looked for |
|---|---|---|
${grouped('N').map(g => `| ${code(g.call)} | ${g.list.map(told).join(', ')} | ${cell(g.reason)} |`).join('\n')}

## One-way

| Call | Option | Why, and what is read | Check |
|---|---|---|---|
${grouped('O').map(g => `| ${code(g.call)} | ${g.list.map(told).join(', ')} | ${cell(g.reason)} | ${cell(showsIt(g.list.find(d => d.option === '$') ?? g.list[0]) ?? 'none on record')} |`).join('\n')}

## What was tried, and what the calls say

${EXCEPTIONS.map(e => `- **${e.what}** (${code(e.call)}). ${e.tried} ${e.says}`).join('\n') || 'None.'}

## Actions

| Call | Options | What it is | Shown by |
|---|---|---|---|
${actions.map(g => { const by = new Map(); for (const [d, c] of g.shown) if (c) by.set(c, [...(by.get(c) || []), d]); return `| ${code(g.call)} | ${g.list.map(told).join(', ')} | ${cell(g.reason)} | ${[...by].map(([c, ds]) => (by.size > 1 ? `${ds.map(told).join(', ')}: ` : '') + cell(c)).join('; ') || 'none on record'} |`; }).join('\n')}

No check on record passes these to their call: ${unshown.map(code).join(', ') || 'none'}.

## Changes nothing

${grouped('R').map(g => `- ${code(g.call)} (${g.list.map(told).join(', ')}): ${g.reason}`).join('\n')}

## What each call works with

Worked out from the code: what a call that changes something sets with, what it or its operation reads, and what it can answer. This is a map, not a measurement; the measurements are the rows above.

| Call | Sets with | Reads | It answers |
|---|---|---|---|
${works.map(r => `| ${code(r.call)} | ${few([...r.setters, ...(r.setters.length ? [] : r.ops)])} | ${READ_ELSEWHERE[r.call] ? cell(READ_ELSEWHERE[r.call]) : r.reads.length ? few(r.reads) : r.memory ? "the game's own records" : r.opReads ? 'its operation' : ''} | ${says(r)} |`).join('\n')}
`;
const file = path.join(ROOT, 'docs', 'readback.md'), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
console.log(`${changing.length} calls, ${units.length} units: ${count('G')} settings with a getter (${PAIRS.length} rows, ${again} by the same call), ${count('N')} without, ${count('A')} actions (${unshown.length} without a check), ${count('O')} one-way, ${count('R')} change nothing.`);
const inList = [...wrong, ...unclassified.map(u => `no class: ${u}`), ...noRow.map(u => `a setting with a getter and no row: ${u}`), ...stray.map(u => `a row for what is not called a setting: ${u}`)];
// --list looks at the list alone, without the runs and the page: tools/tests/setter-classes.test.mjs holds it to that.
if (arg('list')) { if (inList.length) console.log(inList.join('\n')); return inList.length ? 1 : 0; }
const faults = [...inList, ...noPass.map(u => `no passing check on record: ${u}`)];
if (faults.length) console.log(faults.join('\n'));
if (arg('check')) { if (old !== page) console.log('docs/readback.md is old: run node tools/data/audit-setters.mjs'); return old !== page || faults.length ? 1 : 0; }
fs.writeFileSync(file, page);
return 0;
}
const sets = arg('classes') ? arg('classes').split(',').map(f => pathToFileURL(path.resolve(f)).href) : ['./setter-classes.mjs'];
let worst = 0;
for (const [i, from] of sets.entries()) {
  const said = judge((await import(from)).DECISIONS);
  if (sets.length > 1) console.log(`-- set ${i + 1}: ${said}`);
  worst = Math.max(worst, said);
}
process.exit(worst);
