import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { candidate, checkSdk, exclusive, preflight } from '../preflight.mjs';

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur preflight '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();

test('a linked checkout uses only the pinned local SDK blobs, not newer or private files', t => {
  const tmp = scratch(t), src = path.join(tmp, 'SDK source'), root = path.join(tmp, 'review');
  const dest = path.join(root, 'upstream/vicehook'), db = 'data/natives-1794606036.json';
  fs.mkdirSync(path.join(src, 'sdk/inc'), { recursive: true });
  fs.mkdirSync(path.join(src, 'data'));
  fs.mkdirSync(root);
  git(src, 'init', '-q');
  fs.writeFileSync(path.join(src, 'sdk/inc/main.h'), 'pinned\n');
  fs.writeFileSync(path.join(src, db), '{}');
  fs.writeFileSync(path.join(src, 'private.txt'), 'not a build input');
  git(src, 'add', '.');
  git(src, 'commit', '-qm', 'SDK');
  const pin = git(src, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(src, 'sdk/inc/main.h'), 'wrong version');
  git(src, 'commit', '-qam', 'newer');
  git(root, 'init', '-q');
  git(root, 'update-index', '--add', '--cacheinfo', '160000,' + pin + ',upstream/vicehook');
  git(root, 'commit', '-qm', 'pin');
  const wanted = git(root, 'rev-parse', 'HEAD');
  fs.mkdirSync(dest, { recursive: true });
  assert.throws(() => candidate(root, pin), /full candidate SHA/);
  assert.throws(() => checkSdk(root), /Missing or unverified/);
  assert.equal(checkSdk(root, src), pin);
  assert.equal(fs.readFileSync(path.join(dest, 'sdk/inc/main.h'), 'utf8'), 'pinned\n');
  assert.equal(fs.existsSync(path.join(dest, 'private.txt')), false);
  assert.equal(fs.readFileSync(path.join(src, 'sdk/inc/main.h'), 'utf8'), 'wrong version');
  assert.equal(candidate(root, wanted), wanted);
  assert.equal(checkSdk(root, src), pin);
  fs.writeFileSync(path.join(dest, 'sdk/inc/main.h'), 'pinned\r\n');
  assert.equal(checkSdk(root, src), pin);
  fs.writeFileSync(path.join(dest, db), 'different');
  assert.throws(() => checkSdk(root, src), /Missing or changed/);
  assert.equal(fs.readFileSync(path.join(dest, db), 'utf8'), 'different');
  fs.writeFileSync(path.join(dest, 'data/natives-1.json'), '{}');
  assert.throws(() => checkSdk(root, src), /Multiple simulator/);
  fs.writeFileSync(path.join(root, 'uncommitted.txt'), 'user work');
  assert.throws(() => candidate(root, wanted), /not clean/);
});

test('release gate refuses concurrent preflights and releases its lock on failure', t => {
  const lock = path.join(scratch(t), 'gate.lock');
  assert.throws(() => exclusive(lock, () => {
    assert.equal(JSON.parse(fs.readFileSync(lock)).pid, process.pid);
    assert.throws(() => exclusive(lock, () => assert.fail()), { code: 'EEXIST' });
    assert.ok(fs.existsSync(lock));
    throw Error('build failed');
  }), /build failed/);
  assert.equal(exclusive(lock, () => 'ok'), 'ok');
  assert.ok(!fs.existsSync(lock));
});

test('portable CLI stops at a failed step, isolates the game pipe and rejects live options', t => {
  const dir = scratch(t), script = path.join(dir, 'tools/preflight.mjs');
  fs.mkdirSync(path.join(dir, 'tools/tests'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tools/bench'));
  fs.mkdirSync(path.join(dir, 'tools/check'));
  fs.copyFileSync(new URL('../preflight.mjs', import.meta.url), script);
  fs.writeFileSync(path.join(dir, 'tools/tests/demo.test.mjs'), 'if (process.env.AUTEUR_PIPE === "live" || process.env.VICEHOOK_SDK) process.exit(1);');
  fs.writeFileSync(path.join(dir, 'tools/bench/review.test.mjs'), '');
  fs.writeFileSync(path.join(dir, 'tools/check/check-journey.mjs'), 'process.exit(7)');
  const env = { ...process.env, AUTEUR_PIPE: 'live', VICEHOOK_SDK: 'foreign SDK' };
  const r = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /check-journey.mjs failed: 7/);
  assert.doesNotMatch(r.stdout, /blind\.mjs|passed\. No live/);
  assert.throws(() => preflight(['--all'], dir), /Unknown option/);
  assert.throws(() => preflight(['--windows'], dir), /requires Windows and --expect/);
  assert.throws(() => preflight(['--sdk-from', 'somewhere'], dir), /needs --windows/);
});
