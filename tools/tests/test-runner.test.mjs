import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { behindShims, longFirst, select, takeSlot, runFile } from '../test.mjs';
import { shareable, settings, startServer } from '../lib/test-server.mjs';

const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-slots-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('shards share every file out once', () => {
  const files = Array.from({ length: 11 }, (_, i) => `tools/tests/t${i}.test.mjs`);
  assert.deepEqual([1, 2, 3].flatMap(k => select(files, [], k + '/3')).sort(), [...files].sort());
  assert.deepEqual(select(files, ['t3', 't10']), [files[3], files[10]]);
  for (const bad of ['0/3', '4/3', '1', 'a/b']) assert.throws(() => select(files, [], bad), /--shard/);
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
  const run = (...a) => spawnSync(process.execPath, [runner, ...a], { encoding: 'utf8', env, windowsHide: true, timeout: 300000 });
  const ok = run('benchmark-terminal-state');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /1 of 1 test files passed/);
  assert.equal(run('no-such-test-file').status, 2);
  assert.equal(run('--jobs', '0').status, 2);
});

test('the files that took longest go first, and one nobody has timed before them', () => {
  assert.deepEqual(longFirst(['a/one.mjs', 'a/two.mjs', 'a/new.mjs', 'a/three.mjs'], { 'one.mjs': 5, 'two.mjs': 90, 'three.mjs': 5 }), ['a/new.mjs', 'a/two.mjs', 'a/one.mjs', 'a/three.mjs']);
});

test('the program behind a stand-in is found, and only where the stand-in adds nothing', t => {
  const d = temp(t), at = (...p) => path.join(d, ...p), put = (f, text = '') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  put(at('real', 'ffmpeg.exe')); put(at('real', 'ffprobe.exe')); put(at('own', 'ffprobe.exe'));
  put(at('shims', 'ffmpeg.exe')); put(at('shims', 'ffmpeg.shim'), `path = "${at('real', 'ffmpeg.exe')}"\r\n`);
  put(at('shims', 'ffprobe.exe')); put(at('shims', 'ffprobe.shim'), `path = "${at('real', 'ffprobe.exe')}"\nargs = -hide_banner\n`);
  assert.deepEqual(behindShims(['ffmpeg'], at('shims')), [at('real')]);
  assert.deepEqual(behindShims(['ffprobe'], at('shims')), [], 'it adds arguments');
  assert.deepEqual(behindShims(['ffmpeg', 'nothing'], [at('own'), at('real'), at('shims')].join(path.delimiter)), [], 'the real one is first already');
  fs.rmSync(at('real', 'ffmpeg.exe'));
  assert.deepEqual(behindShims(['ffmpeg'], at('shims')), [], 'what it names is gone');
});

test('files that share a server have a session of their own in it; one with other surroundings has no part in it', async t => {
  const base = { ...process.env, AUTEUR_OFFLINE: '1' }, server = await startServer(base), dir = temp(t);
  t.after(() => server.end());
  assert.ok(server.alive, server.said());
  const nobody = id => process.platform === 'win32' ? '\\\\.\\pipe\\auteur-nobody-' + id + process.pid : path.join(dir, id);
  const env = { ...base, ...server.env, AUTEUR_BENCH: '1', AUTEUR_PIPE: nobody('a'), AUTEUR_DATA: path.join(dir, 'absent') };
  assert.equal(shareable(env), server.env.AUTEUR_TEST_SERVER);
  for (const [why, other] of Object.entries({ 'a data folder that is there': { AUTEUR_DATA: dir }, 'a setting the run does not have': { AUTEUR_NATIVES: dir }, 'not metered': { AUTEUR_BENCH: undefined }, 'no server': { AUTEUR_TEST_SERVER: undefined } }))
    assert.equal(shareable({ ...env, ...other }), null, why);
  if (process.platform === 'win32') assert.equal(shareable({ ...env, AUTEUR_PIPE: server.env.AUTEUR_TEST_SERVER }), null, 'a pipe somebody listens on');
  assert.equal(settings(env), settings(base));
  // Two clients at once, as different processes. What one starts, the other does not see, and it ends with its client.
  const client = code => new Promise(done => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', `const { call, close } = await import(${JSON.stringify(new URL('../mcp-call.mjs', import.meta.url).href)});\n${code}\nclose();`], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; p.stdout.setEncoding('utf8').on('data', d => { out += d; if (/ready/.test(out)) p.ready?.(); }); p.stderr.on('data', d => { out += d; });
    p.on('close', () => done(out)); client.last = p; p.isReady = new Promise(r => { p.ready = r; });
  });
  const first = client(`await call('run', { code: 'while (true) await sleep(50)', background: 'mine' }); console.log((await call('routines', {})).content[0].text); console.log('ready'); await new Promise(r => process.stdin.once('data', r)); process.stdin.destroy();`);
  const a = client.last; t.after(() => a.kill()); await a.isReady;
  assert.match(await client(`console.log((await call('routines', {})).content[0].text); const r = await call('help', { goal: 'Vehicle.paint' }); console.log(r._meta.requests, r.content[0].text.slice(0, 300));`), /No background routines\.\s+0 vehicle\.paint\(/);
  a.stdin.write('go\n');
  assert.match(await first, /mine: running/);
  assert.match(await client(`console.log((await call('routines', {})).content[0].text)`), /No background routines/);
  assert.equal(server.said(), '');
});

test('a program that asks for more memory than a test may have ends by itself, and the file says so', { skip: process.platform !== 'win32' && 'only Windows holds the limit' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-memory-')), file = path.join(dir, 'hog.mjs'), run = path.join(dir, 'run.mjs');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  // 1.2 GB in all, under a limit of 0.5 GB that only the process in between gets.
  fs.writeFileSync(file, 'const all = []; for (let i = 0; i < Number(process.env.PIECES); i++) all.push(Buffer.alloc(100 * 2 ** 20, 1)); console.log("took " + all.length);');
  const url = f => JSON.stringify(new URL(f, import.meta.url).href);
  fs.writeFileSync(run, `import { limitMemory } from ${url('../lib/memory-limit.mjs')}; import { runFile } from ${url('../test.mjs')};
    const no = limitMemory(512 * 2 ** 20); console.log(JSON.stringify([no, await runFile(process.argv[2], process.env)]));`);
  const ask = pieces => JSON.parse(spawnSync(process.execPath, [run, file], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PIECES: String(pieces) } }).stdout);
  const [no, small] = ask(1); assert.equal(no, null); assert.equal(small.code, 0); assert.match(small.text, /took 1/);
  const [, big] = ask(12); assert.notEqual(big.code, 0); assert.match(big.text, /TOO MUCH MEMORY/); assert.doesNotMatch(big.text, /took/);
});

test('a run goes on in one hidden console, and ends when who started it is gone', { skip: process.platform !== 'win32' && 'only Windows has these consoles' }, async t => {
  const runner = fileURLToPath(new URL('../test.mjs', import.meta.url)), dir = temp(t), alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const p = spawn(process.execPath, [runner, 'plan-', '--jobs', '1'], { env: { ...process.env, AUTEUR_TEST_SLOT_DIR: dir }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '', first; const one = new Promise(done => { first = done; });
  p.stdout.setEncoding('utf8').on('data', d => { out += d; if (/^pass /m.test(out)) first(); });
  await one;
  let owner = 0; while (!owner) { try { owner = Number(fs.readFileSync(path.join(dir, 'slot-0'), 'utf8')); } catch { /* between two files */ } await new Promise(r => setTimeout(r, 5)); }
  assert.notEqual(owner, p.pid, 'the run has a program of its own');
  p.kill();
  while (alive(owner)) await new Promise(r => setTimeout(r, 20));
  assert.doesNotMatch(out, /test files passed/);
});

test('a file that never ends is stopped, fails and says so', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-hang-')), file = path.join(dir, 'hangs.mjs');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(file, 'setInterval(() => {}, 1000);');
  const r = await runFile(file, process.env, 500);
  assert.notEqual(r.code, 0); assert.match(r.text, /This file hung/);
});
