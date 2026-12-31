// A hold on the game's saves lasts for the time it was asked for, over a job of many separate connections, says when it has
// ended, and ends by itself when nobody comes back. The save files themselves decide: their hashes before and after.
//   node tools/check/check-save-hold.mjs <folder or file of the saves> [connections, 40]
// Its last part lets the game save: only for a game whose saves may be thrown away.
// In the simulator, with a game that wants to save all the time: tools/tests/save-hold.test.mjs.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { client } from './check-owners.mjs';

// Every file below `at` with its hash.
export function hashes(at) {
  if (!fs.existsSync(at)) return {};
  const list = fs.statSync(at).isDirectory() ? fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)) : [at];
  return Object.fromEntries(list.sort().map(f => [path.relative(at, f) || path.basename(f), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16)]));
}
export const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
const eventually = async (what, f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v; } assert.fail(what); };
// One connection for one thing, gone again before the next.
export async function once(op, params, name) { const c = await client(name ?? ''); try { const r = await c.ask(op, params); assert.equal(r.state, 'verified', `${op}: ${JSON.stringify(r).slice(0, 300)}`); return r.value; } finally { c.close(); } }

// `ask`: makes the game want to save, in a connection of its own.
export async function saveHold({ saves, connections = 40, gapMs = 100, ask = async () => {}, shortS = 5, settleMs = 1500, askAt = 0 }) {
  await once('saves.hold', { ms: 600000 }); await sleep(settleMs);
  const before = hashes(saves), left = [];
  assert.ok(Object.keys(before).length, 'no save file to compare in ' + saves);
  for (let i = 0; i < connections; i++) {
    if (i === askAt) await ask();
    const s = await once('saves.hold', {}); left.push(s.savesHeldForS);
    assert.ok(s.savesHeld, `connection ${i + 1} finds the saves free: ${JSON.stringify(s.savesHoldEnded)}`);
    await sleep(gapMs);
  }
  const after = hashes(saves);
  assert.deepEqual(changed(before, after), [], 'the save files changed while they were held');
  assert.ok(left.at(-1) < left[0] || connections * gapMs < 1000, 'the time does not run');
  // Whoever did not ask for it cannot end it by accident, and is told whose goes on and what ends it.
  const other = await once('saves.hold', { ms: 0 });
  assert.ok(other.held && other.goesOn.length === 1 && /everyone: true/.test(other.note), JSON.stringify(other));
  // A client with a name has one hold over all its connections, and ends it from any of them.
  await once('saves.hold', { ms: 300000 }, 'a-job'); await once('saves.hold', { ms: 200000 }, 'a-job');
  const two = await once('saves.hold', { ms: 0 }); assert.deepEqual(two.goesOn.map(h => h.by).sort(), ['a-job', null].sort());
  assert.deepEqual((await once('saves.hold', { ms: 0 }, 'a-job')).goesOn.map(h => h.by), [null]);
  // The first control: ended on purpose, by anybody, and the same comparison sees the game save.
  const last = hashes(saves); await ask(); await once('saves.hold', { ms: 0, everyone: true });
  const wrote = await eventually('control: the game did not save after the hold', async () => { const c = changed(last, hashes(saves)); return c.length && c; }, 60000);
  await sleep(settleMs);
  // A short one, and nobody is there when its time is up: it still ends, and the save that waited is made.
  await once('saves.hold', { ms: shortS * 1000 }); await sleep(300);
  const held = hashes(saves); await ask(); await sleep(shortS * 400);
  assert.deepEqual(changed(held, hashes(saves)), [], 'the save files changed in a short hold');
  await sleep(shortS * 600 + 1500);
  const end = await once('saves.hold', {});
  assert.ok(!end.savesHeld && /time/.test(end.savesHoldEnded?.why) && end.savesHoldEnded.agoS >= 1, 'it did not end by itself, or does not say so: ' + JSON.stringify(end).slice(0, 400));
  await eventually('control: the save that waited was not made', async () => changed(held, hashes(saves)).length, 60000);
  return { connections, files: Object.keys(before).length, changedWhileHeld: 0, leftS: [left[0], left.at(-1)], ended: end.savesHoldEnded, control: wrote };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
  // Far teleports make the game's own scripts ask for their autosave; game.save() goes another way, which a hold does not stop.
  const ask = async () => {
    const h = new LanguageHost(), t0 = Date.now();
    try {
      for (let i = 0; i < 6; i++) {
        const r = await h.run('const from = await me.pos(); for (const m of (await story.missions()).filter(m => m.title && m.at).slice(-2)) await me.teleport(m.at); await me.teleport(from, { exact: true }); await sleep(1500); return await story.holdSaves()', { timeoutMs: 60000 });
        if (!r.ok) throw Error(r.error);
        if (r.value.waiting || !r.value.savesHeld) return console.log(`the game asked for a save after ${((Date.now() - t0) / 1000).toFixed(0)} s: ${JSON.stringify(r.value)}`);
      }
      throw Error('the game never asked for a save, so this shows nothing');
    } finally { await h.worker?.terminate(); }
  };
  try { console.log(JSON.stringify(await saveHold({ saves: process.argv[2], connections: Number(process.argv[3] ?? 40), gapMs: 800, shortS: 40, settleMs: 3000, ask }), null, 1)); process.exit(0); }
  catch (e) { console.log('FAILED', e.message); process.exit(1); }
}
