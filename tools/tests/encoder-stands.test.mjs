// Windows' start of the graphics card's encoder now and then never returns. The real capture helper with an encoder like that:
// the film is made all the same, says why it took another way, and nothing is left behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { HELPER } from '../../mcp/capture.mjs';
import { png } from '../lib/test-clips.mjs';

const skip = !fs.existsSync(HELPER) ? 'the capture helper is not built' : false;
for (const stands of [false, true]) test(stands ? 'an encoder that never starts is left standing, and the film is made without it' : 'the encoder that starts makes the film under its own name', { skip }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-encoder-')), waiting = new Map(), env = { ...process.env };
  delete env.AUTEUR_ENCODER_STANDS;
  if (stands) env.AUTEUR_ENCODER_STANDS = '1';
  const helper = spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true, env }), gone = new Promise(r => helper.once('exit', r));
  t.after(async () => { helper.kill(); await gone; fs.rmSync(dir, { recursive: true, force: true }); });
  readline.createInterface({ input: helper.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
  let id = 0;
  const call = q => new Promise((done, no) => { waiting.set(++id, done); setTimeout(no, 60000, new Error('no answer')).unref(); helper.stdin.write(JSON.stringify({ id, ...q }) + '\n'); });
  const files = Array.from({ length: 10 }, (_, i) => { const f = path.join(dir, `p${i}.png`); fs.writeFileSync(f, png(320, 180, Buffer.alloc(320 * 180 * 3, 20 * i))); return f; });
  const times = [];
  for (const name of ['one', 'two']) {
    const out = path.join(dir, `${name}.mp4`), at = Date.now(), r = await call({ cmd: 'filmVideo', files, out, fps: 30 });
    times.push(Date.now() - at);
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(fs.statSync(out).size > 500, 'the film is empty');
    assert.match(r.encoder, stands ? /^software.*(did not start|stands still)/ : /^(hardware|software)/);
    const p = await call({ cmd: 'probe', path: out });
    assert.ok(p.ok, JSON.stringify(p));
  }
  t.diagnostic(`${times.join(' and ')} ms`);
  if (stands) assert.ok(times[1] < times[0], 'the second film waited for the encoder again');
  helper.stdin.end();
  assert.equal(await Promise.race([gone, new Promise(r => setTimeout(r, 10000, 'still running').unref())]), 0);
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.part')), []);
});
