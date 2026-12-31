import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PROJECTS, aside, closure, objectKey, store } from '../build-cpp.mjs';

const folder = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-build-cpp-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const put = (dir, f, s) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; };

test('an object is made again for its own source, headers, options and compiler, and for nothing else', t => {
  const d = folder(t), folders = [path.join(d, 'src')];
  const a = put(d, 'src/a.cpp', '#include "deep/one.h"\n#include <vector>\nint a = AUTEUR_X;'), b = put(d, 'src/b.cpp', 'int b;');
  put(d, 'src/deep/one.h', '#pragma once\n  #  include "two.h"'); const two = put(d, 'src/deep/two.h', 'int two;');
  const opts = { folders, flags: ['/O2', '/DAUTEUR_X=1'], compiler: 'c1' }, ka = objectKey(a, opts), kb = objectKey(b, opts);
  assert.deepEqual(closure(a, folders).map(f => path.basename(f)), ['a.cpp', 'one.h', 'two.h']);
  fs.utimesSync(two, new Date(), new Date());
  assert.equal(objectKey(a, opts), ka, 'a new date is no change');
  fs.writeFileSync(two, 'int three;');
  assert.notEqual(objectKey(a, opts), ka, 'a header of a header'); assert.equal(objectKey(b, opts), kb, 'which this one does not include');
  fs.writeFileSync(two, 'int two;'); assert.equal(objectKey(a, opts), ka);
  for (const change of [{ flags: ['/O1', '/DAUTEUR_X=1'] }, { compiler: 'c2' }]) { assert.notEqual(objectKey(a, { ...opts, ...change }), ka); assert.notEqual(objectKey(b, { ...opts, ...change }), kb); }
  const other = { ...opts, flags: ['/O2', '/DAUTEUR_X=2'] };
  assert.notEqual(objectKey(a, other), ka); assert.equal(objectKey(b, other), kb, 'a define of ours it does not use');
});

test('the same sources in another folder have the same key: that is what lets worktrees share', t => {
  const keys = [folder(t), folder(t)].map(d => { const a = put(d, 'src/a.cpp', '#include "h.h"'); put(d, 'src/h.h', 'int h;'); return objectKey(a, { folders: [path.join(d, 'src')], flags: ['/O2', '/I' + d], compiler: 'c' }); });
  assert.equal(keys[0], keys[1]);
});

test('a header whose name is a macro counts every header beside it', t => {
  const d = folder(t), a = put(d, 'a.cpp', '#include WHICH'); put(d, 'x.h', ''); put(d, 'y.inl', '');
  assert.deepEqual(closure(a, [d]).map(f => path.basename(f)), ['a.cpp', 'x.h', 'y.inl']);
});

test('every header of the addon and the capture helper that a source names is found', () => {
  for (const make of Object.values(PROJECTS)) {
    const p = make(), known = new Set(p.programs.flatMap(g => g.sources).flatMap(s => closure(path.join(p.dir, s), p.folders)));
    for (const f of known) for (const [, name] of fs.readFileSync(f, 'utf8').matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) assert.ok([...known].some(k => k.replaceAll('\\', '/').endsWith('/' + name.replace(/^(\.\.\/)+/, ''))), `${f} includes ${name}`);
  }
});

test('the shared objects: what was put is given back, an unknown one is not, and old or too many go', t => {
  const d = folder(t), s = store(path.join(d, 'kept')), from = put(d, 'a.obj', 'object'), to = path.join(d, 'b.obj');
  assert.equal(s.get('aa11', to), false);
  s.put('aa11', from); s.put('bb22', from); assert.equal(s.get('aa11', to), true); assert.equal(fs.readFileSync(to, 'utf8'), 'object');
  assert.ok(fs.readdirSync(path.join(d, 'kept'), { recursive: true }).every(f => !/\.obj\./.test(f)), 'nothing half written stays');
  fs.utimesSync(path.join(d, 'kept/bb/bb22.obj'), new Date(0), new Date(0)); s.tidy();
  assert.equal(s.get('bb22', to), false); assert.equal(s.get('aa11', to), true);
  s.tidy(14, 3); assert.equal(s.get('aa11', to), false);
  assert.equal(store(null).get('aa11', to), false);
});

test('a program that runs is moved aside for a new one, and goes on', { skip: process.platform !== 'win32' }, async t => {
  const d = folder(t), exe = path.join(d, 'helper.exe'); fs.copyFileSync(process.execPath, exe);
  const runs = spawn(exe, ['-e', 'process.stdin.once("data", () => { console.log("still here"); process.exit(0); }); console.log("up")'], { windowsHide: true });
  const said = () => new Promise(r => runs.stdout.once('data', b => r(String(b).trim())));
  assert.equal(await said(), 'up');
  aside(exe); fs.writeFileSync(exe, 'the new one');
  assert.equal(fs.readdirSync(d).length, 2);
  const over = said(), gone = new Promise(r => runs.once('close', r)); runs.stdin.write('x'); assert.equal(await over, 'still here'); await gone;
  aside(exe);
  assert.deepEqual(fs.readdirSync(d), ['helper.exe'], 'the old one goes when nobody runs it');
});
