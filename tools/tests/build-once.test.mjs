// The build that the C++ tests share (tools/lib/build-once.mjs): kept while all it was made of is the same, and only then.
// A batch file stands in for the compiler: it names what it includes the way cl does, and writes its program from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildOnce, buildOnceSync } from '../lib/build-once.mjs';

test('a build is made again when the command, a source, an included file or a library changed', { skip: process.platform !== 'win32' && 'the batch files are for Windows' }, async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-build-once-')), src = path.join(base, 'src');
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const before = process.env.AUTEUR_TEST_BUILDS; process.env.AUTEUR_TEST_BUILDS = path.join(base, 'kept');
  t.after(() => { if (before === undefined) delete process.env.AUTEUR_TEST_BUILDS; else process.env.AUTEUR_TEST_BUILDS = before; });
  fs.mkdirSync(src);
  const file = (name, text) => fs.writeFileSync(path.join(src, name), text);
  file('main.cpp', 'main 1\r\n'); file('deep.h', 'deep 1\r\n'); file('some.lib', 'lib 1\r\n');
  let n = 0;
  // Every test has a folder of its own, with another name each time.
  const make = async ({ flag = '/O1', near = 'near 1', fails = false, sync = false } = {}) => {
    const dir = path.join(base, 'test' + ++n), bat = path.join(dir, 'build.bat'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'near.inc'), near + '\r\n');
    fs.writeFileSync(bat, ['@echo off', 'cd /d "%~dp0"', `rem cl ${flag} "${path.join(src, 'main.cpp')}" /Fe:a.exe /link /LIBPATH:"${src}" some.lib`,
      `echo Note: including file:   ${path.join(src, 'deep.h')}`, 'echo Note: including file:   .\\near.inc', 'echo a warning',
      fails ? 'exit /b 2' : `copy /b "${path.join(src, 'main.cpp')}"+"${path.join(src, 'deep.h')}"+near.inc+"${path.join(src, 'some.lib')}" a.exe >nul`].join('\r\n'));
    const r = sync ? buildOnceSync(bat) : await buildOnce(bat), exe = path.join(dir, 'a.exe');
    return { again: !r.kept, status: r.status, said: r.stdout, made: fs.existsSync(exe) ? fs.readFileSync(exe, 'latin1').trim().split(/\r\n/).join(', ') : null };
  };
  const first = await make();
  assert.deepEqual([first.again, first.status, first.made], [true, 0, 'main 1, deep 1, near 1, lib 1']);
  assert.match(first.said, /a warning/); assert.doesNotMatch(first.said, /including file/);
  for (const sync of [false, true]) assert.deepEqual(await make({ sync }), { ...first, again: false }, 'nothing changed');
  for (const [what, change, made, how] of [
    ['a source', () => file('main.cpp', 'main 2\r\n'), 'main 2, deep 1, near 1, lib 1'],
    ['an included file', () => file('deep.h', 'deep 2\r\n'), 'main 2, deep 2, near 1, lib 1'],
    ['a library', () => file('some.lib', 'lib 2\r\n'), 'main 2, deep 2, near 1, lib 2'],
    ['a file the test wrote beside it', () => {}, 'main 2, deep 2, near 2, lib 2', { near: 'near 2' }],
    ['the command', () => {}, 'main 2, deep 2, near 2, lib 2', { near: 'near 2', flag: '/O2' }]]) {
    change();
    const r = await make(how); assert.deepEqual([r.again, r.made], [true, made], what);
    assert.equal((await make(how)).again, false, what + ': kept again');
  }
  // What failed is not kept, and says so each time.
  for (let i = 0; i < 2; i++) { const r = await make({ fails: true }); assert.deepEqual([r.again, r.status, r.made], [true, 2, null]); assert.match(r.said, /a warning/); }
  // A kept program that was damaged, and a run that wants none kept.
  const kept = path.join(base, 'kept'); for (const d of fs.readdirSync(kept)) fs.appendFileSync(path.join(kept, d, 'a.exe'), 'x');
  assert.equal((await make({ near: 'near 2', flag: '/O2' })).again, true);
  process.env.AUTEUR_TEST_BUILDS = '0';
  assert.equal((await make({ near: 'near 2', flag: '/O2' })).again, true);
});
