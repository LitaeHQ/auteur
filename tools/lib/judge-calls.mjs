// Loaded in front of a program that uses the language (node --import): the first time a script makes a call of a planning
// tool, the call is made again with each of its values wrong in turn, and what comes of it is written down. So a wrong value
// is tried in a description that is right in everything else, taken from an example, a check or a test that works.
//   AUTEUR_JUDGE=<folder for the answers>   AUTEUR_JUDGE_ONLY=<file with names of calls, one a line>   AUTEUR_JUDGE_PART=1/4
import { registerHooks } from 'node:module';
import { threadId } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.AUTEUR_JUDGE, only = process.env.AUTEUR_JUDGE_ONLY && new Set(fs.readFileSync(process.env.AUTEUR_JUDGE_ONLY, 'utf8').split(/\s+/)), [part, parts] = (process.env.AUTEUR_JUDGE_PART ?? '1/1').split('/').map(Number);
const mineIs = key => [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % parts === part - 1 && (!only || only.has(key));
const file = path.join(dir, `${process.pid}-${threadId}.jsonl`), LIMIT_MS = Number(process.env.AUTEUR_JUDGE_MS ?? 20000);
registerHooks({ load(url, context, next) {
  const r = next(url, context);
  if (!url.endsWith('/mcp/lang/accepts.mjs')) return r;
  return { ...r, source: String(r.source).replace('export function judged(', 'function judging(') + '\nexport const judged = (...a) => { globalThis[Symbol.for("auteur.judge")]?.((f, k, given, make, ctx) => judging(f, k, given, x => make(accept(f, k, x, ctx)), ctx), takenBy, isCore, ...a); return judging(...a); };\n' };
} });

const WRONG = { NaN: NaN, 'a function': () => 1, 'an object of something else': { zzz: 1 }, 'a list of something else': [{ zzz: 1 }], 'a word': 'zzz nothing', 'no word': '', true: true, null: null, 'a number': -987654.5 };
// What cannot be told from a right value without knowing the call: another number for a number, another word for a word.
const LIKE = { number: ['a number'], string: ['a word', 'no word'], boolean: ['true'], function: ['a function'], null: ['null'], undefined: ['a word', 'no word', 'true', 'null', 'a number', 'a list of something else'] };
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && (v.constructor === undefined || v.constructor?.name === 'Object');
const kindOf = v => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v);
const text = v => { try { return JSON.stringify(v, (k, x) => (typeof x === 'number' && !Number.isFinite(x) ? String(x) : x))?.slice(0, 400000) ?? String(v); } catch { return 'it cannot be written down'; } };
const put = (v, at, x) => { if (!at.length) return x; const c = Array.isArray(v) ? [...v] : { ...v }; c[at[0]] = put(v?.[at[0]], at.slice(1), x); return c; };
const FAULT = /problem|issue|invalid|refus|fail|warning|error|unsupported|incomplete|missing|blocked|gap|reject|unknown|unverified/gi, faults = s => (s.match(FAULT) ?? []).length;
const NOT_WELL = /"(?:state|status|verdict)":"(?!verified|ready|ok|planned|valid|pass|done|complete|solved|matched|good|feasible)|"(?:ok|ready|valid|pass|passed|accepted)":false/;
// What the answer says of itself first, before what it tells of its parts.
const top = s => s.slice(0, 600);
const seen = new Set(), running = globalThis[Symbol.for('auteur.judging')] = new Set();

async function tryAll(judging, takenBy, fn, key, args, make, ctx) {
  const rows = [], once = async a => {
    const notes = [];
    try { const r = judging(fn, key, a, make, { ...ctx, note: t => notes.push(t) }); const v = r instanceof Promise ? await Promise.race([r, new Promise((_, no) => setTimeout(no, 8000, Error('it did not end')).unref())]) : r; return { value: text(v), state: typeof v?.state === 'string' ? v.state : null, notes }; }
    catch (e) { return { error: String(e?.message ?? e), raw: (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError) && !String(e.message).startsWith(key.split('.')[0]) }; }
  };
  const right = await once(args);
  if (right.error !== undefined) return [{ key, got: 'not repeated', said: right.error.slice(0, 200) }];
  const steady = (await once(args)).value === right.value, spots = [], taken = takenBy(key, fn).args;
  const walk = (v, at) => {
    spots.push([at, v]);
    if (at.length > 4) return;
    if (plain(v)) for (const k of Object.keys(v).slice(0, 40)) walk(v[k], [...at, k]);
    else if (Array.isArray(v) && v.length && (plain(v[0]) || Array.isArray(v[0]))) walk(v[0], [...at, 0]);
  };
  args.forEach((a, i) => walk(a, [i]));
  taken.forEach((t, i) => { if (t.object && (plain(args[i]) || args[i] === undefined)) for (const o of t.object.fields.keys()) if (args[i]?.[o] === undefined) spots.push([[i, o], undefined]); });
  args.forEach((a, i) => { if (plain(a)) spots.push([[i, 'zzzNoSuchOption'], undefined, true]); });
  const end = Date.now() + LIMIT_MS;
  for (const [at, was, stranger] of spots) for (const [how, x] of Object.entries(WRONG)) {
    if (stranger ? how !== 'a number' : LIKE[kindOf(was)]?.includes(how)) continue;
    if (Date.now() > end) { rows.push({ key, at: at.join('.'), how, got: 'no time' }); return rows; }
    const r = await once(put(args, at, x)), name = String([...at].reverse().find(p => typeof p !== 'number') ?? '');
    const got = r.error !== undefined ? (r.raw ? 'a raw error' : 'refused') : r.notes.some(n => !right.notes.includes(n)) || faults(r.value) > faults(right.value) ? 'told' : r.state !== right.state || NOT_WELL.test(top(r.value)) && !NOT_WELL.test(top(right.value)) ? 'told' : !steady ? 'cannot be compared' : r.value === right.value ? (NOT_WELL.test(top(right.value)) ? 'refused already' : 'passed over') : 'taken';
    rows.push({ key, at: at.slice(at.length > 1 ? 1 : 0).join('.'), how: stranger ? 'an unknown option' : how, was: kindOf(was), got, ...(got === 'refused' ? { named: !name || r.error.toLowerCase().includes(name.toLowerCase()) } : {}), said: r.error?.slice(0, 260) ?? (got === 'taken' ? `${top(r.value).slice(0, 300)}\n      right: ${top(right.value).slice(0, 300)}` : '') });
  }
  return rows;
}
globalThis[Symbol.for('auteur.judge')] = (judging, takenBy, isCore, fn, key, args, make, ctx) => {
  if (isCore(key) || seen.has(key) || !args.length || !mineIs(key)) return;
  seen.add(key);
  const job = tryAll(judging, takenBy, fn, key, args, make, ctx).catch(e => [{ key, got: 'not repeated', said: String(e?.message ?? e) }]).then(rows => { fs.appendFileSync(file, rows.map(r => JSON.stringify(r) + '\n').join('')); running.delete(job); });
  running.add(job);
};
// Most tests hand a module's calls their work without the language around it. tools/lib/record-calls.mjs stands there.
globalThis[Symbol.for('auteur.called')] = (fn, self, args, name) => {
  if (seen.has(name) || !args.length || !mineIs(name)) return;
  seen.add(name);
  const job = (async () => {
    const at = p => import(new URL(`../../mcp/lang/${p}`, import.meta.url).href), [{ accept, judged, takenBy }, { shown }, { GtaError }] = await Promise.all([at('accepts.mjs'), at('mistakes.mjs'), at('engine.mjs')]);
    const ctx = { shown, Err: GtaError, note() {} };
    return tryAll(judged, takenBy, fn, name, args, a => Reflect.apply(fn, self, accept(fn, name, a, ctx)), ctx);
  })().catch(e => [{ key: name, got: 'not repeated', said: String(e?.message ?? e) }]).then(rows => { fs.appendFileSync(file, rows.map(r => JSON.stringify(r) + '\n').join('')); running.delete(job); });
  running.add(job);
};
