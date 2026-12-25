import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { current, digest, inputs } from '../sim/inputs.mjs';

test('the simulator is compiled again when anything it is made of changed, and only then', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-sim-inputs-')), out = path.join(dir, 'build/sim');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  const made = ['tools/sim/sim.cpp', 'tools/sim/ext/a.inc', 'tools/sim/build.bat', 'tools/sim/gen.mjs', 'addon/src/json.h', 'addon/src/engine/engine.h', 'upstream/vicehook/sdk/inc/main.h', 'upstream/vicehook/data/natives-1.json'];
  for (const f of made) put(f, f);
  put('addon/src/auteur.cpp', 'not part of the simulator');
  assert.deepEqual(inputs(dir), [...made].sort());
  assert.equal(current(out, dir), false, 'never built');
  for (const f of ['ViceHook.dll', 'auteur-sim.exe']) put('build/sim/' + f, '');
  assert.equal(current(out, dir), false, 'no record of what it was built from');
  put('build/sim/inputs.sha256', digest(dir));
  assert.equal(current(out, dir), true);
  fs.utimesSync(path.join(dir, made[0]), new Date(), new Date());
  put('addon/src/auteur.cpp', 'changed');
  assert.equal(current(out, dir), true, 'a date or an unrelated source does not count');
  for (const f of made) { put(f, 'changed'); assert.equal(current(out, dir), false, f); put(f, f); assert.equal(current(out, dir), true, f); }
  put('tools/sim/ext/b.inc', ''); assert.equal(current(out, dir), false, 'a new extension');
  fs.rmSync(path.join(dir, 'tools/sim/ext/b.inc'));
  process.env.AUTEUR_FULL = '1'; t.after(() => delete process.env.AUTEUR_FULL);
  assert.equal(current(out, dir), false, 'asked for');
});
