import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { behindShims, longestFirst, select, takeSlot } from '../test.mjs';

const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-slots-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('shards share every file out once', () => {
  const files = Array.from({ length: 11 }, (_, i) => `tools/tests/t${i}.test.mjs`);
  assert.deepEqual([1, 2, 3].flatMap(k => select(files, [], k + '/3')).sort(), [...files].sort());
  assert.deepEqual(select(files, ['t3', 't10']), [files[3], files[10]]);
  for (const bad of ['0/3', '4/3', '1', 'a/b']) assert.throws(() => select(files, [], bad), /--shard/);
});

test('a file nobody timed goes first, then the slowest', () => {
  assert.deepEqual(longestFirst(['a', 'b', 'c', 'd', 'e'], { a: 5, c: 90, d: 5 }), ['b', 'e', 'c', 'a', 'd']);
});

test('the real program behind a Scoop shim is found; one without a shim is left alone', t => {
  const dir = temp(t), at = (...f) => path.join(dir, ...f), put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
  put(at('shims', 'a.exe'), ''); put(at('apps', 'a.exe'), ''); put(at('shims', 'a.shim'), `path = "${at('apps', 'a.exe')}"\r\n`);
  put(at('bin', 'b.exe'), ''); put(at('shims', 'gone.exe'), ''); put(at('shims', 'gone.shim'), `path = ${at('nowhere', 'gone.exe')}`);
  assert.deepEqual(behindShims(['a', 'b', 'gone', 'none'], [at('shims'), at('bin')].join(path.delimiter)), [at('apps')]);
});

test('no more slots than there are, and a freed one is given again', t => {
  const dir = temp(t), a = takeSlot(dir, 2), b = takeSlot(dir, 2);
  assert.ok(a && b);
  assert.equal(takeSlot(dir, 2), null);
  a();
  const c = takeSlot(dir, 2);
  assert.ok(c);
  assert.equal(takeSlot(dir, 2), null);
  b(); c();
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a slot whose run was killed is taken over; one of a live process is not', t => {
  const dir = temp(t);
  const gone = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
  fs.writeFileSync(path.join(dir, 'slot-0'), String(gone));
  const free = takeSlot(dir, 1);
  assert.ok(free);
  assert.equal(fs.readFileSync(path.join(dir, 'slot-0'), 'utf8'), String(process.pid));
  assert.equal(takeSlot(dir, 1), null);
  free();
});

test('the exit code and the last lines tell what failed', t => {
  const runner = fileURLToPath(new URL('../test.mjs', import.meta.url)), env = { ...process.env, AUTEUR_TEST_SLOT_DIR: temp(t) };
  const run = (...a) => spawnSync(process.execPath, [runner, ...a], { encoding: 'utf8', env, windowsHide: true, timeout: 60000 });
  const ok = run('benchmark-terminal-state');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /1 of 1 test files passed/);
  assert.equal(run('no-such-test-file').status, 2);
  assert.equal(run('--jobs', '0').status, 2);
});
