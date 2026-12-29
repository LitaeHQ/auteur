// A prop's own size has to outlast a reload of the plugins, in the running game:
//   node tools/check/check-scale-reload.mjs [rounds, 1]
// Two props are grown and a third is given a box of its own. All have one from the game before that, as each of nineteen props
// tried has: one without was not found, so that case is not shown here. Then the plugins reload: the module that knew the originals is gone. The new one has to scale from the
// originals, not from what it finds, and scale 1 has to bring back the box and the draw distance of before.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bridge } from '../../mcp/bridge.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const LOOK = `const NAMES = ['scale-reload-crate', 'scale-reload-chair', 'scale-reload-own'];
const look = async () => Object.fromEntries(await Promise.all(NAMES.map(async n => { const e = await entity(n), v = await e.viewBox(), [far] = await native.batch([['GET_ENTITY_LOD_DIST', e]]);
  return [n.split('-').pop(), { scale: v.scale[0], own: v.own, far: Number(far), size: v.world.max.map((x, k) => x - v.world.min[k]), model: v.model.max.map((x, k) => x - v.model.min[k]) }]; })));
const all = async s => { for (const n of NAMES) await (await entity(n)).appearance({ scale: s }); await sleep(300); };`;
const GROW = LOOK + `
// Beside the player: the game may clear away what hangs far off when the reload ends the script that made it.
const p = await me.pos(), at = k => [p[0] + 5 * (k + 1), p[1], p[2]], handles = [];
for (const [k, m] of ['prop_am_con_crate_01a', 'prop_am_chair_office_02a', 'prop_am_chair_office_02a'].entries()) { const e = await spawn.model(m, { at: at(k), heading: 0 }); await e.freeze(true); await e.setPos(at(k)); await e.name(NAMES[k]); handles.push(e.handle); }
await sleep(500); const before = await look(); await (await entity(NAMES[2])).viewBox({ min: [-1, -1, 0], max: [1, 1, 4] }); const boxed = await look(); await all(3); return { before, boxed, grown: await look(), handles };`;
const BACK = LOOK + `
const after = await look(); await all(2); const two = await look(); await all(1); return { after, two, one: await look() };`;
const CLEAN = `for (const n of ['scale-reload-crate', 'scale-reload-chair', 'scale-reload-own']) { try { await (await entity(n)).delete(); } catch {} } return true;`;

const fails = [], expect = (what, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}  ${JSON.stringify(got)}`); if (!ok) fails.push(what); };
const run = async code => { const r = await new LanguageHost().run(code, { timeoutMs: 40000 }); if (!r.ok) throw Error(r.error); return r.value; };
const hello = async () => { const b = new Bridge(); try { await b.connect(); return { ...b.hello }; } finally { b.close(); } };
// A grown prop goes by its model's box; a crate at 1 has one from the game, a little different.
const plain = a => ({ ...a, size: a.model });
// b is s times as large as a: its box within 2 cm, its draw distance within a metre (3000 m is the most).
const times = (a, b, s) => Math.abs(b.scale - s) < 1e-3 && a.size.every((v, k) => Math.abs(v * s - b.size[k]) < 0.02) && Math.abs(Math.min(3000, a.far * s) - b.far) <= 1;
for (let round = 1; round <= Number(process.argv[2] ?? 1); round++) try {
  console.log(`round ${round}`);
  const { before, boxed, grown, handles } = await run(GROW), was = await hello();
  expect('all three stand at 3 before the reload', times(plain(before.crate), grown.crate, 3) && times(plain(before.chair), grown.chair, 3) && times(boxed.own, grown.own, 3), { before, boxed, grown });
  const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'reload.mjs'), was.mods_dir], { encoding: 'utf8', timeout: 40000 }), is = await hello();
  expect('the plugins were reloaded in the same game', r.status === 0 && is.pid === was.pid && is.instance !== was.instance, (r.stdout + r.stderr).trim());
  const there = await run(`const NAMES = ['scale-reload-crate', 'scale-reload-chair', 'scale-reload-own'], out = []; for (const [k, h] of ${JSON.stringify(handles)}.entries()) { const [exists] = await native.batch([['DOES_ENTITY_EXIST', h]]); let named = false; try { named = (await entity(NAMES[k])).handle === h; } catch {} out.push([!!Number(exists), named]); } return out;`);
  expect('the three are still there, under their names', there.every(([exists, named]) => exists && named), there);
  const { after, two, one } = await run(BACK);
  // Without this the rest would prove nothing: what the new module finds is the grown state.
  expect('it finds them grown', ['crate', 'chair', 'own'].every(n => times(grown[n], { ...after[n], scale: 1 }, 1) && after[n].scale > 2.99), after);
  expect('2 is twice the original, not twice what it found', times(plain(before.crate), two.crate, 2) && times(plain(before.chair), two.chair, 2) && times(boxed.own, two.own, 2), two);
  expect('1 is the original again, box and distance', times(before.crate, one.crate, 1) && times(before.chair, one.chair, 1) && one.crate.own === before.crate.own && one.chair.own === before.chair.own, one);
  expect('a box of its own is still its own', times(boxed.own, one.own, 1) && one.own.own, one.own);
} catch (e) { expect('it ran to the end', false, e.message); } finally { await run(CLEAN).catch(() => {}); }
console.log(fails.length ? `${fails.length} failed` : 'all passed');
process.exit(fails.length ? 1 : 0);
