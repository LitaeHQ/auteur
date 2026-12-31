// Whether a wrong value is refused, for every option and every argument of every call a script can make, and whether an
// option nobody reads is. The list of calls comes from the running language itself, not from the reference, so a call or an
// option without an entry shows here too. No game: a value is refused before anything is asked of it (mcp/lang/accepts.mjs).
//
//   node tools/check/check-options.mjs [words] [--all] [--planning] [--out file.json]
//
// Listed as BAD: a wrong value that is taken, a call without a signature, an option the signature gives no kind. Listed as
// "looked up": names (a model, a weapon) that only the call itself can know; check-errors.mjs gives those in the simulator.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// What no kind of value is right for, and what is wrong unless the option says it takes such a thing.
const FUNCTION = () => 1;
const WRONG = { 'NaN': [NaN, []], Infinity: [Infinity, []], 'a function': [FUNCTION, ['function']], 'an object of something else': [{ zzz: 1 }, ['object', 'any']], 'a list of something else': [[{ zzz: 1 }], ['list', 'any']], 'no word': ['', ['text', 'any', 'function']], 'a word': ['zzz nothing of the kind', ['text', 'name', 'thing', 'place', 'any']], 'true': [true, ['bool', 'any']], 'nothing (null)': [null, ['null', 'bool', 'any']] };

export async function measure({ words = '', planning = false } = {}) {
  process.env.AUTEUR_PIPE = `\\\\.\\pipe\\auteur-nobody-${process.pid}`;  // no game, whatever runs on this computer
  const { Engine } = await import('../../mcp/lang/engine.mjs'), { accept, takenBy } = await import('../../mcp/lang/accepts.mjs'), { isCore } = await import('../../mcp/lang/areas.mjs'), { shown } = await import('../../mcp/lang/mistakes.mjs');
  const engine = new Engine(); await engine.run('return 1');
  const rows = [], calls = [...engine.live].map(([k, fn]) => [k.replace(/^Player\./, 'me.'), fn]).filter(([k]) => isCore(k) !== planning && !k.includes('._') && !/^ext\./.test(k) &&  // ext.*: what a user defined
     k.toLowerCase().includes(words.toLowerCase()));
  const refused = (fn, key, args) => { try { accept(fn, key, args, { note() {}, shown, Err: Error }); return null; } catch (e) { return e.message; } };
  let options = 0;
  for (const [key, fn] of calls) {
    const taken = takenBy(key, fn), row = (at, how, bad, said) => rows.push({ call: key, at, how, bad, said });
    if (!taken.known) { row('', 'signature', 'no signature says how it is called'); continue; }
    const give = (i, v) => { const a = Array(i + 1).fill(undefined); a[i] = v; return a; };
    const tryAll = (at, kinds, put) => {
      if (!kinds) return row(at, 'kind', 'its signature does not say what it takes');
      options++;
      const flat = kinds.flatMap(k => (k.kind === 'list' && k.of ? [k] : [k])), names = new Set(flat.map(k => k.kind));
      for (const [how, [v, fits]] of Object.entries(WRONG)) {
        if ((fits.some(k => names.has(k)) || how === 'an object of something else' && kinds.some(k => k.of?.some(o => o.open))) && !(how === 'a list of something else' && !names.has('any') && kinds.some(k => k.kind === 'list' && k.of?.every(o => !['object', 'any', 'list'].includes(o.kind))))
          && !(how === 'an object of something else' && !names.has('any') && kinds.some(k => k.kind === 'object' && k.fields && !k.open))) { if (how === 'a word' && names.has('name')) row(at, how, null, 'looked up'); continue; }
        const said = refused(fn, key, put(v)); row(at, how, said === null ? `it takes ${how}` : /\n|undefined is|\[object/.test(said) ? 'the error cannot be read' : null, said);
      }
    };
    for (const [i, a] of taken.args.entries()) {
      if (a.object && !a.object.open) { const said = refused(fn, key, give(i, { zzzNoSuchOption: 1 })); row(`argument ${i + 1}`, 'an option it does not have', said === null ? 'it is dropped without a word' : null, said); }
      const inside = (o, path, put) => { for (const [name, kinds] of o.fields) { tryAll(path + name, kinds, v => put({ [name]: v })); for (const k of kinds ?? []) for (const n of k.fields ? [k] : (k.of ?? []).filter(x => x.fields)) inside(n, `${path}${name}${n === k ? '' : '[]'}.`, v => put({ [name]: n === k ? v : [v] })); } };
      if (a.object) inside(a.object, '', v => give(i, v));
      if (!a.object || a.kinds?.length > 1) { if (a.kinds) tryAll(a.name ?? `argument ${i + 1}`, a.kinds, v => give(i, v)); else row(a.name ?? `argument ${i + 1}`, 'kind', null, 'judged by the call itself'); }
    }
  }
  return { rows, calls: calls.length, options };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), flag = n => { const i = args.indexOf('--' + n); return i >= 0 && !!args.splice(i, 1); }, at = args.indexOf('--out'), out = at < 0 ? null : args.splice(at, 2)[1];
  const all = flag('all'), planning = flag('planning'), { rows, calls, options } = await measure({ words: args.join(' '), planning });
  const judged = rows.filter(r => r.said !== 'looked up' && r.said !== 'judged by the call itself'), bad = judged.filter(r => r.bad);
  for (const r of all ? rows : bad) console.log(`${r.bad ? 'BAD ' : 'good'}  ${r.call} ${r.at}: ${r.how}${r.bad ? `: ${r.bad}` : ''}${r.said ? `\n      ${r.said}` : ''}`);
  console.log(`\n${calls} calls, ${options} options and arguments: ${judged.length - bad.length} of ${judged.length} wrong values refused. ${rows.length - judged.length} are left to the call itself.`);
  if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  process.exit(bad.length ? 1 : 0);
}
