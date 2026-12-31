// Names only the call itself can know (a model, a clip, a weapon, a shader): does it say so when there is no such name, and
// which ones come nearest? Every example of the everyday calls is played in the simulator, and while it runs each call it
// makes is made again with each of its names wrong: one that is nothing at all, and the right one with a letter missing.
//   node tools/check/check-names.mjs [words] [--checks] [--at-once 3] [--list what] [--out file.json]
// --checks: the checks of the modules that run in the simulator are played too, and reach calls that no example makes.
// Build first: addon\build.bat, then tools\sim\build.bat.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(import.meta.url), root = path.join(path.dirname(here), '..', '..'), url = p => pathToFileURL(path.join(root, p)).href;
const argv = process.argv.slice(2), value = (n, or) => { const i = argv.indexOf('--' + n); return i < 0 ? or : argv.splice(i, 2)[1]; };
// What the game itself refuses, or answers with a word of its own, and the simulator takes: a check in the game shows it.
const IN_GAME = /^(?:Ped|Group|me)\.(?:walkStyle|mood)$|^world\.lookValue$|^anim\.layer$/;
// Described in words of one's own, and the answer names what was taken.
const IN_WORDS = /^(?:spawn\.models|sound\.play)$/, OWN = /^(?:Entity\.tag|game\.routes)$/;
const NOTHING = 'zzqx nothing';
// What the caller chooses: a name to give, a text to show, a file to write, a word to search for.
const FREE = /^(?:timeline|question|name|as|out|save|dir|folder|file|tag|tags|title|text|note|label|query|q|say|words|summary|sentence|description|location|start|setup|key|goal|choices|goalOrName|exe|path|token|picture|lines|spec|e|label|valueOrFn|preferences|version|crashLog|files|value)$/;

if (argv[0] === '--worker') {
  const [, part, parts, words, file, checks] = argv, seen = new Set(), rows = [];
  const base = path.join(root, 'build', 'sim'), slot = process.env.AUTEUR_SLOT = `names-${process.pid}`, dir = path.join(root, 'build', 'sim-' + slot);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  registerHooks({ load(u, context, next) {
    const r = next(u, context);
    // What a call says in the script's log counts as said.
    if (u.endsWith('/mcp/lang/engine.mjs')) return { ...r, source: String(r.source).replace('const log = (...values) => {', 'const log = (...values) => { globalThis.heardNames?.(values.join(" "));') };
    if (!u.endsWith('/mcp/lang/accepts.mjs')) return r;
    return { ...r, source: String(r.source).replace('export function judged(', 'function judging(') + '\nexport const judged = (...a) => globalThis.tryNames(accept, takenBy, isCore, judging, ...a);\n' };
  } });
  const put = (v, at, x) => { if (!at.length) return x; const c = Array.isArray(v) ? [...v] : { ...v }; c[at[0]] = put(v?.[at[0]], at.slice(1), x); return c; };
  const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && (v.constructor === undefined || v.constructor?.name === 'Object');
  const text = v => { try { return JSON.stringify(v)?.slice(0, 20000) ?? 'nothing'; } catch { return 'it cannot be written down'; } };
  const typo = s => (/^[\w@ .-]{5,}$/.test(s) ? s.slice(0, Math.floor(s.length / 2)) + s.slice(Math.floor(s.length / 2) + 1) : null);
  const mayBe = kinds => !kinds || kinds.some(k => k.kind === 'name' || k.kind === 'list' && k.of?.some(o => o.kind === 'name'));
  globalThis.tryNames = (accept, takenBy, isCore, judging, fn, key, args, make, ctx) => {
    const made = judging(fn, key, args, make, ctx);
    if (OWN.test(key) || !isCore(key) || seen.has(key) || !args.length || /^native\.|^(?:log|sleep|check|expect)$/.test(key)) return made;
    seen.add(key);
    const spots = [], taken = takenBy(key, fn).args;
    taken.forEach((t, i) => {
      const a = args[i], own = t.kinds?.filter(k => k.kind !== 'object') ?? null;
      if (typeof a === 'string' && mayBe(own) && !FREE.test(t.name ?? '')) spots.push([[i], a]);
      if (Array.isArray(a) && typeof a[0] === 'string' && mayBe(own) && !FREE.test(t.name ?? '')) spots.push([[i, 0], a[0]]);
      if (t.object && (plain(a) || a === undefined && i <= args.length)) for (const [n, kinds] of t.object.fields) if (!FREE.test(n) && mayBe(kinds)) spots.push([[i, n], typeof a?.[n] === 'string' ? a[n] : undefined]);
    });
    const one = async (at, wrong, right) => {
      const notes = []; globalThis.heardNames = t => notes.push(t);
      const row = { key, at: at.filter(p => typeof p === 'string').join('.') || `argument ${at[0] + 1}`, wrong, right };
      try {
        const given = accept(fn, key, put(args, at, wrong), { ...ctx, note: t => notes.push(t) });
        const r = await Promise.race([Promise.resolve(judging(fn, key, given, make, ctx)), new Promise((_, no) => setTimeout(no, key === 'Ped.say' ? 25000 : 6000, Error('it did not end in 6 s')))]), said = text(r) + notes.join(' ');
        rows.push({ ...row, got: /"(?:state|result)":"(?:failed|refused|partial|unsupported|invalid|unknown|blocked|not[ _-]\w+)|"(?:ok|supported|found|available|ofThisKit)":false|"(?:reason|why|note)":"/.test(said) || said.includes(wrong.slice(0, 8)) && /no |not |unknown/i.test(said) || notes.length || right && wrong !== NOTHING && said.includes(right) ? 'told' : IN_WORDS.test(key) && wrong !== NOTHING ? 'found by its words' : IN_GAME.test(key) ? 'only the game knows' : /^(?:\[\]|null|nothing|false|0|\{\})$/.test(said) ? 'nothing found' : 'taken', said: said.slice(0, 260) });
      } catch (e) { const said = String(e?.message ?? e); rows.push({ ...row, got: /did not end in/.test(said) ? notes.length ? 'told' : IN_GAME.test(key) ? 'only the game knows' : 'taken' : e instanceof TypeError || e instanceof ReferenceError ? 'a raw error' : 'refused', nearest: !!right && wrong !== NOTHING && said.toLowerCase().includes(right.toLowerCase()), said: said.slice(0, 360) }); }
    };
    const all = async () => { for (const [at, right] of spots) { await one(at, NOTHING, right); const near = right && typo(right); if (near) await one(at, near, right); } };
    if (!(made instanceof Promise)) { late.push(all()); return made; }
    return made.then(async v => { await all(); return v; });
  };
  const late = [];
  const { startSim } = await import(url('tools/sim/session.mjs')), sim = await startSim(), { Engine } = await import(url('mcp/lang/engine.mjs')), { API } = await import(url('mcp/lang/api.mjs')), { isCore } = await import(url('mcp/lang/areas.mjs'));
  process.on('unhandledRejection', () => {});
  const engine = new Engine(), { MODULES } = await import(url('mcp/lang/modules.mjs'));
  const examples = [...API.filter(a => a.example && !a.dynamic && isCore(a.name) && a.name.toLowerCase().includes(words.toLowerCase())), ...(checks ? MODULES.flatMap(m => m.checks).filter(c => !c.in || /sim/.test(String(c.in))).map(c => ({ example: c.code })) : [])].filter((_, i) => i % parts === part - 1);
  for (const a of examples) { await engine.run(a.example, { timeoutMs: 60000 }).catch(() => {}); await Promise.all(late.splice(0)); fs.writeFileSync(file, JSON.stringify(rows)); }
  await sim.stop();
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* it is still ending */ }
  process.exit(0);
}

const checks = argv.includes('--checks') && argv.splice(argv.indexOf('--checks'), 1), n = Number(value('at-once', 3)), list = value('list'), out = value('out'), t0 = Date.now(), files = Array.from({ length: n }, (_, i) => path.join(root, 'build', `names-${process.pid}-${i}.json`));
await Promise.all(files.map((f, i) => new Promise(done => spawn(process.execPath, [here, '--worker', i + 1, n, argv.join(' '), f, ...(checks ? ['checks'] : [])], { cwd: root, windowsHide: true, stdio: 'ignore' }).on('close', done))));
const once = new Map();
for (const f of files) { if (fs.existsSync(f)) for (const r of JSON.parse(fs.readFileSync(f, 'utf8'))) once.set(`${r.key} ${r.at} ${r.wrong === NOTHING}`, r); fs.rmSync(f, { force: true }); }
const rows = [...once.values()], count = {}; for (const r of rows) count[r.got] = (count[r.got] ?? 0) + 1;
for (const r of rows.filter(r => (list ? r.got === list : ['taken', 'a raw error'].includes(r.got)))) console.log(`${r.got}  ${r.key} ${r.at}: ${JSON.stringify(r.wrong)}${r.right ? ` for ${JSON.stringify(r.right)}` : ''}\n      ${r.said}`);
const near = rows.filter(r => r.wrong !== NOTHING && r.got === 'refused');
console.log(`\n${rows.length} wrong names in ${new Set(rows.map(r => r.key)).size} calls: ${Object.entries(count).map(([k, c]) => `${c} ${k}`).join(', ')}. Of ${near.length} misspelt names that were refused, ${near.filter(r => r.nearest).length} errors name the right one. ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
if (out) fs.writeFileSync(out, JSON.stringify(rows));
process.exit(rows.some(r => ['taken', 'a raw error'].includes(r.got)) ? 1 : 0);
