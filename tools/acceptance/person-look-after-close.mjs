// A person Auteur made keeps the colour they were given when the connection that gave it closes, and gives it back when asked.
//   node tools/acceptance/person-look-after-close.mjs [--dry]
// Every step is on a connection of its own, the way one agent session follows another. The first colours one of two people
// it made and, as the control, somebody the game itself placed (or the player, when nobody is near). After it has gone the
// person must still have the colour, in the materials and in the picture, the untouched one must not, and the control must
// have their own look back. Then a new connection takes the colour off, colours again and goes, and another deletes the
// person: no record of the change may stay. Exits 0 when all of it held.
import { LanguageHost } from '../../mcp/lang/host.mjs';

const COMMON = `
// How many texture slots of the person hold the colour, by the texture itself.
const count = async (e, src) => (await e.materials({ params: false })).shaders.filter(s => s.piece !== null && s.piece !== undefined).flatMap(s => s.textures).filter(t => t.texObj === src).length;
const records = async e => (await materials.overrides()).overrides.filter(o => o.entity === e.handle).length;
const seen = async (e, name) => {
  // The player's own view, always: a camera that comes nearer or goes away makes the game build the body anew, without the colour.
  // Two pictures alike: the light has settled.
  const box = async () => vision.tones(await shot({ format: 'png', maxWidth: 320, overlay: false, fresh: true, attach: false, save: (await capture.status()).outDir + '/person-look-light.png' }), [0, 0, 1, 1]).mean;
  for (let a = await box(), i = 0; i < 10; i++) { await sleep(500); const b = await box(); if (Math.max(...b.map((v, k) => Math.abs(v - a[k]))) < 1) break; a = b; }
  {
    const [i] = await spatial.inShot([e], { occlusion: false }), f = await shot({ format: 'png', maxWidth: 1280, overlay: false, fresh: true, attach: false, save: (await capture.status()).outDir + '/person-look-' + name + '.png' });
    return vision.colourIn(f, i.screenBox, '#D020C0').fraction;
  }
};
`;
const STEPS = {
  first: `const clock = await game.clock(); await game.setClock(12, 0); let mine, twin; try { const p = await me.pos(), M = 'a_f_x_aa_activewear_casual_mixed_mid_00', [fx, fy] = (await spatial.view()).forward, l = Math.hypot(fx, fy), ahead = (d, side) => [p[0] + (fx * d + fy * side) / l, p[1] + (fy * d - fx * side) / l, p[2]];
const heading = (Math.atan2(fx, -fy) * 180 / Math.PI + 360) % 360; mine = await spawn.ped(M, { hold: true, at: ahead(3, 1.2), heading }); twin = await spawn.ped(M, { hold: true, at: ahead(4, 2.6), heading }); await sleep(3000);
const near = (await world.scan({ radius: 120, kinds: 'peds', max: 60 })).peds ?? [];
// Somebody far away has no materials to colour: the next one is asked, and the player last.
let other = me; for (const e of near) { const i = (await e.inspect().catch(() => null))?.value; if (i && i.owner !== 'auteur' && e.handle !== mine.handle && e.handle !== twin.handle && await e.materials({ params: false }).then(m => m.shaders.some(s => s.piece != null), () => false)) { other = e; break; } }
const before = await seen(mine, 'before'), r = await mine.setMaterial({ color: '#D020C0' }), src = r.source.texObj, o = await other.setMaterial({ color: '#D020C0' });
return { clock, mine: mine.handle, twin: twin.handle, other: other === me ? null : other.handle, src, otherSrc: o.source.texObj, before, given: await seen(mine, 'given'), slots: await count(mine, src), otherSlots: await count(other, o.source.texObj), records: await records(mine) };
} catch (e) { for (const x of [mine, twin]) try { await x?.delete(); } catch {} await game.setClock(clock.hours, clock.minutes); throw e; }`,
  after: `const mine = await entity(IN.mine), twin = await entity(IN.twin), other = IN.other ? await entity(IN.other) : me;
const out = { slots: await count(mine, IN.src), shows: await seen(mine, 'kept'), records: await records(mine), twin: await count(twin, IN.src), otherThere: await other.exists(), other: await other.exists() ? await count(other, IN.otherSrc) : 0 };
const u = await mine.restoreMaterials(); await sleep(400);
return { ...out, restore: [u.state, u.restored, u.stale, u.failed], slotsThen: await count(mine, IN.src), showsThen: await seen(mine, 'restored'), recordsThen: await records(mine) };`,
  again: `const mine = await entity(IN.mine), r = await mine.setMaterial({ color: '#D020C0' }); return { slots: await count(mine, r.source.texObj), records: await records(mine) };`,
  remove: `const mine = await entity(IN.mine), before = await records(mine), h = mine.handle; await mine.delete(); await sleep(1200); return { before, gone: !(await mine.exists()), after: (await materials.overrides()).overrides.filter(o => o.entity === h).length };`,
  clean: `const left = []; await game.setClock(IN.clock.hours, IN.clock.minutes); for (const h of IN.made) { try { const e = await entity(h); if (await e.exists()) { await e.delete(); if (await e.exists()) left.push(h); } } catch {} } return { left };`,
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
let failed = 0, f = null;
const expect = (label, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${got === undefined ? '' : '  ' + JSON.stringify(got)}`); };
try {
  f = await session('first');
  expect('the colour is given, and seen', f.slots > 0 && f.given > f.before + 0.01, [f.slots, f.before, f.given]);
  expect('the control has it too', f.otherSlots > 0, [f.otherSlots, f.other ?? 'the player']);
  const a = await session('after', f);
  expect('after the connection closed the person still has it', a.slots === f.slots && a.shows > f.before + 0.01 && a.shows > f.given * 0.7, [a.slots, a.shows]);
  expect('and the record of it is kept', a.records === f.records, [f.records, a.records]);
  expect('the other person never had it', a.twin === 0, a.twin);
  expect('whom the game placed has their own look back', a.otherThere && a.other === 0, [a.otherThere, a.other]);
  expect('a new connection takes it off', a.restore[0] === 'verified' && a.slotsThen === 0 && a.recordsThen === 0 && a.showsThen < f.before + 0.001, [a.restore, a.slotsThen, a.showsThen, a.recordsThen]);
  const g = await session('again', f); expect('coloured once more', g.slots > 0 && g.records > 0, [g.slots, g.records]);
  const d = await session('remove', f); expect('deleted with the colour on: no record stays', d.before === g.records && d.gone && d.after === 0, [d.before, d.gone, d.after]);
} catch (e) { failed++; console.log('FAIL ', e.message); }
finally { if (f) console.log('left', JSON.stringify(await session('clean', { clock: f.clock, made: [f.mine, f.twin] }).catch(e => e.message))); }
console.log(failed ? `${failed} failed` : 'all held'); process.exit(failed ? 1 : 0);
