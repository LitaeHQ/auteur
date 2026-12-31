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
  Object.assign(process.env, { AUTEUR_SLOT: slot, AUTEUR_SIM_SAVES: saves });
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
