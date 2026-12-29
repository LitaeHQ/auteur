// A check that cannot prove its claim in the game it meets (HDR pictures in a game that draws SDR) says so. verify.mjs and
// coverage.mjs must neither count that as shown nor lose what it showed before, and a game that was asked for HDR and draws
// SDR must fail. The real tools run in a folder of their own with two made-up checks; the HDR checks run with a made-up game.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checks as real } from '../../mcp/lang/modules/capture.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('not applicable: counted apart, named, and the earlier proof is kept', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-na-')), env = { ...process.env, AUTEUR_STAGE: 'here' };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const k of Object.keys(env)) if (/^(NODE_TEST_CONTEXT|AUTEUR_(PIPE|DATA|SLOT|PART_TIMES))$/.test(k)) delete env[k];
  const put = (p, body) => { fs.mkdirSync(path.join(dir, path.dirname(p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), body); };
  for (const p of ['tools/check/verify.mjs', 'tools/data/coverage.mjs', 'tools/lib/verify-selection.mjs', 'tools/lib/coverage.mjs', 'tools/lib/core-checks.mjs', 'tools/preflight.mjs']) put(p, fs.readFileSync(path.join(ROOT, p)));
  put('mcp/lang/api.mjs', 'export const API = [{ name: "shot" }];');
  put('mcp/lang/areas.mjs', 'export const isCore = () => true;');
  put('mcp/lang/modules.mjs', `export const MODULE_PROBLEMS = [], API = [{ name: "shot" }];
    export const MODULES = [{ name: "m", checks: [{ name: "light", in: ["game"], code: "LIGHT" }, { name: "zebra", in: ["game"], code: "ZEBRA" }, { name: "dusk", in: ["game"], code: "DUSK" }] }];`);
  put('mcp/lang/host.mjs', `export class LanguageHost {
    constructor() { this.bridge = { hello: { value: { simulator: false } } }; }
    async run(text) {
      const code = text.trim();
      const base = { ok: true, checks: [], logs: [], images: [], calls: 1, methods: [], invoked: ["shot"] };
      if (code === "LIGHT" && process.env.GAME === "bad") return { ...base, ok: false, error: "it draws SDR" };
      if ((code === "LIGHT" && process.env.GAME !== "hdr") || code === "DUSK") return { ...base, value: { notApplicable: "this game draws SDR" } };
      if (code === "LIGHT" || code === "ZEBRA") return { ...base, value: true };
      return { ...base, value: { simulator: false, build: 7, game_build: 7, addon_build: "x", instance: "i", protocol: 4, was: 0, now: 0 } };
    }
  }`);
  const run = (file, args, more = {}) => { const r = spawnSync(process.execPath, [file, ...args], { cwd: dir, env: { ...env, ...more }, encoding: 'utf8', timeout: 300000 }); return { code: r.status, out: r.stdout + r.stderr }; };
  const file = () => { const f = fs.readdirSync(path.join(dir, 'mcp/data')).filter(n => /^verified-\d+\.json$/.test(n)); assert.equal(f.length, 1); return JSON.parse(fs.readFileSync(path.join(dir, 'mcp/data', f[0]), 'utf8')); };
  const last = r => r.out.split(/\r?\n/).findLast(l => / not run here/.test(l)) ?? r.out;

  // In a game with HDR it passes.
  const first = run('tools/check/verify.mjs', ['--only', 'light,zebra'], { GAME: 'hdr' });
  assert.equal(first.code, 0, first.out);
  assert.match(last(first), /^2 passed, 0 failed, 0 not run here\. /);
  const proof = file().checks['m: light'] ?? file().checks.light;
  assert.equal(proof.ok, true);
  // In one without it does not apply: the proof stays, and nothing is counted as passed.
  const alone = run('tools/check/verify.mjs', ['--only', 'light,dusk'], { GAME: 'sdr' });
  assert.equal(alone.code, 2, alone.out);
  assert.match(last(alone), /^0 passed, 0 failed, 0 not run here, 2 not applicable in this game, so not shown by this run: .*light.*dusk\. /);
  const kept = file();
  assert.deepEqual(Object.entries(kept.checks).find(([n]) => /light/.test(n))[1], proof);
  assert.equal(Object.keys(kept.checks).some(n => /dusk/.test(n)), false);
  const told = run('tools/data/coverage.mjs', []);
  assert.match(told.out, /2 not applicable in the game they met last: /);
  assert.match(told.out, /light \(this game draws SDR; passed before, 20/);
  assert.match(told.out, /dusk \(this game draws SDR; NEVER SHOWN\)/);
  // The check is rewritten: what its old text showed is not passed off as shown by the new one.
  const modules = fs.readFileSync(path.join(dir, 'mcp/lang/modules.mjs'), 'utf8');
  put('mcp/lang/modules.mjs', modules.replace('"LIGHT"', '" LIGHT"'));
  run('tools/check/verify.mjs', ['--only', 'light'], { GAME: 'sdr' });
  assert.match(run('tools/data/coverage.mjs', []).out, /light \(this game draws SDR; passed before, [^ ]+, with ANOTHER VERSION of the check\)/);
  assert.match(run('tools/data/coverage.mjs', []).out, /1 rewritten since they ran, not counted: .*light/);
  put('mcp/lang/modules.mjs', modules);
  const mixed = run('tools/check/verify.mjs', ['--only', 'light,zebra'], { GAME: 'sdr' });
  assert.equal(mixed.code, 0, mixed.out);
  assert.match(last(mixed), /^1 passed, 0 failed, 0 not run here, 1 not applicable/);
  // A run in shares adds up: each share keeps what the ones before it showed, and what they did not touch stays.
  put('mcp/lang/modules.mjs', modules.replace(/checks: \[.*\] \}\];/, 'checks: [{ name: "zebra", in: ["game"], code: "ZEBRA" }] }, { name: "n", checks: [{ name: "light", in: ["game"], code: "LIGHT" }] }];'));
  const shares = [1, 2, 3].map(k => run('tools/check/verify.mjs', ['--all', '--part', k + '/3'], { GAME: 'hdr' }));
  for (const r of shares) assert.match(last(r), /^\d+ passed, /, r.out);
  const names = Object.keys(file().checks);
  assert.ok(names.some(n => /zebra/.test(n)) && names.some(n => /light/.test(n)), names.join(' | '));
  assert.equal(shares.reduce((n, r) => n + Number(/^(\d+) passed, (\d+)/.exec(last(r))[1]) + Number(/^(\d+) passed, (\d+)/.exec(last(r))[2]), 0), names.length);
  put('mcp/lang/modules.mjs', modules);
  // A later failure takes the place of the old proof, and it is no longer said not to apply.
  const bad = run('tools/check/verify.mjs', ['--only', 'light'], { GAME: 'bad' });
  assert.equal(bad.code, 1, bad.out);
  const after = file();
  assert.equal(Object.entries(after.checks).find(([n]) => /light/.test(n))[1].ok, false);
  assert.equal(Object.keys(after.notApplicable).some(n => /light/.test(n)), false);
});

test('the HDR checks: an SDR frame is "not applicable" only in a game that was not asked for HDR', async () => {
  const mine = real.filter(c => /^hdr is tone-mapped|^an hdr still/.test(c.name)), AsyncFunction = (async () => {}).constructor;
  assert.equal(mine.length, 2);
  for (const c of mine) for (const wanted of [false, true]) {
    const said = [], sdr = { hdr: { display: false, frames: false, toneMapped: false, kept: { saved: false, why: 'the frame is an SDR one' } }, ms: 1 };
    const r = await new AsyncFunction('shot', 'capture', 'log', 'expect', c.code)(async () => sdr,
      { hdr: async () => ({ screen: false, wanted, watching: wanted, lastColourSpace: wanted ? 0 : -1 }), status: async () => ({ outDir: '.' }) }, () => {}, async (_, ok) => { said.push(ok); });
    assert.match(r.notApplicable, /draws SDR/);
    assert.equal(said.every(Boolean), !wanted, `${c.name}, wanted ${wanted}`);  // verify takes n/a only when every expectation held
  }
});
