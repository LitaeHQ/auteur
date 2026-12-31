// What a script has on the player's phone never gets into a save: not when the addon is loaded again, taken out or stuck, not when
// the agent is gone, not when somebody else's hold ends. A simulator of this test's own with a phone, whose game writes its
// save and the pause menu's five times a second: every file ever seen is looked at.
import assert from 'node:assert/strict';
import test, { after, afterEach, before, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const root = path.resolve(import.meta.dirname, '../..'), slot = `phone-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`), saves = path.join(dir, 'autosave.bin');
const from = f => path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f);
let sim, once, clean, watch, bad, seen;
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const phoneIn = s => s.replace(/^save \d+/, '');
const hand = (script, saving = 0) => fs.writeFileSync(saves + '.set', `${script} ${saving}`);
const plugins = word => fs.writeFileSync(path.join(dir, 'sim.do'), word);
const until = async (what, f, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; } assert.fail(what); };
const number = f => Number(/^save (\d+)/.exec(read(f))?.[1] ?? 0);
const both = [saves, saves + '.pause', saves + '.auto'];  // free roam's, the pause menu's, the story manager's (which ViceHook does not hold)
// Every kind of save is made again, and what they hold is the phone from before.
// The simulator empties a file before it writes it: that moment is no save.
const phoneOf = async f => { for (;;) { const p = phoneIn(read(f)); if (p) return p; await sleep(5); } };
const saving = async () => { const was = both.map(number); await until('the game does not save again', () => both.every((f, i) => number(f) > was[i])); for (const f of both) assert.equal(await phoneOf(f), clean); };
const notSaving = async ms => { await sleep(150); const was = both.map(number); await sleep(ms); assert.deepEqual(both.map(number), was, 'a save was made'); };
const message = (more = {}) => once('phone.message', { text: 'The boat is early.', name: 'Harbour Master', ...more });
const own = async () => await once('phone.own', {});
const start = async () => { sim = await (await import('../sim/session.mjs')).startSim(); };

before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(from(f), path.join(dir, f));
  Object.assign(process.env, { AUTEUR_SLOT: slot, AUTEUR_SIM_SAVES: saves, AUTEUR_SIM_PHONE: '1' });
  ({ once } = await import('../check/check-save-hold.mjs'));
});
beforeEach(async () => {
  hand(1); for (const f of both) fs.rmSync(f, { force: true });
  await start();
  await until('no save at all', () => both.every(number)); clean = await phoneOf(saves);
  bad = [], seen = 0;
  watch = setInterval(() => { for (const f of both) { const p = phoneIn(read(f)); if (!p) continue; ++seen; if (p !== clean) bad.push(p); } }, 15);
});
afterEach(async () => { clearInterval(watch); await sim?.stop(); assert.ok(seen > 5); assert.deepEqual(bad, [], 'a save holds what a script had on the phone'); });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('while a message is there nothing is saved, whoever else ends a hold; clear puts the phone back first', async () => {
  await message(); await notSaving(700);
  await once('saves.hold', { ms: 400 }); await notSaving(900);  // that hold ends by itself
  assert.equal((await once('saves.hold', { ms: 0, everyone: true })).held, true); await notSaving(500);
  assert.match((await once('saves.hold', {})).heldForPhone, /message/);
  // A script's own call of a native that saves would go past the holds: refused, whatever it says.
  const { Bridge } = await import('../../mcp/bridge.mjs'), c = new Bridge(); await c.connect();
  for (const id of ['0x84760FFBBA83E5AF', '0xC558FB942845F764']) { const r = await c.request('batch', { steps: [{ op: 'call', id, args: [], unsafe: true }] }); assert.match(JSON.stringify(r), /phone\.clear/); }
  c.close();
  await once('phone.clear', {}); await saving();
});
test('nobody comes back: the message goes when its time is over, and then the game saves', async () => {
  await message({ seconds: 5 }); await notSaving(3500); await saving(); assert.equal((await own()).messages.length, 0);
});
test('reloaded by the addon, and by the key: put back while it is unloaded', async () => {
  for (const way of ['ask', 'key']) {
    await message();
    if (way === 'ask') await once('reload', {}).catch(() => {}); else plugins('reload');
    const v = await until('the addon did not come back', async () => { const o = await own(); return o.lastUnload && !o.messages.length && o; });
    assert.equal(v.lastUnload, 'put back'); await saving();
  }
});
test('the script cannot be reached while it is unloaded: the next addon puts it back, and nothing is saved before', async () => {
  await message(); hand(0); await sleep(300); plugins('reload'); await notSaving(2500);
  hand(1); await saving(); assert.match((await own()).lastUnload, /left to the next addon/);
});
test('the addon is told nothing of its end but by its handler: put back all the same', async () => {
  await message(); plugins('stuck'); await saving(); await until('no answer', own);
});
test('taken out for good: put back, or else the game never saves by itself again', async () => {
  await message(); plugins('remove'); await saving();
});
test('taken out for good and the script cannot be reached: the game saves in no way any more', async () => {
  await message(); hand(0); await sleep(300); plugins('remove'); await sleep(300); await notSaving(4000);  // the pause menu's hold runs out in it
});
test('a call: held while it is on, hung up when its connection goes, saved again afterwards', async () => {
  const { client } = await import('../check/check-owners.mjs'), c = await client('');
  await c.ask('phone.call', { do: 'ring', contact: '0x1', conversation: '0x2', set: '0x3', speaker: '0x4' }); await notSaving(700);
  c.close(); await saving(); assert.equal((await once('phone.call', { do: 'state' })).on, false);
  const d = await client(''); await d.ask('phone.call', { do: 'ring', contact: '0x1', conversation: '0x2', set: '0x3', speaker: '0x4' });
  plugins('reload'); d.close(); await saving();
});
test('while the game writes a save nothing is put on the phone; it waits for the end of that', async () => {
  hand(1, 1); await sleep(300); const t = Date.now(), m = message(); await sleep(700); hand(1, 0); const v = await m;
  assert.ok(Date.now() - t >= 650); assert.match(v.saves, /no save until the phone is put back/); await once('phone.clear', {}); await saving();
});
