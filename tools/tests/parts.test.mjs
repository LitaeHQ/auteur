// Real language registration, Engine.run, facts loader/search and placement index.
// Everything below is synthetic. No network, installed data, simulator or game.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-part-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const source = fileURLToPath(new URL('../../mcp/', import.meta.url));
for (const sub of ['', 'lang', 'lang/modules', 'lang/recipe', 'resident', 'knowledge']) {
  fs.mkdirSync(path.join(tmp, sub), { recursive: true });
  for (const f of fs.readdirSync(path.join(source, sub)).filter(f => f.endsWith('.mjs')))
    fs.copyFileSync(path.join(source, sub, f), path.join(tmp, sub, f));
}
const data = path.join(tmp, 'knowledge/data');
fs.mkdirSync(data);
process.env.AUTEUR_DATA = path.join(tmp, 'data');
delete process.env.AUTEUR_NATIVES;

const prop = (model, [widthM, lengthM, heightM], extra = {}) => ({
  kind: 'object', id: model, name: model, model, widthM, lengthM, heightM, ...extra,
});
const glass = { glass: true, glassBy: 'shader (reflection slot)', glassShaders: 2, shaderCount: 5 };
const records = [
  prop('wall_alpha', [4, 0.3, 2], glass), prop('wall_beta', [0.2, 4, 2], glass),
  prop('wall_fat', [4, 1, 2], glass),
  prop('wall_name', [2, 0.1, 1], { glass: true, glassBy: 'name only', shaderCount: 2 }),
  prop('wall_plain', [2, 0.1, 1], { shaderCount: 3 }), prop('wall_unknown', [0, 0.1, 1], glass),
  prop('neon', [2, 1, 2], { emissiveShaders: 1, shaderCount: 3 }), prop('bulb', [2, 1, 2], { lightSources: 2 }),
  prop('unindexed', [2, 1, 2]), prop('prism', [2, 3, 5]), prop('cube', [1, 1, 1]),
  prop('huge', [600, 300, 240]),
  prop('tower_far', [20, 10, 10], { ...glass, kind: 'building', pos: [1, 0, 0] }),
  prop('tower_near', [20, 10, 10], { ...glass, kind: 'building', pos: [900, 0, 0] }),
  prop('tower_crowd', [10, 10, 10], { kind: 'building' }),
];
fs.writeFileSync(path.join(data, 'facts.json'), JSON.stringify({ records, problems: [], meta: { gameData: { build: 7 } } }));
// More than the default 200 placements precede the interesting one.
const positions = [...Array.from({ length: 205 }, () => [0, 2]), [1, 15], [1, 12], [2, 80]];
const models = ['tower_crowd', 'TOWER_NEAR', 'tower_far'].map(n => [n, 'building', 0, 10]);
const grid = { starts: [0, positions.length], cols: 1, rows: 1, minX: 0, minY: 0, cell: 250 };
fs.writeFileSync(path.join(data, 'instances.json'), JSON.stringify({ count: positions.length, models, grid }));
const bin = Buffer.alloc(28 * positions.length);
positions.forEach(([model, x], i) => {
  const b = i * 28;
  bin.writeFloatLE(x, b); bin.writeUInt32LE(model, b + 12);
  for (const off of [18, 20, 22, 24]) bin.writeUInt16LE(off < 22 ? 1000 : 65535, b + off);
});
fs.writeFileSync(path.join(data, 'instances.bin'), bin);
const load = name => import(pathToFileURL(path.join(tmp, name)).href);
const { Engine } = await load('lang/engine.mjs');
const { GameError } = await load('bridge.mjs');
const { checks, api, install } = await load('lang/modules/prefab_parts.mjs');
const engine = new Engine();
engine.hello = async () => { throw new GameError('offline test'); };
engine.bridge.connect = engine.bridge.request = () => assert.fail('Unexpected bridge use');
async function run(code) {
  const r = await engine.run(code);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.calls, 0);
  assert.equal(r.natives, 0);
  assert.ok(r.invoked.includes('prefab.parts'));
  return r.value;
}
const plan = spec => run('return await prefab.parts(' + JSON.stringify(spec) + ')');
const wall = { query: 'wall', size: [2, null, 1], max: [null, 0.2, null], material: 'glass' };

test('discoverable from the API catalog, with a runnable example and verifier', async () => {
  const k = await engine.know();
  assert.equal(k.search('prefab.parts', { kinds: ['api'] })[0].name, 'prefab.parts');
  for (const c of checks) assert.equal(await run(c.code), true);
  assert.deepEqual(await run(api[0].example), await plan(wall));
});

test('glass evidence, min/max thickness, upright rotation, retry and deterministic top-k', async () => {
  const r = await plan(wall);
  assert.equal(r.state, 'estimated');
  assert.equal(r.visualConfirmed, null);
  assert.deepEqual([r.scanned, r.matched, r.rejected.nameOnlyGlass, r.rejected.material, r.rejected.tolerance, r.rejected.dimensions], [6, 2, 1, 1, 1, 1]);
  assert.deepEqual(r.matches.map(c => c.part), [
    { model: 'wall_alpha', scale: 0.5, rot: [0, 0, 0] }, { model: 'wall_beta', scale: 0.5, rot: [0, 0, 90] },
  ]);
  assert.deepEqual(r.matches[0].deltaM, [0, null, 0]);
  assert.deepEqual(r.matches[1].sizeM, [2, 0.1, 1]);
  assert.equal(r.matches[0].evidence.glassShaders, 2);
  assert.match(r.gaps.join(' '), /not a confirmed window/);
  const retry = await plan({ ...wall, exclude: ['WALL_ALPHA'], limit: 1 });
  assert.equal(retry.rejected.excluded, 1);
  assert.deepEqual(retry.matches, [r.matches[1]]);
  assert.deepEqual((await plan({ ...wall, min: [null, 0.12, null], limit: 1 })).matches, [r.matches[0]]);
  assert.equal((await plan({ ...wall, orient: 'fixed' })).matched, 1);
});

test('a serialized result feeds the actual prefab.build preflight unchanged, without spawning', async () => {
  const { install: build } = await load('lang/modules/prefab.mjs');
  const { part } = (await plan(wall)).matches[1];
  let payload;
  const { globals: { prefab } } = build({ E: engine, Entity: class {}, req: async (name, body) => {
    assert.equal(name, 'assembly.build'); payload = body;
    return { state: 'verified', value: { parts: [] } };
  } });
  await prefab.build({ parts: [{ ...part, name: 'screen', against: 'front' }] });
  assert.deepEqual(payload.parts[0], { name: 'screen', against: 'front', model: 'wall_beta', kind: 'object',
    rotDeg: [0, 0, 90], scale: 0.5, children: [] });
});

test('all six box orders obey the prefab rotation convention; fixed and upright are narrower', async () => {
  const dims = [2, 3, 5];
  for (const size of [[2,3,5], [3,2,5], [2,5,3], [5,3,2], [5,2,3], [3,5,2]]) {
    const spec = { query: 'prism', size, orient: 'any', tolerance: 0 };
    const [c] = (await plan(spec)).matches;
    assert.deepEqual(c.sizeM, size);
    let [x, y, z] = dims;
    const [pitch, roll, yaw] = c.part.rot;
    if (roll) [x, z] = [z, x];
    if (pitch) [y, z] = [z, y];
    if (yaw) [x, y] = [y, x];
    assert.deepEqual([x, y, z], size);
    if (size[2] !== 5) assert.equal((await plan({ ...spec, orient: 'upright' })).matched, 0);
  }
});

test('uniform scale minimizes the worst relative miss, not the average size', async () => {
  const spec = { query: 'cube', size: [1, 1.5, null], orient: 'fixed' };
  const miss = await plan(spec);
  assert.equal(miss.state, 'no-match');
  assert.equal(miss.closest.part, undefined);
  assert.deepEqual(miss.closest.deltaM, [0.2, -0.3, null]);
  assert.equal(miss.closest.errorPct, 20);
  assert.equal((await plan({ ...spec, tolerance: 0.2 })).matches[0].part.scale, 1.2);
  assert.equal((await plan({ ...spec, tolerance: 0.3, min: [1.25, null, null] })).matches[0].part.scale, 1.25);
});

test('hard constraints survive serialization; no rounding through forbidden scales or a narrow slot', async () => {
  const huge = { query: 'huge', size: [1, null, null], orient: 'fixed' };
  const miss = await plan(huge);
  assert.equal(miss.matched, 0);
  assert.equal(miss.closest.scale, 0.002);
  assert.equal(miss.closest.errorPct, 20);
  assert.equal((await plan({ ...huge, min: [0.7,null,null], max: [1.1,null,null] })).rejected.bounds, 1);
  const nearTwo = { query: 'cube', size: [2, null, null], scale: [1, 1.9999] };
  assert.equal((await plan(nearTwo)).matches[0].part.scale, 1.999);
  assert.equal((await plan({ ...nearTwo, tolerance: 0 })).matched, 0);
  // Larger than twice has to be asked for: the default range still ends at 1.99.
  const three = { query: 'cube', size: [3, 3, 3], tolerance: 0.01 };
  assert.equal((await plan(three)).matched, 0);
  const [big] = (await plan({ ...three, scale: [1, 5] })).matches;
  assert.equal(big.part.scale, 3); assert.deepEqual(big.sizeM, [3, 3, 3]);
  await assert.rejects(plan({ ...three, scale: [1, 20.1] }), /at most 20/);
});

test('the nearest real placement wins, not the building record or first 200 placements', async () => {
  const spec = { kind: 'building', size: [2, 1, 1], material: 'glass', near: [0,0,500], within: 20 };
  const r = await plan(spec);
  assert.equal(r.rejected.placement, 1);
  assert.equal(r.matches.length, 1);
  assert.equal(r.matches[0].part.model, 'tower_near');
  assert.deepEqual(r.matches[0].placement, { pos: [12,0,0], distanceM: 12 });
  assert.match(r.gaps.join(' '), /does not prove availability/);
  assert.equal((await plan({ ...spec, within: 11 })).state, 'no-match');
});

test('light emission, light sources, name clues and unavailable data stay distinct', async () => {
  const ask = { size: [2,1,2], material: 'light' };
  assert.deepEqual((await plan(ask)).matches.map(c => c.part.model), ['bulb']);
  assert.deepEqual((await plan({ ...ask, material: 'emissive' })).matches.map(c => c.part.model), ['neon']);
  assert.equal((await plan({ ...ask, query: 'unindexed' })).state, 'unavailable');
  assert.equal((await plan({ ...ask, query: 'not_here_ever' })).state, 'no-match');
  const offline = install({ know: async () => null, GtaError: Error }).into.prefab;
  assert.equal((await offline.parts(ask)).state, 'unavailable');
  const noIndex = install({ know: async () => ({ kindNames: () => ['building'], all: () => records }), E: engine, GtaError: Error }).into.prefab;
  assert.equal((await noIndex.parts({ size: [1,1,1], kind: 'building', near: [1,2] })).state, 'unavailable');
});

test('malformed constraints fail before any query, including NaN and sparse arrays', async () => {
  for (const extra of ['min:[1,1,1], max:[1,0.5,1]', 'size:[1,,2]', 'size:[NaN,1,1]', 'size:[null,null,null]',
    'material:"toString"', 'kind:"vehicle"', 'scale:[0,1]', 'scale:[1,21]', 'scale:[.2001,.2009]', 'near:[2,3]',
    'within:50', 'orient:"almost"', 'tolerance:Infinity', 'limit:0', 'exclude:[,]', 'maxx:[2,3,4]', 'query:"  "']) {
    const r = await engine.run('return await prefab.parts({size:[1,2,3],' + extra + '})');
    assert.equal(r.ok, false, extra);
    assert.match(r.error, /prefab\.parts(?::| has no option)/);
    assert.equal(r.calls, 0);
  }
});

test('seeded comparison against exhaustive search over every allowed scale for 100 constrained boxes', async () => {
  let seed = 894;
  const next = n => ((seed = (1664525 * seed + 1013904223) >>> 0) % n) + 1;
  const dims = [2,3,5];
  for (let trial = 0; trial < 100; trial++) {
    const size = [next(40)/10, next(60)/10, next(100)/10];
    const min = [null, next(25)/10, null], max = [next(40)/10, null, null];
    const r = await plan({ query: 'prism', size, min, max, orient: 'fixed', tolerance: 0.25 });
    let best = Infinity;
    for (let tick = 1; tick <= 1990; tick++) {
      const actual = dims.map(n => n * tick / 1000);
      if (actual[1] < min[1] || actual[0] > max[0]) continue;
      best = Math.min(best, Math.max(...actual.map((n, i) => Math.abs(n - size[i]) / size[i])));
    }
    const candidate = r.matches[0] || r.closest;
    if (best === Infinity) assert.equal(candidate, undefined);
    else assert.ok(Math.abs(candidate.errorPct - best * 100) < 0.00051, 'trial ' + trial);
    assert.equal(r.matched, Number(best <= 0.25 + 1e-12));
  }
});

test('MCP help and run expose the offline plan through stdio', { timeout: 300000 }, async () => {
  // Always use a private, nonexistent endpoint, even if a game is running.
  const child = spawn(process.execPath, [path.join(tmp, 'server.mjs')], {
    cwd: tmp, env: { ...process.env, AUTEUR_PIPE: path.join(tmp, 'no-addon.sock') }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const reader = createInterface({ input: child.stdout });
  try {
    const tools = [['help', { goal: 'prefab.parts' }], ['run', { code: api[0].example }]];
    for (const [id, [name, args]] of tools.entries())
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: id+1, method: 'tools/call', params: { name, arguments: args } }) + '\n');
    const answers = new Map();
    for await (const line of reader) {
      const row = JSON.parse(line);
      assert.equal(row.error, undefined);
      assert.ok(!row.result.isError, line);
      answers.set(row.id, row.result.content[0].text);
      if (answers.size === tools.length) break;
    }
    assert.match(answers.get(1), /prefab\.parts/);
    assert.match(answers.get(2), /wall_alpha/);
    assert.match(answers.get(2), /0 request\(s\) to the game carrying 0 native call/);
  } finally {
    // Windows cannot remove tmp while the server still runs in it, so wait for exit before after() deletes it.
    reader.close();
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve));
    child.stdin.end();
    const kill = setTimeout(() => child.kill(), 5000);
    await exited;
    clearTimeout(kill);
  }
});
