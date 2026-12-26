// One offline entry point. No sync, game launch, live verify, network fetch or agent.
//   node tools/preflight.mjs
//   node tools/preflight.mjs --windows --expect <full-commit> [--sdk-from <local ViceHook repository>]
// A supplied local object store allows an empty linked worktree to use the exact SDK pin.
// In a nonempty export, compare every build input instead; never merge or overwrite files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const sdk = 'upstream/vicehook';
const database = 'data/natives-1794606036.json';
const gitEnv = { ...process.env, GIT_ALLOW_PROTOCOL: 'file', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete gitEnv[key];
const git = (cwd, ...args) => execFileSync('git', ['--no-optional-locks', ...args], { cwd, env: gitEnv, encoding: 'utf8' }).trim();

export function candidate(cwd, expect) {
  const sha = git(cwd, 'rev-parse', '--verify', 'HEAD');
  if (expect !== sha) throw Error('Expected the full candidate SHA ' + expect + '; got ' + sha);
  if (git(cwd, 'status', '--porcelain', '--ignore-submodules=none'))
    throw Error('Review worktree is not clean. Use a separate clean checkout; do not reset local changes.');
  return sha;
}

function directory(dir) {
  const info = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw Error('Expected a real directory, not a link or file: ' + dir);
  return !!info;
}

// gen.mjs chooses the first native db in data/. Reject shadow files, including untracked
// headers. A directory without .git is *not* a submodule: git -C there finds Auteur itself.
export function checkSdk(cwd, source) {
  const pin = /^160000 commit ([a-f0-9]+)\t/.exec(git(cwd, 'ls-tree', 'HEAD', '--', sdk))?.[1];
  if (!pin) throw Error('No pinned ViceHook gitlink in this candidate.');
  const dest = path.join(cwd, sdk);
  directory(path.join(cwd, 'upstream'));
  const empty = !directory(dest) || !fs.readdirSync(dest).length;
  if (fs.existsSync(path.join(dest, '.git'))) {
    if (git(dest, 'rev-parse', 'HEAD') !== pin) throw Error('ViceHook checkout does not match ' + pin);
    source = dest;
  }
  if (!source) throw Error('Missing or unverified ViceHook ' + pin + '. Use a recursive clone or --sdk-from <local ViceHook repository>.');
  const files = git(source, 'ls-tree', '-r', '-z', pin, '--', 'sdk/inc', database).split('\0').filter(Boolean);
  const expected = new Map();
  for (const row of files) {
    const m = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/.exec(row);
    if (!m || m[2].split('/').some(part => !/^[\w+-][\w.+-]*$/.test(part))) throw Error('Unexpected ViceHook build input');
    expected.set(m[2], m[1]);
  }
  if (!expected.has('sdk/inc/main.h') || !expected.has(database)) throw Error('Incomplete SDK pin ' + pin);
  if (!empty) {
    for (const sub of ['sdk', 'sdk/inc', 'data']) {
      if (!directory(path.join(dest, sub))) throw Error('Incomplete ViceHook export. Use a fresh worktree.');
    }
    const headers = dir => {
      for (const e of fs.readdirSync(path.join(dest, dir), { withFileTypes: true })) {
        const name = dir + '/' + e.name;
        if (e.isDirectory()) headers(name);
        else if (!e.isFile() || !expected.has(name)) throw Error('Unexpected SDK input: ' + name);
      }
    };
    headers('sdk/inc');
    if (fs.readdirSync(path.join(dest, 'data')).some(f => /^natives-\d+\.json$/i.test(f) && 'data/' + f !== database))
      throw Error('Multiple simulator native databases. Use a clean checkout.');
  }
  for (const [file, blob] of expected) {
    const out = path.join(dest, file);
    const bytes = execFileSync('git', ['cat-file', 'blob', blob], { cwd: source, env: gitEnv, maxBuffer: 64 * 1024 * 1024 });
    if (empty) {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, bytes, { flag: 'wx' });
    } else {
      const lf = b => b.toString('latin1').replaceAll('\r\n', '\n');
      if (!fs.lstatSync(out, { throwIfNoEntry: false })?.isFile() || lf(fs.readFileSync(out)) !== lf(bytes))
        throw Error('Missing or changed ViceHook input: ' + file);
    }
  }
  return pin;
}

export function exclusive(lock, run) {
  let fd;
  try { fd = fs.openSync(lock, 'wx'); }
  catch (e) {
    if (e.code === 'EEXIST') e.message += '. Another preflight may be active. Check its PID; never steal the lock.';
    throw e;
  }
  try {
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, started: new Date().toISOString() }));
    return run();
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

export function preflight(args, cwd = root) {
  const { values: opt } = parseArgs({ args, options: {
    windows: { type: 'boolean' }, expect: { type: 'string' }, 'sdk-from': { type: 'string' }, help: { type: 'boolean' },
  } });
  if (opt.help) return console.log('node tools/preflight.mjs [--expect FULL_SHA] [--windows [--sdk-from LOCAL_VICEHOOK_REPO]]\nWindows requires --expect. Builds the addon, simulator and capture helper here; tests only the simulator. No game install.');
  if (opt['sdk-from'] !== undefined && (!opt.windows || !opt['sdk-from'])) throw Error('--sdk-from needs --windows and a local repository');
  if (opt.windows && (!opt.expect || process.platform !== 'win32')) throw Error('--windows requires Windows and --expect FULL_SHA');
  const slot = 'preflight-' + process.pid;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(AUTEUR_|VICEHOOK_SDK$|NODE_TEST_CONTEXT$)/i.test(k)));
  env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-' + slot : path.join(os.tmpdir(), 'auteur-' + slot);
  const step = (bin, ...argv) => {
    console.log('>', bin === process.execPath ? 'node' : bin, ...argv);
    const r = spawnSync(bin, argv, { cwd, env, stdio: 'inherit' });
    if (r.error) throw r.error;
    if (r.status !== 0) throw Error(argv.join(' ') + ' failed: ' + (r.signal || r.status));
  };
  const node = (...argv) => step(process.execPath, ...argv);
  const run = () => {
    console.log('Offline preflight', process.version, opt.expect === undefined ? '' : candidate(cwd, opt.expect));
    if (opt.windows) console.log('ViceHook:', checkSdk(cwd, opt['sdk-from']));
    const tests = fs.readdirSync(path.join(cwd, 'tools/tests')).filter(f => f.endsWith('.test.mjs')).sort();
    if (!tests.length) throw Error('No portable tests found');
    // Pass concrete filenames: shell glob expansion differs between Windows and Unix.
    node('--test', ...tests.map(f => 'tools/tests/' + f), 'tools/bench/review.test.mjs');
    node('tools/check/check-journey.mjs');
    node('tools/bench/blind.mjs', '--dry');
    node('tools/acceptance/car-from-buildings.mjs', '--dry');
    if (opt.windows) {
      env.AUTEUR_SLOT = slot;
      env.AUTEUR_NATIVES = path.join(cwd, sdk, database);
      const build = file => step('cmd.exe', '/d', '/c', file);
      build('addon\\build.bat');
      node('tools/check/verify-build.mjs');
      build('tools\\sim\\build.bat');
      node('tools/check/verify.mjs', '--sim', '--only', 'palette:');
      build('capture\\build.bat');
      console.log('Palette simulator passed; capture helper built, not tested. Slot:', slot);
    }
    if (opt.expect !== undefined) candidate(cwd, opt.expect);
    console.log('Portable checks passed. No live game or visual validation.');
  };
  return opt.windows ? exclusive(path.join(os.tmpdir(), 'auteur-preflight.lock'), run) : run();
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { preflight(process.argv.slice(2)); }
  catch (e) { console.error('Preflight stopped:', e.message); process.exitCode = 1; }
}
