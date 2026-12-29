// The driver takes a graphics device away when it resets the card (another program's fault is enough). The capture helper goes on
// with a new one: the next picture is there, and it is a picture of now. Needs capture\build.bat; shows a small window for a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = process.env.AUTEUR_CAPTURE_TRY ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'capture', 'build');
const exe = path.join(dir, 'auteur-capture.exe'), win = path.join(dir, 'auteur-testwin.exe');

const lines = (args, file, env) => {
  const p = spawn(file, args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env }, windowsHide: true }), got = [], asked = [];
  readline.createInterface({ input: p.stdout }).on('line', l => { const w = asked.shift(); w ? w(l) : got.push(l); });
  return { p, next: () => got.length ? Promise.resolve(got.shift()) : new Promise(r => asked.push(r)) };
};

test('a picture after the graphics device was lost comes from a new one', { skip: !(fs.existsSync(exe) && fs.existsSync(win)) && 'capture\\build.bat has not been run', timeout: 120000 }, async t => {
  const w = lines(['--size', '640x360', '--at', '60,60'], win), h = lines([], exe, { AUTEUR_CAPTURE_TEST: '1' });
  try {
    const pid = Number(/pid=(\d+)/.exec(await w.next())[1]);
    let id = 0; const ask = async (cmd, more = {}) => { h.p.stdin.write(JSON.stringify({ id: ++id, cmd, ...more }) + '\n'); for (;;) { const r = JSON.parse(await h.next()); if (r.id === id) return r; } };
    const still = () => ask('still', { pid, maxWidth: 320, overlay: false, format: 'png', fresh: true });
    const before = await still(); assert.equal(before.ok, true, before.error); assert.equal(before.newDevice, undefined);
    for (let k = 0; k < 3; k++) {
      const gone = await ask('dropDevice'); if (/unknown command/.test(gone.error ?? '')) return t.skip('this capture helper is from before the repair: run capture\\build.bat'); assert.equal(gone.dropped, 1, JSON.stringify(gone).slice(0, 300));
      const after = await still(); assert.equal(after.ok, true, after.error); assert.ok(!after.black && after.data.length > 500);
      assert.ok(after.frame.clockMs > before.frame.clockMs, 'the picture is one of after the loss');
      // It goes on: a newer picture comes. Windows gives a covered window few frames, so this waits for one.
      const until = Date.now() + 10000; let again; do again = await still(); while (again.ok && again.frame.index <= after.frame.index && Date.now() < until);
      assert.equal(again.ok, true, again.error); assert.ok(again.frame.index > after.frame.index, 'the new capture goes on');
    }
  } finally { w.p.stdin.write('quit\n'); h.p.kill(); setTimeout(() => w.p.kill(), 500).unref(); }
});
