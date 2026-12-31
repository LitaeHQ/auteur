// Judges the recorded takes again, without a game, and counts how often the verdict agrees with how the scene was made.
//
//   node tools/bench/judge/score.mjs --part tune [--out build/judge/rec] [--ids a,b] [--why]
//   node tools/bench/judge/score.mjs --part test --eye     writes the questions for the eye: numbered pictures in a mixed
//                                                          order, without names, and questions.json; the answers go to eye.json
//   node tools/bench/judge/score.mjs --part test --count   with the answers of eye.json: the numbers, and nothing else
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { scenes as first, partOf as half } from './scenes.mjs';
import { fresh } from './fresh.mjs';
import { decodePng } from '../../../mcp/lang/modules/capture.mjs';
import { judged, verdictOf, eyePicture } from '../../../mcp/lang/judge/verdict.mjs';

const scenes = [...first, ...fresh], partOf = id => half(id) || 'fresh', held = ['test', 'fresh'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!isMainThread) {
  for (const { id, side, say, dir, picture } of workerData) {
    try {
      const T = read(path.join(dir, 'take.json')), t = performance.now(), x = judged(T, f => decodePng(fs.readFileSync(path.join(dir, f))), say), v = verdictOf(x, say), ms = Math.round(performance.now() - t); let pic = null;
      if (v.verdict === 'look' && picture) { const p = eyePicture(x, v.ask.items); fs.writeFileSync(picture, p.png); pic = picture; }
      parentPort.postMessage({ id, side, v, ms, pic, claims: x.results.map(r => ({ kind: r.kind, claim: r.claim, verdict: r.verdict, why: r.why, assumed: r.assumed, numbers: r.numbers })) });
    } catch (e) { parentPort.postMessage({ id, side, error: e.message }); }
  }
} else {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
  const out = path.resolve(root, arg('out', 'build/judge/rec')), part = arg('part', 'tune'), ids = arg('ids', '') ? String(arg('ids')).split(',') : null, eye = !!arg('eye', false), count = !!arg('count', false), why = !!arg('why', false);
  const mix = s => createHash('sha1').update('eye ' + s).digest('hex'), eyeDir = path.join(out, `eye-${part}`); if (eye) fs.mkdirSync(eyeDir, { recursive: true });
  const jobs = [], left = []; for (const s of scenes.filter(s => ids ? ids.includes(s.id) : part === 'all' || partOf(s.id) === part)) for (const side of ['right', 'wrong']) {
    const dir = path.join(out, s.id, side), made = fs.existsSync(path.join(out, s.id, 'made.json')) ? read(path.join(out, s.id, 'made.json')) : null, shows = made?.sides?.[side]?.shows;
    // A scene that did not come out as meant is no measurement of the judge. What the game says about the scene decides that, not the verdict.
    if (!made || !fs.existsSync(path.join(dir, 'take.json')) || (typeof shows === 'boolean' && shows !== (side === 'right')) || /^failed/.test(shows)) { left.push(`${s.id}/${side}: ${!made ? 'not made' : made.error || `shows ${shows}`}`); continue; }
    jobs.push({ id: s.id, side, say: s.say, dir, key: mix(s.id + side), picture: eye ? path.join(eyeDir, mix(s.id + side).slice(0, 8) + '.png') : null });
  }
  const n = Math.min(6, Math.max(1, availableParallelism() - 4), jobs.length), done = [];
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, bad) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: jobs.filter((_, q) => q % n === i) }); w.on('message', m => done.push(m)); w.on('error', bad); w.on('exit', ok); })));
  const answers = fs.existsSync(path.join(eyeDir, 'eye.json')) ? read(path.join(eyeDir, 'eye.json')) : {};
  if (eye) { const q = jobs.sort((a, b) => a.key < b.key ? -1 : 1).map(j => ({ j, d: done.find(d => d.id === j.id && d.side === j.side) })).filter(x => x.d?.pic).map(({ j, d }) => ({ picture: path.basename(d.pic), question: d.v.ask.question })); fs.writeFileSync(path.join(eyeDir, 'questions.json'), JSON.stringify(q, null, 1)); console.log(`${q.length} questions of ${jobs.length} takes in ${eyeDir}`); }
  const tally = { right: { right: 0, wrong: 0, look: 0 }, wrong: { right: 0, wrong: 0, look: 0 } }, plain = structuredClone(tally), rows = [], store = {};
  for (const d of done.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.side < b.side ? -1 : 1)) {
    if (d.error) { left.push(`${d.id}/${d.side}: ${d.error}`); continue; }
    let v = d.v.verdict; plain[d.side][v]++; const a = answers[mix(d.id + d.side).slice(0, 8) + '.png'];
    if (v === 'look' && a) { const got = d.v.ask.items.map(q => a[q.n]); v = got.some(x => x === 'no') || a.broken ? 'wrong' : got.every(x => x === 'yes') ? 'right' : 'look'; (store[d.id] ??= {})[d.side] = Object.fromEntries([...d.v.ask.items.map(q => [q.text, a[q.n]]), ...(a.broken ? [['broken', a.broken]] : [])]); }
    tally[d.side][v]++; rows.push({ ...d, after: v });
  }
  if (Object.keys(store).length) { const f = path.join(out, 'answers.json'), was = fs.existsSync(f) ? read(f) : {}; fs.writeFileSync(f, JSON.stringify({ ...was, ...store }, null, 1)); }
  if (!count && !(eye && held.includes(part))) for (const r of rows) if (why || r.after !== r.side) console.log(`${r.after === r.side ? 'ok  ' : r.after === 'look' ? 'ASK ' : 'BAD '}${r.id}/${r.side} -> ${r.v.verdict}${r.after !== r.v.verdict ? ' -> ' + r.after : ''} | ${r.v.wrong.map(w => `${w.what}: ${w.why}`).join(' ; ').slice(0, 330)}${r.v.ask ? ' ASK ' + r.v.ask.items.map(q => q.text).join(' / ') : ''}`);
  const wilson = (k, n) => { if (!n) return [0, 1]; const z = 1.96, p = k / n, m = (p + z * z / 2 / n) / (1 + z * z / n), h = z * Math.sqrt(p * (1 - p) / n + z * z / 4 / n / n) / (1 + z * z / n); return [Math.max(0, m - h), Math.min(1, m + h)]; }, pc = v => `${(100 * v).toFixed(1)} %`, line = (what, k, n) => console.log(`  ${what.padEnd(34)} ${k} of ${n} = ${pc(k / Math.max(1, n))} (95 % range ${wilson(k, n).map(pc).join(' to ')})`);
  if (!(eye && held.includes(part))) for (const [name, t] of [['by the measures alone', plain], ['with the answers of the eye', tally]]) { const N = Object.values(t.right).concat(Object.values(t.wrong)).reduce((a, b) => a + b, 0), W = Object.values(t.wrong).reduce((a, b) => a + b, 0), A = N - W; if (name.startsWith('with') && !Object.keys(answers).length) continue; console.log(name); line('decided rightly', t.right.right + t.wrong.wrong, N); line('wrong passed as right', t.wrong.right, W); line('right called wrong', t.right.wrong, A); line('left to look at', t.right.look + t.wrong.look, N); }
  const ms = rows.map(r => r.ms).sort((a, b) => a - b); console.log(`judging took ${ms[ms.length >> 1]} ms in the middle, ${ms.at(-1)} at most${left.length ? `; left out ${left.length}: ${left.join('; ')}` : ''}`);
}
