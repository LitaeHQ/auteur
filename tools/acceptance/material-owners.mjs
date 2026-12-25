// Who may take a colour back: two clients connected at the same time, each a session of its own.
//   node tools/acceptance/material-owners.mjs [--sim [--asi=file]]
// 1. A restore on a thing that is gone is refused and changes nothing: not the asker's colours and not those of the other
//    client. A restore that names nothing is refused too. The control is the same restore on a thing that is there.
// 2. A colour belongs to the client that set it last. The first one colours four things, the second colours them again,
//    and the first leaves: the second one's colour must stand on all of them. Then the second leaves: what Auteur made
//    keeps its colour, what belongs to the game and what was changed for a whole model get their own look back.
//    The controls are a thing only the first one coloured, and one on which each of the two changed another value.
// --sim runs it in a simulator of its own (a copy of build/sim); --asi takes another addon there, such as one from before
// a repair, to see that this fails on it. Exits 0 when all of it held.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let sim = null;
if (process.argv.includes('--sim')) {
  const slot = 'owners-' + process.pid, from = path.join(root, 'build/sim'), to = path.join(root, 'build/sim-' + slot);
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(from, f), path.join(to, f));
  const asi = process.argv.find(x => x.startsWith('--asi='))?.slice(6);
  if (asi) fs.copyFileSync(path.resolve(asi), path.join(to, 'Auteur.asi'));
  process.env.AUTEUR_SLOT = slot;
  sim = await (await import('../sim/session.mjs')).startSim();
}
const { LanguageHost } = await import('../../mcp/lang/host.mjs'), { Bridge } = await import('../../mcp/bridge.mjs');

const COMMON = `
const look = async e => (await e.materials()).shaders.map(s => (s.textures || []).map(t => t.texObj).join() + '|' + (s.params || []).map(p => JSON.stringify(p.value)).join()).join(';');
const count = async () => { const o = await materials.overrides(); return [o.count, o.clonedInstances, (o.overrides || []).length].flat().filter(x => typeof x === 'number').join('/'); };
const looks = async o => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, h]) => [k, await look(await entity(h))])));
`;
const client = () => {
  const host = new LanguageHost();
  return {
    async run(code, data) { const r = await host.run(`${COMMON}\nconst IN = ${JSON.stringify(data ?? null)};\n${code}`, { timeoutMs: 60000 }); if (!r.ok) throw Error(r.error); return r.value; },
    async leave() { const w = host.worker; host.worker = null; await w?.terminate(); await new Promise(res => setTimeout(res, 1500)); },
  };
};
let failed = 0;
const expect = (label, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${got === undefined ? '' : '  ' + JSON.stringify(got)}`); };

const first = client(), second = client(), watcher = client(), raw = new Bridge();
let made = null;
try {
  await raw.connect();
  made = await first.run(`const p = await me.pos(), out = {}; let i = 0;
for (const [k, m] of [['spawned', 'prop_am_con_crate_01a'], ['placed', 'prop_am_con_crate_01a'], ['alone', 'prop_am_con_crate_01a'], ['both', 'ds_13_bglass02'], ['model', 'mint_am_junction_box'], ['gone', 'prop_am_con_crate_01a']]) {
  const e = await spawn.model(m, { at: [p[0] + 3 + 3 * i++, p[1] + 6, p[2]] }); await e.freeze(true); out[k] = e.handle; }
return out;`);
  // The game has no thing of its own in every place this runs; one that Auteur has let go of counts as the game's.
  for (const k of ['placed', 'alone', 'both']) await raw.request('entity.release', { entity: made[k] });
  const plain = await watcher.run('return await looks(IN)', made);

  // 1. Gone means nothing, never everything.
  await first.run(`await (await entity(IN.alone)).setMaterial({ color: '#C81E1E' }); await (await entity(IN.model)).setMaterial({ color: '#C81E1E', scope: 'shared' });`, made);
  const red = await watcher.run('return { looks: await looks({ alone: IN.alone, model: IN.model }), count: await count() }', made);
  expect('both colours are on', red.looks.alone !== plain.alone && red.looks.model !== plain.model, red.count);
  // Both hold the thing before it goes: the second one waits in its script until it is gone, and asks then.
  const TRY = "try { const r = await e.restoreMaterials(); return { state: r.state, restored: r.restored }; } catch (x) { return { refused: x.message }; }";
  const waiting = second.run('const e = await entity(IN.gone); if (!(await e.exists())) return { early: true }; await e.name("owners-held"); await until(async () => !(await e.exists()), 20000); await sleep(1500); ' + TRY, made);
  // The name says that the second one has it.
  const mine = await first.run('await until(async () => { try { return !!(await entity("owners-held")); } catch { return false; } }, 20000); const e = await entity(IN.gone); await e.delete(); await until(async () => !(await e.exists()), 5000); ' + TRY, made);
  const state = () => watcher.run('return { looks: await looks({ alone: IN.alone, model: IN.model }), count: await count() }', made);
  const stands = now => now.count === red.count && now.looks.alone === red.looks.alone && now.looks.model === red.looks.model;
  let now = await state();
  expect('a restore on a thing that is gone, asked by the client that set the colours: refused, and every colour stands', /does not exist/.test(mine.refused) && stands(now), { said: mine, count: now.count });
  const other = await waiting; now = await state();
  expect('asked by the other client: the same', /does not exist/.test(other.refused) && stands(now), { said: other, count: now.count });
  const wire = await raw.request('materials.restore', { entity: made.gone }); now = await state();
  expect('asked of the addon itself: failed, nothing restored', wire.state === 'failed' && wire.value?.restored === 0 && stands(now), { state: wire.state, restored: wire.value?.restored, reason: wire.reason });
  const nothing = await raw.request('materials.restore', {}).then(r => r.state ?? 'answered', e => 'refused: ' + e.message);
  const after = await watcher.run('return await count()');
  expect('a restore that names nothing is refused as well', /refused|failed/.test(nothing) && after === red.count, { nothing, after });
  const back = await second.run(`const r = await (await entity(IN.model)).restoreMaterials(); return { state: r.state, restored: r.restored }`, made);
  const own = await watcher.run('return await looks({ alone: IN.alone, model: IN.model })', made);
  expect('on a thing that is there it does give the look back, and only there', back.state === 'verified' && back.restored > 0 && own.model === plain.model && own.alone === red.looks.alone, back);

  // 2. The last one who set it owns it.
  const values = await first.run(`for (const k of ['spawned', 'placed']) await (await entity(IN[k])).setMaterial({ color: '#C81E1E' });
await (await entity(IN.model)).setMaterial({ color: '#C81E1E', scope: 'shared' });
const b = await entity(IN.both), all = (await b.materials()).shaders.flatMap(s => (s.params || []).filter(p => p.name && typeof p.value === 'number').map(p => ({ shader: s.index, param: p.name, value: p.value }))), two = [all[0], all.find(x => x.param !== all[0].param)];
await b.setMaterial({ shader: two[0].shader, param: two[0].param, value: two[0].value + 0.5 }); return two;`, made);
  const READ = `const read = async () => { const m = await (await entity(IN.made.both)).materials(); return IN.values.map(v => m.shaders.find(s => s.index === v.shader).params.find(p => p.name === v.param).value); }; return { looks: await looks({ spawned: IN.made.spawned, placed: IN.made.placed, model: IN.made.model, alone: IN.made.alone }), values: await read() };`;
  const one = await watcher.run(READ, { made, values });
  await second.run(`for (const k of ['spawned', 'placed']) await (await entity(IN.made[k])).setMaterial({ color: '#1E9646' });
await (await entity(IN.made.model)).setMaterial({ color: '#1E9646', scope: 'shared' });
await (await entity(IN.made.both)).setMaterial({ shader: IN.values[1].shader, param: IN.values[1].param, value: IN.values[1].value + 0.5 });`, { made, values });
  const two = await watcher.run(READ, { made, values });
  expect('the second colour replaced the first on all three', ['spawned', 'placed', 'model'].every(k => two.looks[k] !== one.looks[k] && two.looks[k] !== plain[k]));
  await first.leave();
  const left = await watcher.run(READ, { made, values });
  for (const [k, what] of [['spawned', 'a thing Auteur made'], ['placed', 'a thing of the game'], ['model', 'a whole model']]) expect(`the first one left: the second one's colour stands on ${what}`, left.looks[k] === two.looks[k]);
  expect('control: what only the first one coloured has its own look back', left.looks.alone === plain.alone);
  const near = (a, b) => Math.abs(a - b) < 1e-3;
  expect('of two values on one thing only the first one\'s went back', near(two.values[0], values[0].value + 0.5) && near(left.values[0], values[0].value) && near(left.values[1], values[1].value + 0.5), { was: values.map(v => v.value), both: two.values, now: left.values });
  await second.leave();
  const end = await watcher.run(READ, { made, values });
  expect('the second one left: the thing of the game and the model have their own look, not the first one\'s colour', end.looks.placed === plain.placed && end.looks.model === plain.model && end.values.every((v, i) => near(v, values[i].value)), end.values);
  expect('and what Auteur made keeps the last colour', end.looks.spawned === two.looks.spawned);
} catch (e) { failed++; console.log('FAIL  ' + e.message); }
finally {
  if (made) {
    const c = await watcher.run(`const left = []; for (const h of Object.values(IN)) { try { const e = await entity(h); if (await e.exists()) { await e.delete({ force: true }); await sleep(300); if (await e.exists()) left.push(h); } } catch {} } return { left, count: await count() };`, made).catch(e => ({ left: e.message }));
    expect('everything it made is gone', c.left?.length === 0, c);
  }
  raw.close(); await watcher.leave().catch(() => {}); await sim?.stop();
  if (sim) try { fs.rmSync(sim.dir, { recursive: true, force: true }); } catch { /* still held: a folder under build */ }
}
console.log(failed ? `${failed} failed` : 'all held');
process.exit(failed ? 1 : 0);
