// Holds that used to end before their time: on the saves with the connection, on the weather when the engine lets go of it.
// A hold on the saves used to end with the connection that asked for it, and an agent's job is many of them. A simulator of
// this test's own, whose game wants to save five times a second.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..'), slot = `saves-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`), saves = path.join(dir, 'autosave.bin');
let sim, check;
before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f), path.join(dir, f));
  Object.assign(process.env, { AUTEUR_SLOT: slot, AUTEUR_SIM_SAVES: saves, AUTEUR_SIM_WEATHER_DROP: '700' });
  sim = await (await import('../sim/session.mjs')).startSim();
  check = await import('../check/check-save-hold.mjs');
});
after(async () => { await sim?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('the save file is the same over 60 connections, a hold ends by itself, and then the game saves', async () => {
  for (const end = Date.now() + 10000; !fs.existsSync(saves) && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
  const r = await check.saveHold({ saves, connections: 60, gapMs: 30, shortS: 2, settleMs: 300 });
  assert.equal(r.changedWhileHeld, 0); assert.deepEqual(r.control, ['autosave.bin']);
});

test('the next script, over another connection, is told that the hold has ended', async () => {
  await check.once('saves.hold', { ms: 300 }); await new Promise(r => setTimeout(r, 900));
  const host = new (await import('../../mcp/lang/host.mjs')).LanguageHost(), r = await host.run('return await story.holdSaves()', { timeoutMs: 20000 });
  assert.ok(r.ok, r.error); assert.match(r.value.savesHoldEnded.why, /time/);
  assert.match(JSON.stringify(r), /hold on the game's saves has ended/);
});

test("a weather that is held stays when the engine lets go of it and when the connection ends, and one that is let go does not", async () => {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs'), run = async code => { const h = new LanguageHost(); try { const r = await h.run(code, { timeoutMs: 20000 }); assert.ok(r.ok, r.error); return r.value; } finally { await h.worker?.terminate(); } };
  const seen = 'const names = new Set(); for (const end = Date.now() + 2200; Date.now() < end; await sleep(40)) names.add((await game.weather()).name); return [...names]';
  const loose = await run(`await game.weather("SUNNY"); ${seen}`); assert.ok(loose.includes('CLOUDS'), 'control: the engine takes a free weather away: ' + loose);
  await run('await game.weather("SUNNY", { freeze: true })');
  const held = await run('const frames = []; for (const end = Date.now() + 2200; Date.now() < end; await sleep(40)) frames.push((await game.weather()).name); return { sunny: frames.filter(n => n === "SUNNY").length, all: frames.length, frozen: (await game.weather()).frozen }');
  assert.ok(held.frozen && held.sunny >= held.all - 3, JSON.stringify(held));
  assert.ok((await check.once('weather.hold', {})).heldAgain >= 2);
  const off = await run(`await game.weather("SUNNY", { freeze: false }); ${seen}`); assert.ok(off.includes('CLOUDS'), 'let go, the engine takes it away again: ' + off);
});
