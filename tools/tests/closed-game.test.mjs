// node --test tools/tests/closed-game.test.mjs
// The addon itself, in a simulator of its own, started after a game that ended while a native ran. Auteur.now is the note
// that game left: which native, and how often each had come back. One that came back often is not refused in every later
// game because of it; one nobody had seen come back is. Skipped where the simulator is not built, or is an older one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const built = fileURLToPath(new URL('../../build/sim/', import.meta.url)), source = fileURLToPath(new URL('../../addon/src/auteur.cpp', import.meta.url));
const exe = path.join(built, 'auteur-sim.exe'), ready = fs.existsSync(exe) && fs.statSync(exe).mtimeMs > fs.statSync(source).mtimeMs;
const COUNTS = 300, NATIVE = 0x18AFB44582A4E077n, slot = id => Number((id ^ (id >> 13n) ^ (id >> 31n)) & 4095n);  // Marker in auteur.cpp

test('a native that came back often is not blamed for a game that was closed', { skip: !ready && 'build the simulator first' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-closed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const f of fs.readdirSync(built)) if (/\.(exe|dll|asi)$/i.test(f)) fs.copyFileSync(path.join(built, f), path.join(dir, f));
  const refusedAfter = async times => {
    for (const f of ['Auteur.refused', 'Auteur.journal']) fs.rmSync(path.join(dir, f), { force: true });
    const now = Buffer.alloc(4400); now.writeUInt32LE(0x574E534B, 0); now.writeUInt32LE(999999, 4); now.writeBigUInt64LE(NATIVE, 8); now.writeUInt32LE(1, 16); now.writeUInt32LE(1, 24); now[COUNTS + slot(NATIVE)] = times;
    fs.writeFileSync(path.join(dir, 'Auteur.now'), now);
    const child = spawn(path.join(dir, 'auteur-sim.exe'), ['150'], { cwd: dir, windowsHide: true, stdio: 'ignore', env: { ...process.env, AUTEUR_PIPE: `\\\\.\\pipe\\auteur-closed-${process.pid}` } }), gone = new Promise(r => child.once('close', r));
    const read = f => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
    for (const end = Date.now() + 120000; !/process 999999/.test(read('Auteur.journal')) && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
    child.kill(); await gone;
    assert.match(read('Auteur.journal'), /process 999999/, 'the addon wrote down how the game before it ended');
    return /0x18AFB44582A4E077/i.test(read('Auteur.refused'));
  };
  assert.equal(await refusedAfter(255), false); assert.equal(await refusedAfter(3), true);
});
