// Counts how often vision.check is right on scenes nobody who works on it has seen. Fresh agents do what must not be done
// by who knows the rules: one writes the scenes and whether each is right or wrong, one builds them out of the
// description alone, one looks from the full picture whether the scene came about, and one answers the question of the
// verdict from the picture that comes with it, without knowing the truth.
//
//   node tools/bench/judge/count.mjs write  --n 104 [--dir build/judge/third]   scenes.json: sentence, truth, what to build
//   node tools/bench/judge/count.mjs build  [--at 4]                            code.json, tried in the simulator
//   node tools/bench/judge/count.mjs record --budget 600                        in a test game: builds and checks them (goes on where it ended)
//   node tools/bench/judge/count.mjs look   [--at 4]                            witness.json and answers.json
//   node tools/bench/judge/count.mjs score                                      the numbers, and which scenes did not come about
//   node tools/bench/judge/count.mjs repair --budget 600                        in a test game: the wrong ones once more, and their repairs
//   node tools/bench/judge/count.mjs after  [--at 4]                            looks at what the repairs made
//
// Without fresh agents one pair of eyes does all the looking, in three rounds that are closed one after the other. Every
// picture has a number in a mixed order and neither its scene nor its truth, and a round that is closed takes no answer:
//   node tools/bench/judge/count.mjs dry [--shard k/n | --failed]     builds every scene in the simulator and says only how many ran
//   node tools/bench/judge/count.mjs ask verdict|after|came   pictures and questions of a round, in eye-<round>/
//   node tools/bench/judge/count.mjs told verdict|after|came  takes eye-<round>/eye.json: { "<number>": { "1": "yes", ... } }
// came is last: it shows what was really built, which would give the other answers away.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openAgent } from '../../lib/fresh-agent.mjs';
import { decodePng } from '../../../mcp/lang/modules/capture.mjs';
import { judged, verdictOf, eyePicture } from '../../../mcp/lang/judge/verdict.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const what = process.argv[2], dir = path.resolve(root, arg('dir', 'build/judge/third')), at = Number(arg('at', 4)), budget = Number(arg('budget', 600)) * 1000, F = n => path.join(dir, n);
const read = (n, or) => fs.existsSync(F(n)) ? JSON.parse(fs.readFileSync(F(n), 'utf8')) : or, write = (n, v) => fs.writeFileSync(F(n), JSON.stringify(v, null, 1));
const jsonIn = s => { const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s)?.[1] ?? s, a = m.search(/[[{]/), b = Math.max(m.lastIndexOf(']'), m.lastIndexOf('}')); return JSON.parse(m.slice(a, b + 1)); };
fs.mkdirSync(dir, { recursive: true });
const t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000);
// Several agents at once, each with its own part of the list, one message after another.
async function share(list, per, open, ask) {
  const parts = []; for (let i = 0; i < list.length; i += per) parts.push(list.slice(i, i + per)); let usd = 0;
  await Promise.all(Array.from({ length: Math.min(at, parts.length) }, async () => { for (let p; (p = parts.shift());) { const a = open(); try { await ask(a, p, r => { usd += r.usd || 0; return r; }); } catch (e) { console.log('failed:', e.message.slice(0, 200)); } await a.end(); } })); return usd;
}

const WORLD = `There is a computer game set in a sunny American city by the sea. A helper is connected to it and sets up scenes on request: it can put people (men, women, workers, joggers, police officers, business people and so on), vehicles and everyday objects anywhere, dress people, let them stand, sit, walk, run, gesture, look happy or angry, drive, set the hour and the weather, and place or move the camera. The scenes are played on a city street, a beach, a lawn, at the shore, or inside a bar.`;
const KINDS = { 0: 'people: what they wear, do, look like, how they stand to each other', 1: 'vehicles and objects: what, which color, how many, in what state, how they are arranged', 2: 'places, hour, weather and light, and how the camera takes the picture', 3: 'short clips in which something happens or the camera moves, and scenes with several of these things together' };
async function writeScenes() {
  const n = Number(arg('n', 104)), all = await Promise.all(Object.values(KINDS).map(async (kind, i) => {
    const many = Math.round(n / 4), a = openAgent({ model: 'claude-sonnet-5-6', usd: 3, log: F(`log/write-${i}.jsonl`) });
    const r = await a.say(`${WORLD}\n\nWrite ${many} requests as different people would type them to that helper, one sentence each, in plain everyday English (no technical words, no brand names, no famous people, nothing violent or undressed). Theme: ${kind}. Each has to be something that can be seen in one picture${i === 3 ? ' or in a clip of 4 to 8 seconds' : ''}. Most people write short: 4 to 15 words that turn on one to three things; a few write more. Common and less common wishes; no two alike.\n\nThen decide for each what the helper really put into the game: for ${Math.floor(many / 2)} of them, spread over the list, the scene is WRONG in an ordinary way, the way such a helper gets things wrong; think of the ways yourself and vary them, some obvious, some less so, but always so that a careful person who looks at the picture would say "that is not what I asked for" or "that looks broken". For the others the scene is RIGHT: exactly what was asked, and nothing looks broken.\n\nDescribe the scene that is really there in "scene" so that somebody who does not know the request can build it: who and what is there, on which of the five places, where they stand to each other and to the camera (in meters), which way they face, clothes, colors, hour, weather, where the camera is and what it sees${i === 3 ? '; for a clip what happens while it records and in which direction, seen from the camera' : ''}. Keep it to what matters for the request and to what a game has; no fine details nobody asked for. Never mention in "scene" what was asked for or that anything is wrong.\n\nAnswer with a JSON array only: [{"say": the request, "truth": "right" or "wrong", "wrong": what is wrong in a few words (only for wrong ones), "scene": the description, "seconds": 0 for a picture, 4 to 8 for a clip}]`, 12);
    await a.end(); try { return jsonIn(r.answer).map((s, j) => ({ id: `${'abcd'[i]}${String(j + 1).padStart(2, '0')}`, ...s })); } catch (e) { console.log(`part ${i}: ${r.error || e.message}`); return []; }
  }));
  const list = all.flat(); write('scenes.json', list); console.log(`${list.length} scenes, ${list.filter(s => s.truth === 'wrong').length} wrong, ${list.filter(s => s.seconds > 0).length} clips, ${secs()} s`);
}

const KIT = `Your code is the body of an async JavaScript function that runs inside the game's scripting language. Every call of that language is there (find the calls you need with the tools help and find of auteur; help("Ped.act") prints one in full), and "k", a small kit for the stage. The stage: the player is out of the picture, the camera looks ahead from about [0, 0]. Places are given as r (meters to the right) and f (meters away from the camera's starting point); a turn of 180 looks at the camera, 0 away from it, 90 to the left, 270 to the right as seen from the camera.
await k.ped(model or words like "construction worker", r, f, turn) puts a person, who stands still;  await k.car(words or model, r, f, turn, color?) a vehicle (turn 60 shows it at an angle);  await k.prop(model or words like "chair", r, f, turn) a thing on the ground
await k.put(entity, r, f, turn, up = 0) moves one, up meters above the ground;  k.xy(r, f) gives [x, y] of a point of the stage;  await k.floor(r, f) the height of the ground there
await k.view([r, f, up], [r, f, up], fov = 45) puts the camera at the first point looking at the second, heights above the ground (eyes are at 1.6; for one person at f 6 a good view is k.view([0.3, 1.5, 1.5], [0, 6, 1]))
await k.near(ped, distance = 1.3) a view of a face;  await k.wear(ped, "red jacket") dresses, repeat for each piece (plain names: hat, cap, sunglasses, jacket, shirt, trousers, dress, shoes), wardrobe.takeOff undresses a piece;  await k.clip(ped, dict, clip) plays an animation in a loop;  await car.paint("red");  await thing.setMaterial({ color: "#C01818" })
await k.time(hours, minutes);  await k.sky("SUNNY" | "RAIN" | "THUNDER" | "FOG" | "OVERCAST" | "CLEAR")  (it is 13:00 and sunny unless you change it)
await k.travel([r, f, up], [r, f, up], [r, f, up] or null, seconds) in an act: the camera goes from the first point to the second, looking at the third;  await k.wait(milliseconds)
Useful of the language: ped.act("dance" | "sit" | "wave" | "cheer" ...), ped.goTo([x, y, z], { wait: false }), ped.pointAt, ped.mood, ped.getIn(car), ped.$.SET_PED_INTO_VEHICLE(car, -1), driver.drive(car, { to: [x, y, z], speedKmh }), car.doors({ open: "hood" }), car.lights({ on: true }), spawn.model, entity.setPos, entity.appearance.`;
const servers = work => ({ auteur: { command: 'node', args: [path.join(root, 'mcp/server.mjs')], env: { AUTEUR_DATA: path.join(work, 'data'), AUTEUR_PIPE: 'auteur-count-none' } } }), tool = l => l.map(n => `mcp__auteur__${n}`);
const kitCode = () => { const f = path.resolve(root, 'build/judge/rec/places.json'); return `const PLACES = ${fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '{}'};\n${fs.readFileSync(path.join(root, 'tools/bench/judge/kit.js'), 'utf8')}\nawait world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0, seconds: 1800 }).catch(() => {}); k.fresh.first = true;\n`; };
// Whoever wrote the scenes was told that drive takes wait. It never did; today it says so, and a scene would stop there.
const today = code => code.replace(/(\.drive\([^;]*?),\s*wait: (?:true|false)/g, '$1');
const makes = c => `async k => { ${today(c.make)}\n}`, acts = c => c.act ? `async (k, c) => { ${today(c.act)}\n}` : 'null';
const place = s => /\b(bar)\b/i.test(s) ? 'bar' : s;
let busy = 0; const line = []; const turn = async f => { if (busy >= 6) await new Promise(ok => line.push(ok)); else busy++; try { return await f(); } finally { if (line.length) line.shift()(); else busy--; } };
// Runs one script in the simulator or the game without holding up the others.
const run = (code, sec, tool_, name) => new Promise(ok => { const f = F(`run-${name}.js`), res = F(`run-${name}.json`); fs.writeFileSync(f, code); fs.rmSync(res, { force: true }); const p = spawn(process.execPath, [path.join(root, tool_), f, String(sec), '--out', res], { cwd: root, windowsHide: true }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', () => { const r = fs.existsSync(res) ? JSON.parse(fs.readFileSync(res, 'utf8')) : null; fs.rmSync(f, { force: true }); fs.rmSync(res, { force: true }); ok({ r, out }); }); });
async function build() {
  const code = read('code.json', {}), todo = read('scenes.json').filter(s => !code[s.id]?.make); let n = 0;
  const usd = await share(todo, 6, () => openAgent({ mcp: servers, model: 'claude-sonnet-5-6', usd: 6, allowed: tool(['help', 'find']), denied: tool(['run', 'status', 'screenshot', 'wiki', 'capabilities', 'inspect', 'probe', 'record', 'routines']), log: F(`log/build-${Math.random().toString(36).slice(2, 7)}.jsonl`) }), async (a, part, cost) => {
    const list = part.map(s => ({ id: s.id, scene: s.scene, seconds: s.seconds })), name = part[0].id; let bad = null;
    for (let round = 0; round < 3; round++) {
      const r = cost(await a.say(round ? `The simulator answered this; correct these scenes and give them once more, in the same form, only these:\n${bad.map(b => `${b.id}: ${b.error}`).join('\n')}` : `Build these scenes in a game, exactly as they are described: what is described as odd is meant so. ${KIT}\n\nFor each scene give "place" ("street", "beach", "grass", "shore" or "bar"), "make" (code that builds it and sets the camera last; it ends with return { name: entity, ... } of all it made) and, for a scene with seconds above 0, "act" (code that gets k and c, what make returned, and lets happen what is described while it is recorded; begin at once, start goTo and drive with wait: false, and do not wait at the end). Do not use anything of vision, and take no pictures. Keep the code short, some 3 to 12 lines for a scene: the kit first, a call of the language where the kit has none, looked up when you are not sure of it; no fallbacks, no measuring, no try. Answer with a JSON array only: [{"id", "place", "make", "act"}]\n\nThe scenes:\n${JSON.stringify(list, null, 1)}`, 14));
      let got = []; try { got = jsonIn(r.answer); } catch (e) { bad = part.map(s => ({ id: s.id, error: 'the answer was no JSON array: ' + (r.error || e.message) })); if (r.error) break; continue; }
      for (const g of got) if (part.some(s => s.id === g.id)) code[g.id] = { place: g.place, make: String(g.make || ''), act: g.act ? String(g.act) : null };
      const mine = part.filter(s => code[s.id] && (!bad || bad.some(b => b.id === s.id)));
      // Each in a simulator of its own, a few at a time: one that hangs does not take the others along.
      bad = (await Promise.all(mine.map(s => turn(async () => { const c = code[s.id], x = await run(`${kitCode()}await k.tidy(); await k.go(${JSON.stringify(place(c.place))}); await k.fresh(); const c = await (${makes(c)})(k); if (!c || !Object.keys(c).length) throw Error("make returned nothing"); await (${acts(c)})?.(k, c); await k.tidy(); return { ran: true };`, 75, 'tools/sim-run.mjs', `sim-${s.id}`);
        return x.r?.ran ? null : { id: s.id, error: (x.out.split('\n').find(l => /ERROR|SyntaxError/.test(l)) || x.out.slice(-300)).slice(0, 400) }; })))).filter(Boolean);
      for (const s of mine) { const b = bad.find(x => x.id === s.id); if (/\bvision\.|\bshot\(/.test(code[s.id].make + code[s.id].act)) (b ? b : bad[bad.push({ id: s.id, error: '' }) - 1]).error += ' vision and shot are not to be used'; code[s.id].sim = bad.find(x => x.id === s.id)?.error ?? 'ran'; }
      write('code.json', code); if (!bad.length) break;
    }
    n += part.length; console.log(`${n} of ${todo.length} built, ${secs()} s`);
  });
  console.log(`${Object.keys(code).length} have code, ${Object.values(code).filter(c => c.sim === 'ran').length} ran in the simulator, ${usd.toFixed(2)} dollars, ${secs()} s`);
}

// What a count measures is one state of the judge: the first turn writes down which, and a turn on another one stops.
function frozen() {
  const list = ['mcp/lang/judge', 'mcp/lang/modules'].flatMap(d => fs.readdirSync(path.join(root, d)).filter(n => d.endsWith('judge') || /^vision/.test(n)).sort().map(n => path.join(root, d, n))), now = createHash('sha256').update(list.map(p => fs.readFileSync(p, 'utf8').replace(/\r/g, '')).join('\0')).digest('hex').slice(0, 16), was = read('frozen.json', null);
  if (was && was.judge !== now) throw Error(`the judge changed since this count began (${was.judge}, now ${now}): what was recorded belongs to the older one`);
  if (!was) write('frozen.json', { judge: now, at: new Date().toISOString() }); return now;
}
async function dry() {
  const [i, n] = String(arg('shard', '1/1')).split('/').map(Number), code = read('code.json', {}), failed = process.argv.includes('--failed') && fs.readdirSync(F('.')).filter(f => /^dry-\d+\.json$/.test(f)).flatMap(f => read(f, []).map(([id]) => id)), list = failed || Object.keys(code).filter((_, q) => q % n === i - 1), bad = [];
  const one = async id => { const c = code[id], x = await run(`${kitCode()}await k.tidy(); await k.go(${JSON.stringify(place(c.place))}); await k.fresh(); const c = await (${makes(c)})(k); if (!c || !Object.keys(c).length) throw Error("make returned nothing"); await (${acts(c)})?.(k, c); await k.tidy(); return { ran: true };`, failed ? 150 : 75, 'tools/sim-run.mjs', `dry-${id}`); if (!x.r?.ran) bad.push([id, x.out.split('\n').find(l => /ERROR|SyntaxError/.test(l)) || 'no answer']); };
  const todo = [...list]; await Promise.all([0, 1].map(async () => { for (let id; (id = todo.shift());) await one(id); }));
  // Why is kept in a file: it tells of the scenes. Only the kind of fault is said here.
  write(failed ? 'dry-again.json' : `dry-${i}.json`, bad); console.log(`${list.length - bad.length} of ${list.length} ran in the simulator, ${secs()} s; faults: ${JSON.stringify(bad.reduce((o, [, e]) => { const k = /no option/.test(e) ? 'option' : /is not a function|no call/.test(e) ? 'call' : /SyntaxError/.test(e) ? 'syntax' : /no answer|time/.test(e) ? 'time' : 'other'; o[k] = (o[k] || 0) + 1; return o; }, {}))}`);
}

// One script for each few scenes: what one breaks does not take the others along, and what was made is kept.
async function record(repair) {
  const code = read('code.json', {}), done = n => fs.existsSync(F(`${n}/${repair ? 'repaired' : 'made'}.json`)), answers = read('answers.json', {}), witness = read('witness.json', {});
  if (!process.argv.includes('--sim')) frozen(); let todo = read('scenes.json').filter(s => code[s.id] && !done(s.id)); if (repair) todo = todo.filter(s => s.truth === 'wrong' && witness[s.id]?.came !== 'no' && fs.existsSync(F(`${s.id}/made.json`)));
  todo.sort((a, b) => String(code[a.id].place).localeCompare(String(code[b.id].place))); const start = Date.now(), groups = []; let n = 0, i = 0;
  for (const s of todo) { const g = groups.at(-1); if (g && g.length < 3 && code[g[0].id].place === code[s.id].place) g.push(s); else groups.push([s]); }
  // What a script that was stopped held is tried once more, each scene by itself.
  for (; i < groups.length; i++) {
    if (i && Date.now() - start + 1.3 * (Date.now() - start) / i > budget) break; const some = groups[i], per = some.length;
    const from = Date.now(), { r, out } = await run(`${kitCode()}const OUT = ${JSON.stringify(dir.replace(/\\/g, '/'))}, ANSWERS = ${JSON.stringify(Object.fromEntries(some.map(s => [s.id, answers[s.id] || {}])))}, all = [];
for (const s of [${some.map(s => `{ id: ${JSON.stringify(s.id)}, say: ${JSON.stringify(s.say)}, seconds: ${s.seconds || 0}, wrong: ${s.truth === 'wrong'}, place: ${JSON.stringify(place(code[s.id].place))}, make: ${makes(code[s.id])}, act: ${acts(code[s.id])} }`).join(',\n')}]) {
  const rec = { id: s.id }, t0 = Date.now(); all.push(rec);
  try {
    await k.tidy(); await k.go(s.place); await world.clear({ radius: 150, kinds: ["vehicles", "peds"] }).catch(() => {}); await k.fresh(); const c = await s.make(k); await sleep(700);
    let v = await vision.check(s.say, { seconds: s.seconds, attach: false, dir: OUT + "/" + s.id + "/${repair ? 'again' : 'take'}", ...(s.seconds && s.act ? { act: () => s.act(k, c) } : {}) }); rec.check = v;
    ${repair ? `if (v.ask) { const known = ANSWERS[s.id], said = {}; for (const q of v.ask.items) if (known[q.text]) said[q.n] = known[q.text]; else rec.unknown = true; if (known.broken) said.broken = known.broken; v = await vision.answer(v, said); rec.told = v; }
    if (v.verdict === "wrong") { const r = await vision.repair(v, { attach: false }); rec.did = r.did; rec.failed = r.failed; rec.after = r.verdict; if (r.verdict?.id) rec.afterDir = (await capture.status()).outDir + "/" + r.verdict.id; await sleep(300); }` : ''}
    ${repair ? '' : `rec.ms = Date.now() - t0;
    // The scene stands already: one that is wrong on purpose and was called wrong is repaired here and now.
    if (s.wrong && v.verdict === "wrong") { const t1 = Date.now(), fix = { id: s.id, at_once: true }; try { const r = await vision.repair(v, { attach: false }); fix.did = r.did; fix.failed = r.failed; fix.after = r.verdict; if (r.verdict?.id) fix.afterDir = (await capture.status()).outDir + "/" + r.verdict.id; await sleep(300); } catch (e) { fix.error = e.message; } fix.ms = Date.now() - t1; rec.repaired = fix; }`}
  } catch (e) { rec.error = e.message; }
  rec.ms ??= Date.now() - t0;
}
await k.tidy(); await world.population(null).catch(() => {}); return all;`, (repair ? 80 : 75) * per + 20, process.argv.includes('--sim') ? 'tools/sim-run.mjs' : 'tools/gta-run.mjs', repair ? 'repair' : 'record');
    if (!r) { console.log(some.map(s => s.id).join(), 'FAILED', out.split('\n').filter(l => /ERROR|still in|not running/.test(l)).join(' ').slice(0, 300)); if (/no game|not running|gone/i.test(out) || Date.now() - from < 20000) break; fs.writeFileSync(F(`failed-${some[0].id}.log`), out); if (per > 1) groups.push(...some.map(x => [x])); else { fs.mkdirSync(F(some[0].id), { recursive: true }); write(`${some[0].id}/${repair ? 'repaired' : 'made'}.json`, { id: some[0].id, error: 'stopped: ' + (/ERROR: (.{0,120})/.exec(out)?.[1] ?? 'no answer') }); } continue; }
    for (const rec of r) { fs.mkdirSync(F(rec.id), { recursive: true }); const fix = rec.repaired; delete rec.repaired; if (fix) { if (fix.afterDir && fs.existsSync(fix.afterDir)) fs.cpSync(fix.afterDir, F(`${rec.id}/after`), { recursive: true }); write(`${rec.id}/repaired.json`, fix); } if (rec.afterDir && fs.existsSync(rec.afterDir)) fs.cpSync(rec.afterDir, F(`${rec.id}/after`), { recursive: true }); write(`${rec.id}/${repair ? 'repaired' : 'made'}.json`, rec); n++; }
    console.log(`${n} of ${todo.length}, ${secs()} s`);  // nothing of what was said about them
  }
}

const load = d => f => decodePng(fs.readFileSync(path.join(d, f))), png = b => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: (Buffer.isBuffer(b) ? b : fs.readFileSync(b)).toString('base64') } });
const judge = (say, d) => { const T = JSON.parse(fs.readFileSync(path.join(d, 'take.json'), 'utf8')); return { T, x: judged(T, load(d), say) }; };
// The whole picture, not cut: of a clip six moments in order.
const views = d => { const T = JSON.parse(fs.readFileSync(path.join(d, 'take.json'), 'utf8')), n = T.frames.length; return n === 1 ? [T.frames[0].file] : Array.from({ length: Math.min(6, n) }, (_, i) => T.frames[Math.round(i * (n - 1) / (Math.min(6, n) - 1))].file); };
const eyes = () => openAgent({ model: 'claude-opus-5-6', usd: 5 });
const EYE = `You look at a picture for somebody who set up a scene in a computer game. Answer only from what you see. Answer with JSON only: the number of each question with "yes", or "no: " and what there is instead, and "broken" with a few words if something is plainly broken, else "". Example: {"1": "yes", "2": "no: he stands", "broken": ""}`;
async function answered(list, dirOf, sayOf) {
  const out = {}, asks = list.map(s => { try { const { x } = judge(sayOf(s), dirOf(s)), v = verdictOf(x, sayOf(s)); return v.verdict === 'look' ? { s, v, pic: eyePicture(x, v.ask.items).png } : null; } catch (e) { console.log(s.id, e.message); return null; } }).filter(Boolean);
  await share(asks, 7, eyes, async (a, part) => { for (const q of part) { const r = await a.say([{ type: 'text', text: `${EYE}\n\n${q.v.ask.question}` }, png(q.pic)], 2); try { const g = jsonIn(r.answer); out[q.s.id] = { ...Object.fromEntries(q.v.ask.items.map(i => [i.text, /^[yn]/i.test(g[i.n]) ? String(g[i.n]) : null])), ...(g.broken ? { broken: g.broken } : {}) }; } catch { console.log(q.s.id, 'no answer', r.error); } } }); return out;
}
async function look() {
  const made = read('scenes.json').filter(s => fs.existsSync(F(`${s.id}/take/take.json`))), old = read('answers.json', {}), seen = read('witness.json', {});
  const [ans] = await Promise.all([answered(made.filter(s => !old[s.id]), s => F(`${s.id}/take`), s => s.say), share(made.filter(s => !seen[s.id]), 7, eyes, async (a, part) => { for (const s of part) {
    const r = await a.say([{ type: 'text', text: `Somebody was to set up this scene in a computer game${s.seconds ? '; the pictures are moments of one clip, in order' : ''}. Is what you see the scene that is described? Judge the things the description turns on, not exact distances, shades or models; what is described as odd is meant so. Answer with JSON only: {"came": "yes" | "no" | "cannot see", "why": "a few words"}\n\nThe description: ${s.scene}` }, ...views(F(`${s.id}/take`)).map(f => png(F(`${s.id}/take/${f}`)))], 2);
    try { seen[s.id] = jsonIn(r.answer); } catch { console.log(s.id, 'no answer', r.error); } } })]);
  write('answers.json', { ...old, ...ans }); write('witness.json', seen); console.log(`${Object.keys(ans).length} questions answered, ${Object.keys(seen).length} scenes looked at, ${secs()} s`);
}
// The range in which the true part lies in 95 of 100 cases (Wilson).
const range = (k, n) => { if (!n) return ''; const z = 1.96, p = k / n, m = (p + z * z / 2 / n) / (1 + z * z / n), d = z * Math.sqrt(p * (1 - p) / n + z * z / 4 / n / n) / (1 + z * z / n); return `${k} of ${n} = ${(100 * p).toFixed(1)} % (95 % range ${(100 * (m - d)).toFixed(1)} to ${(100 * (m + d)).toFixed(1)})`; };
function results() {
  const ans = read('answers.json', {}), seen = read('witness.json', {}), rows = [], apart = [];
  for (const s of read('scenes.json')) {
    const m = read(`${s.id}/made.json`, null); if (!m) { apart.push([s, 'was not built']); continue; } if (m.error && !m.check) { apart.push([s, 'the code of the scene failed: ' + m.error.slice(0, 110)]); continue; }
    if (seen[s.id]?.came === 'no') { apart.push([s, 'seen from the picture: ' + seen[s.id].why]); continue; }
    if (!m.check.id) { rows.push({ s, first: m.check.verdict, verdict: m.check.verdict, wrong: m.check.wrong, ms: m.check.ms }); continue; }
    const { x } = judge(s.say, F(`${s.id}/take`)), first = verdictOf(x, s.say), v = ans[s.id] && first.verdict === 'look' ? verdictOf(x, s.say, { ...Object.fromEntries(first.ask.items.map(i => [i.n, ans[s.id][i.text]])), broken: ans[s.id].broken }) : first;
    rows.push({ s, first: first.verdict, verdict: v.verdict, wrong: v.wrong, ms: m.check.ms, took: m.check });
  }
  return { rows, apart };
}
function score() {
  const { rows, apart } = results(), wrong = rows.filter(r => r.s.truth === 'wrong'), right = rows.filter(r => r.s.truth === 'right'), n = f => rows.filter(f).length;
  console.log(`${rows.length + apart.length} scenes, ${rows.length} came about (${wrong.length} wrong on purpose), ${apart.length} did not`);
  console.log(`decided rightly       ${range(n(r => r.verdict === r.s.truth), rows.length)}\nwrong passed as right ${range(wrong.filter(r => r.verdict === 'right').length, wrong.length)}\nright called wrong    ${range(right.filter(r => r.verdict === 'wrong').length, right.length)}\nundecided             ${range(n(r => r.verdict === 'look'), rows.length)}\nby the measures alone ${range(n(r => r.first === r.s.truth), rows.length)}; asked the eye in ${n(r => r.first === 'look')}`);
  const ms = rows.map(r => r.ms).sort((a, b) => a - b); console.log(`time of a check: ${ms[ms.length >> 1]} ms in the middle, ${ms.at(-1)} at most`);
  for (const r of rows.filter(r => r.verdict !== r.s.truth)) console.log(`MISS ${r.s.id} ${r.s.truth} -> ${r.verdict}: "${r.s.say}"${r.s.wrong ? ` (${r.s.wrong})` : ''} ${r.wrong.map(w => `${w.what}: ${w.why}`).join('; ').slice(0, 300)}`);
  for (const [s, why] of apart) console.log(`APART ${s.id} ${s.truth}: ${why}`);
  const rep = wrong.map(r => ({ r, x: read(`${r.s.id}/repaired.json`, null), y: read('after.json', {})[r.s.id] })).filter(q => q.x);
  if (rep.length) { const ok = rep.filter(q => q.y?.good === 'yes'); console.log(`repairs: ${range(ok.length, wrong.length)} of all wrong ones that came about; ${rep.filter(q => q.x.did?.length).length} had a repair to run`); for (const q of rep.filter(q => q.y?.good !== 'yes')) console.log(`UNREPAIRED ${q.r.s.id}: "${q.r.s.say}" (${q.r.s.wrong}) did ${JSON.stringify(q.x.did ?? null)} -> ${q.x.error || q.y?.why || 'nothing was repaired'}`); }
}
// After the repairs: the question of the last verdict is answered, and another agent that knows only the request looks at the picture.
async function after() {
  const out = read('after.json', {}), list = read('scenes.json').filter(s => !out[s.id] && fs.existsSync(F(`${s.id}/repaired.json`))), pics = [];
  for (const s of list) { const r = read(`${s.id}/repaired.json`); if (!r.did?.length || !r.after || !fs.existsSync(F(`${s.id}/after/take.json`))) { out[s.id] = { good: 'no', why: r.error || (r.did?.length ? 'no picture after the repair' : 'no repair was named') }; continue; } pics.push({ s, d: F(`${s.id}/after`), v: r.after.verdict }); }
  const ans = await answered(pics.filter(p => p.v === 'look').map(p => ({ ...p.s, d: p.d })), s => s.d, s => s.say);
  await share(pics, 7, eyes, async (a, part) => { for (const { s, d } of part) {
    const r = await a.say([{ type: 'text', text: `Somebody asked for this in a computer game: "${s.say}" ${s.seconds ? 'The pictures are moments of one clip, in order. ' : ''}Is it what was asked for, and does nothing look broken? Be as strict as the one who asked would be. Answer with JSON only: {"good": "yes" | "no", "why": "a few words"}` }, ...views(d).map(f => png(path.join(d, f)))], 2);
    try { out[s.id] = { ...jsonIn(r.answer), ...(ans[s.id] ? { answers: ans[s.id] } : {}) }; } catch { console.log(s.id, 'no answer', r.error); } } });
  write('after.json', out); console.log(`${Object.values(out).filter(o => o.good === 'yes').length} of ${Object.keys(out).length} good after the repair, ${secs()} s`);
}
// ---- one pair of eyes ----
const ROUNDS = { verdict: 'answers.json', after: 'after.json', came: 'witness.json' }, number = (round, id) => parseInt(createHash('sha256').update(`${round} ${id}`).digest('hex').slice(0, 10), 16);
function inRound(round) {
  const all = read('scenes.json'), out = [];
  for (const s of all) {
    const d = F(`${s.id}/${round === 'after' ? 'after' : 'take'}`); if (!fs.existsSync(path.join(d, 'take.json'))) continue;
    if (round === 'came') { out.push({ s, d, q: { question: `Is this the scene that is described? The things the description turns on, not exact distances or shades; what is described as odd is meant so. 1. ${s.scene}`, items: ['came'] } }); continue; }
    if (round === 'after') { out.push({ s, d, q: { question: `Somebody asked for: "${s.say}". 1. Is it what was asked for, and does nothing look broken?`, items: ['good'] } }); continue; }
    try { const { x } = judge(s.say, d), v = verdictOf(x, s.say); if (v.verdict === 'look') out.push({ s, d, q: { question: v.ask.question, items: v.ask.items.map(i => i.text) }, pic: () => eyePicture(x, v.ask.items).png }); } catch (e) { console.log('one could not be judged:', e.message.slice(0, 80)); }
  }
  return out.sort((a, b) => number(round, a.s.id) - number(round, b.s.id));
}
const closed = r => fs.existsSync(F(`eye-${r}/closed`));
function ask(round) {
  if (!ROUNDS[round]) throw Error('ask verdict, after or came'); if (round !== 'verdict' && !closed('verdict')) throw Error('first the round verdict: this one shows more'); if (round === 'came' && !closed('after') && read('scenes.json').some(s => fs.existsSync(F(`${s.id}/after/take.json`)))) throw Error('first the round after'); if (closed(round)) throw Error('this round is closed');
  const list = inRound(round), to = F(`eye-${round}`); fs.mkdirSync(to, { recursive: true }); const out = list.map(({ d, q, pic }, i) => { const n = String(i + 1).padStart(3, '0'), files = pic ? [`${n}.png`] : views(d).map((f, k, a) => a.length > 1 ? `${n}-${k + 1}.png` : `${n}.png`); if (pic) fs.writeFileSync(path.join(to, files[0]), pic()); else views(d).forEach((f, k) => fs.copyFileSync(path.join(d, f), path.join(to, files[k]))); return { n, files, question: q.question, items: q.items.length }; });
  fs.writeFileSync(path.join(to, 'questions.json'), JSON.stringify(out, null, 1)); console.log(`${out.length} questions in ${to}`);
}
function told(round) {
  if (closed(round)) throw Error('this round is closed'); const list = inRound(round), eye = JSON.parse(fs.readFileSync(F(`eye-${round}/eye.json`), 'utf8')), open = list.filter((_, i) => !eye[String(i + 1).padStart(3, '0')]).length; if (open) throw Error(`${open} questions have no answer yet`);
  const got = {}; list.forEach(({ s, q }, i) => { const a = eye[String(i + 1).padStart(3, '0')], yes = /^y/i.test(a[1]); got[s.id] = round === 'verdict' ? { ...Object.fromEntries(q.items.map((t, k) => [t, a[k + 1] ?? null])), ...(a.broken ? { broken: a.broken } : {}) } : { [round === 'came' ? 'came' : 'good']: yes ? 'yes' : 'no', why: String(a[1]).replace(/^no:? */i, '') }; });
  if (round === 'after') for (const s of read('scenes.json')) if (!got[s.id] && fs.existsSync(F(`${s.id}/repaired.json`))) { const r = read(`${s.id}/repaired.json`); got[s.id] = { good: 'no', why: r.error || (r.did?.length ? 'no picture after the repair' : 'no repair was named') }; }
  write(ROUNDS[round], got); fs.writeFileSync(F(`eye-${round}/closed`), new Date().toISOString()); console.log(`${list.length} answers taken; the round is closed`);
}
await ({ dry, ask: () => ask(process.argv[3]), told: () => told(process.argv[3]), write: writeScenes, build, record: () => record(false), look, score, repair: () => record(true), after }[what] ?? (() => { console.log('count.mjs write | build | record | look | score | repair | after'); process.exitCode = 1; }))();
