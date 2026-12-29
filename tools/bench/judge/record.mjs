// Builds the scenes of scenes.mjs in a running test game, right and wrong, asks vision.check about each and keeps the
// takes, so that they can be judged again without a game (score.mjs). Run in parts of about a minute:
//
//   node tools/bench/judge/record.mjs --part tune|test|fresh|all [--ids hat,floats] [--out build/judge/rec] [--per 4] [--again]
//        [--before <time>] makes those again that are older, [--budget <seconds>] stops in time, [--dry] builds them in the
//        simulator, without a picture or a verdict: whether the code of the scenes runs
//   node tools/bench/judge/record.mjs --repair --part test   builds the wrong ones again, runs the repairs the check
//                                                            names (with the answers of the eye from answers.json) and looks whether it is right now
//
// Of the held-back scenes it prints that a scene was made, and nothing of what was said about it.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scenes as first, partOf as half } from './scenes.mjs';
import { fresh } from './fresh.mjs';

const scenes = [...first, ...fresh], partOf = id => half(id) || 'fresh';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..'), arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
const out = path.resolve(root, arg('out', 'build/judge/rec')), part = arg('part', 'tune'), ids = arg('ids', '') ? String(arg('ids')).split(',') : null, per = Number(arg('per', 4)), again = !!arg('again', false), dry = !!arg('dry', false), before = arg('before', '') ? Date.parse(arg('before')) : 0, budget = Number(arg('budget', 1e6)), repair = !!arg('repair', false), file = repair ? 'repaired.json' : 'made.json';
fs.mkdirSync(out, { recursive: true });
const list = scenes.filter(s => ids ? ids.includes(s.id) : part === 'all' || partOf(s.id) === part).filter(s => again || !fs.existsSync(path.join(out, s.id, file)) || (before && fs.statSync(path.join(out, s.id, file)).mtimeMs < before));
const places = fs.existsSync(path.join(out, 'places.json')) ? fs.readFileSync(path.join(out, 'places.json'), 'utf8') : '{}', answers = repair && fs.existsSync(path.join(out, 'answers.json')) ? fs.readFileSync(path.join(out, 'answers.json'), 'utf8') : '{}';
const kit = fs.readFileSync(path.join(here, 'kit.js'), 'utf8'), src = ['scenes.mjs', 'fresh.mjs'].map(f => fs.readFileSync(path.join(here, f), 'utf8').replace(/^import .*$/gm, '').replace(/^export (?=const)/gm, '')).join('\n');
// Scenes at one place together: going there takes the time.
list.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
const t0 = Date.now(); let made = 0;
for (let i = 0; i < list.length; i += per) {
  // A turn with a test game is short: no new part is begun that would not end in it.
  if (i && Date.now() - t0 + 1.25 * (Date.now() - t0) / (i / per) > budget * 1000) break;
  if (i && !made) { console.log('nothing could be made: is the game gone?'); break; }
  const some = list.slice(i, i + per), code = `const PLACES = ${places}; const ANSWERS = ${answers}; const OUT = ${JSON.stringify(out.replace(/\\/g, '/'))}, IDS = ${JSON.stringify(some.map(s => s.id))}, REPAIR = ${repair}, DRY = ${dry};
${kit}
${src}
await world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0, seconds: 1800 }).catch(() => {}); const all = []; k.fresh.first = true;
for (const id of IDS) {
  const s = [...scenes, ...fresh].find(x => x.id === id), rec = { id, kind: s.kind, say: s.say, sides: {} }, t0 = Date.now(); all.push(rec);
  try {
    await k.tidy(); await k.go(s.at || "street"); await world.clear({ radius: 150, kinds: ["vehicles", "peds"] }).catch(() => {}); await k.fresh(); const c = await s.make(k);
    const look = async (side, name, act) => { const o = rec.sides[name] = {}; if (s.ok && !s.act) o.shows = await s.ok(k, c).catch(e => "failed: " + e.message); o.made = Object.keys(c);
      const v = DRY ? { verdict: '-', done: await act?.() ?? null } : await vision.check(s.say, { seconds: s.seconds || 0, attach: false, dir: OUT + "/" + id + "/" + name, ...(act ? { act } : {}) }); Object.assign(o, { check: v }); return v; };
    for (const side of REPAIR ? ["right", "wrong"] : ["right", "wrong"]) {
      await s[side](k, c); await sleep(700); if (REPAIR && side === "right") continue;
      let v = await look(side, REPAIR ? "again" : side, s.act ? () => s.act[side](k, c) : undefined);
      if (!REPAIR) continue;
      if (v.ask) { const known = ANSWERS[id]?.wrong || {}, said = {}; for (const q of v.ask.items) if (known[q.text]) said[q.n] = known[q.text]; else (rec.unknown ??= []).push(q.text); if (known.broken) said.broken = known.broken; v = await vision.answer(v, said); rec.answered = said; }
      rec.wrong = v.wrong; if (v.verdict !== "wrong") { rec.missed = true; continue; }
      const r = await vision.repair(v, { attach: false }); rec.did = r.did; rec.failed = r.failed; rec.after = r.verdict; await sleep(300); rec.shows = s.ok ? await s.ok(k, c).catch(e => "failed: " + e.message) : null;
    }
  } catch (e) { rec.error = e.message; }
  rec.ms = Date.now() - t0;
}
await k.tidy(); await world.population(null).catch(() => {}); return all;`;
  const f = path.join(out, `run-${process.pid}.js`), res = path.join(out, `run-${process.pid}.json`); fs.writeFileSync(f, code); fs.rmSync(res, { force: true });
  const r = spawnSync(process.execPath, [path.join(root, dry ? 'tools/sim-run.mjs' : 'tools/gta-run.mjs'), f, String((repair ? 60 : 35) * per + 30), '--out', res], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 27 });
  if (!fs.existsSync(res)) { console.log(some.map(s => s.id).join(','), 'FAILED', (r.stdout || '').split('\n').filter(l => /ERROR|still in/.test(l)).join(' ').slice(0, 600), (r.stderr || '').slice(0, 300)); continue; }
  for (const rec of JSON.parse(fs.readFileSync(res, 'utf8'))) {
    fs.mkdirSync(path.join(out, rec.id), { recursive: true }); if (rec.error) { console.log(rec.id.padEnd(12), 'ERROR ' + rec.error.slice(0, 160)); continue; }  // made again next time
    rec.logs = r.stdout.split('\n').filter(l => l.startsWith('log |')).slice(0, 60); fs.writeFileSync(path.join(out, rec.id, file), JSON.stringify(rec, null, 1)); made++;
    const show = partOf(rec.id) === 'tune', side = n => { const o = rec.sides[n]; return !o ? `${n}: -` : `${n}: shows ${o.shows ?? '?'}${show ? ` -> ${o.check?.verdict} ${o.check?.ms} ms ${(o.check?.wrong || []).map(w => w.what + ' (' + w.why.slice(0, 70) + ')').join('; ').slice(0, 260)}${o.check?.ask ? ' ASK ' + o.check.ask.items.map(q => q.text).join(' / ') : ''}` : o.check ? ' looked' : ' NOT LOOKED'}`; };
    console.log(rec.id.padEnd(12), rec.error ? 'ERROR ' + rec.error.slice(0, 300) : '', repair ? `did ${JSON.stringify(rec.did)} shows ${rec.shows} ${show ? rec.after?.verdict : ''}` : `${side('right')} | ${side('wrong')}`, `${rec.ms} ms`);
  }
}
console.log(`${made} of ${list.length} scenes in ${Math.round((Date.now() - t0) / 1000)} s`);
fs.rmSync(path.join(out, `run-${process.pid}.js`), { force: true }); fs.rmSync(path.join(out, `run-${process.pid}.json`), { force: true });
