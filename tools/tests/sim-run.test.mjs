// tools/sim-run.mjs: a simulator of its own for each run, side by side, and nothing left behind. Needs the built simulator.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';

const root = path.join(import.meta.dirname, '..', '..'), built = fs.existsSync(path.join(root, 'build', 'sim', 'auteur-sim.exe'));
const run = code => new Promise(done => {
  let out = '';
  const child = spawn(process.execPath, [path.join(root, 'tools', 'sim-run.mjs'), code, '20'], { cwd: root, windowsHide: true, env: { ...process.env, AUTEUR_SLOT: undefined, AUTEUR_PIPE: undefined, AUTEUR_DATA: undefined } });
  for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { out += t; }); }
  child.on('close', code => done({ code, out, dir: path.join(root, 'build', `sim-run-${child.pid}`) }));
});

test('scripts run side by side, each in a world of its own', { skip: !built && 'the simulator is not built' }, async () => {
  const code = 'const p = await spawn.vehicle("sultan", { inside: false }); log("made"); return (await spawn.recent()).length';
  for (const r of await Promise.all([run(code), run(code), run(code)])) {
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^log \| made$/m); assert.match(r.out, /^=> 1$/m); assert.match(r.out, /^\(\d+ ms, \d+ game calls\)$/m);
    assert.ok(!fs.existsSync(r.dir), 'its folder is gone');
  }
});

// The addon answers about 512 at most in one request, and a script may have made more.
test('a scene of more than 512 things is kept', { skip: !built && 'the simulator is not built' }, async () => {
  const r = await run('const [x, y, z] = await me.pos(); await Promise.all(Array.from({ length: 520 }, (_, i) => spawn.model("prop_am_roadcone_01a", { at: [x + 3 + i % 26, y + Math.floor(i / 26), z] }))); return (await scene.keep("many")).things >= 512');
  assert.equal(r.code, 0, r.out); assert.match(r.out, /^=> true$/m);
});

test('what the simulator does not act out is named', { skip: !built && 'the simulator is not built' }, async () => {
  const r = await run('await native.call("SHAKE_GAMEPLAY_CAM", [1234567, 1]); throw Error("as planned")');
  assert.match(r.out, /^ERROR: .*as planned/m); assert.match(r.out, /not acted out by the simulator, so not shown here: .*SHAKE_GAMEPLAY_CAM/);
});
