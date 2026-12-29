// The mistakes people make fail in the simulator as they fail in the game: against the game's recorded answers, without a game.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.join(import.meta.dirname, '..', '..'), has = file => fs.existsSync(path.join(root, file));
const skip = !has('build/sim/auteur-sim.exe') ? 'the simulator is not built here' : !has('build/sim-data/names.bin') ? 'no local knowledge here: the simulator takes any model for real' : false;

test('at least nine of ten mistakes get the answer of the game', { skip }, () => {
  const r = spawnSync(process.execPath, [path.join(root, 'tools/check/check-sim-truth.mjs'), '--area', 'wrong', '--parts', '3', '--at-least', '90'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 600000 });
  assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-3000));
});
