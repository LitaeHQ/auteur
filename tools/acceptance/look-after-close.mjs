// What Auteur made keeps the look it was given when the connection that gave it closes, and gives it back when asked.
//   node tools/acceptance/look-after-close.mjs [--reload] [--dry]
// Every step is on a connection of its own, the way one agent session follows another. A first one colours the windows of
// a hut it made, the glass of a model it changed for every copy (scope "shared"), and a thing the game itself placed.
// After it has gone, the hut must still be pink, in the materials and in the picture, and the other two must have their
// own look back: that is the control. Then a new connection restores the hut; colours it again and goes; another deletes
// it; and with --reload the addon is reloaded while a hut is coloured. Each time the list of kept looks must be as short
// as it was. Exits 0 when all of it held.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMON = `
const look = async e => (await e.materials()).shaders.map(s => (s.textures || []).map(t => t.texObj).join()).join(';');
const kept = async () => (await materials.overrides()).clonedInstances?.length ?? (await materials.overrides()).clonedInstances ?? 0;
const pinkIn = async (e, name) => {
  await cam.lookAt(e, { distance: 4, height: 1.2, angleDeg: 180 }); await sleep(900);
  const p = await shot({ format: 'png', maxWidth: 640, overlay: false, fresh: true, attach: false, save: (await capture.status()).outDir + '/auteur-look-' + name + '.png' });
  await cam.release(); return vision.colourIn(p.saved, [0.2, 0.1, 0.8, 0.95], 'pink', { minTint: 45 }).fraction;
};
const hut = async (dx, model = 'prop_am_barrier_hut_01a') => { const p = await me.pos(), e = await spawn.model(model, { at: [p[0] + dx, p[1] + 5, p[2] - 1] }); await e.freeze(true); await sleep(400); return e; };
`;
const STEPS = {
  first: `for (let i = 0; ; i++) { try { await me.teleport([-2548, -3213.3, 8]); break; } catch (e) { if (i > 2) throw e; await sleep(2500); } }
await game.setClock(12, 0);
const base = await kept(), mine = await hut(0), twin = await hut(5), shared = await hut(-5, 'prop_am_barrier_hut_02a');
const plain = await look(mine), sharedPlain = await look(shared);
let placed = null, tried = 0; const t0 = Date.now();
for (const e of (await world.scan({ radius: 200, kinds: 'objects', max: 256 })).objects) {
  if (Date.now() - t0 > 20000) break;
  const i = (await e.inspect().catch(() => null))?.value; if (!i || i.owner === 'auteur') continue;
  const before = await look(e).catch(() => ''); if (!before) continue;
  tried++;
  let r = null, after = before;
  for (const shader of [0, 1, 2]) { r = await e.setMaterial({ shader, color: 'pink', scope: 'instance' }).catch(() => null) ?? r; after = await look(e); if (after !== before) break; }
  if (r && after !== before) { placed = { handle: e.handle, owner: i.owner ?? null, plain: before, pink: after }; break; }
  if (r) await e.restoreMaterials();
}
const a = await mine.setMaterial({ shader: 'glass', color: 'pink', scope: 'instance' }), b = await shared.setMaterial({ shader: 'glass', color: 'pink', scope: 'shared' });
return { base, mine: mine.handle, twin: twin.handle, shared: shared.handle, plain, pink: await look(mine), sharedPlain, sharedPink: await look(shared), placed, tried, states: [a.state, a.scope, b.state, b.scope], shows: await pinkIn(mine, 'given') };`,
  after: `const mine = await entity(IN.mine), twin = await entity(IN.twin), shared = await entity(IN.shared);
const out = { mine: await look(mine), twin: await look(twin), shared: await look(shared), placed: IN.placed && await look(await entity(IN.placed.handle)), kept: await kept(), shows: await pinkIn(mine, 'kept') };
out.restore = (await mine.restoreMaterials()).state; await sleep(300);
return { ...out, restored: await look(mine), keptThen: await kept(), showsThen: await pinkIn(mine, 'restored') };`,
  again: `const mine = await entity(IN.mine); await mine.setMaterial({ shader: 'glass', color: 'pink', scope: 'instance' }); return { look: await look(mine), kept: await kept() };`,
  remove: `const mine = await entity(IN.mine), before = await kept(), pink = await look(mine); await mine.delete(); await sleep(800); return { before, pink, gone: !(await mine.exists()), kept: await kept() };`,
  last: `const twin = await entity(IN.twin); await twin.setMaterial({ shader: 'glass', color: 'pink', scope: 'instance' }); return { look: await look(twin), kept: await kept() };`,
  reloaded: `const twin = await entity(IN.twin); return { alive: await me.exists(), exists: await twin.exists(), look: await look(twin), kept: await kept(), shows: await pinkIn(twin, 'reloaded') };`,
  clean: `const left = []; for (const h of IN) { try { const e = await entity(h); if (await e.exists()) { await e.delete(); if (await e.exists()) left.push(h); } } catch {} } return { left };`,
};
const code = (name, data) => `${COMMON}\nconst IN = ${JSON.stringify(data ?? null)};\n${STEPS[name]}`;

if (process.argv.includes('--dry')) {
  const Fn = Object.getPrototypeOf(async () => {}).constructor;
  for (const n of Object.keys(STEPS)) new Fn(code(n, {}));
  console.log('parsed without the game'); process.exit(0);
}
// One connection for one step; it is closed, not returned to a pool, before the next begins.
const session = async (name, data) => {
  const host = new LanguageHost(), r = await host.run(code(name, data), { timeoutMs: 60000 }), w = host.worker;
  host.worker = null; await w?.terminate(); await new Promise(res => setTimeout(res, 1500));
  if (!r.ok) throw Error(`${name}: ${r.error}`);
  return r.value;
};
let failed = 0;
const expect = (label, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${got === undefined ? '' : '  ' + JSON.stringify(got)}`); };
let f = null;
try {
  f = await session('first');
  expect('the colour was given, on one copy and on every copy of a model', f.states.join() === 'verified,per_instance,verified,model_shared' && f.pink !== f.plain && f.sharedPink !== f.sharedPlain, f.states);
  expect('it shows in the picture', f.shows > 0.01, f.shows);
  const a = await session('after', f);
  expect('after that connection closed: the thing it made is still coloured', a.mine === f.pink && a.kept === f.base + 1, { kept: a.kept, base: f.base });
  expect('and it still shows in the picture', a.shows > f.shows / 2, a.shows);
  expect('an untouched copy has its own glass', a.twin === f.plain);
  expect('the model changed for every copy has its own look back', a.shared === f.sharedPlain);
  expect('the thing the game placed has its own look back', !!f.placed && a.placed === f.placed.plain, f.placed ? { owner: f.placed.owner } : `none of ${f.tried} takes a colour`);
  expect('a new connection takes the colour off, and nothing is kept', a.restore === 'verified' && a.restored === f.plain && a.keptThen === f.base && a.showsThen < f.shows / 4, { state: a.restore, kept: a.keptThen, shows: a.showsThen });
  const g = await session('again', f), d = await session('remove', f);
  expect('coloured again and left behind, deleting it frees what it held', g.look !== f.plain && d.pink === g.look && d.before === f.base + 1 && d.gone && d.kept === f.base, { before: d.before, after: d.kept });
  if (process.argv.includes('--reload')) {
    const l = await session('last', f);
    const mods = path.join(JSON.parse(fs.readFileSync(path.join(root, 'auteur.local.json'), 'utf8').replace(/^\uFEFF/, '')).gameDir, 'mods');
    console.log('      ' + execFileSync(process.execPath, [path.join(root, 'tools/reload.mjs'), mods], { encoding: 'utf8', timeout: 60000 }).trim());
    const r = await session('reloaded', f);
    expect('a reload of the addon with a kept colour ends clean: own glass back, nothing kept, the game goes on', l.look !== f.plain && l.kept === f.base + 1 && r.alive && r.exists && r.look === f.plain && r.kept === 0 && r.shows < f.shows / 4, { before: l.kept, after: r.kept, shows: r.shows });
  }
} catch (e) { failed++; console.log('FAIL  ' + e.message); }
finally { if (f) { const c = await session('clean', [f.mine, f.twin, f.shared]).catch(e => ({ left: e.message })); expect('everything it made is gone', c.left?.length === 0, c.left); } }
console.log(failed ? `${failed} failed` : 'all held');
process.exit(failed ? 1 : 0);
