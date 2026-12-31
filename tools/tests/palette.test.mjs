// Run real scripts through Engine.run; only the addon protocol is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';

const panel = '0x1:0x1', twin = '0x2:0x1', sign = '0x3:0x1';
const initial = (entity, neon = false) => {
  const group = neon ? '0xB' : '0xA';
  return { entity, shaderGroup: group, sharedShaderGroup: group, modelKey: group, drawable: group,
    clonedInstance: false, perInstance: { canCloneShaderGroup: true }, shaderCount: 2,
    shaders: [0, 1].map(index => ({
      index, hash: '0x6' + index, name: index ? 'standard' : neon ? 'standard_emissive' : 'standard_glass_breakable', role: index ? 'surface' : neon ? 'emissive' : 'glass',
      params: neon && !index ? [{ hash: '0x7AB0FD74', decoded: true, value: [1, 0, 0] }] : [],
      textures: [{ bound: true, paramHash: '0xC8E8C282', texObj: '0xD' + index }],
    })) };
};

// One worker, as in normal MCP use. Each scene swaps in a fresh synthetic world.
const engine = new Engine();
function scene(panelCount) {
  const io = { shared: false, operations: [], writes: [], restores: [], spawns: [], removals: [] };
  const db = new Map([[panel, initial(panel)], [twin, initial(twin)], [sign, initial(sign, true)]]);
  if (panelCount) for (const m of [db.get(panel), db.get(twin)]) {
    m.shaderCount = panelCount;
    m.shaders = Array.from({ length: panelCount }, (_, index) => ({ ...structuredClone(m.shaders[0]), index }));
  }
  const originals = structuredClone(db);
  engine._helloKey = String(Number(engine._helloKey) + 1);
  engine.hello = async () => ({ simulator: true, player: 'stub', protocol: 4 });
  engine.bridge = {
    connect: async () => {}, notices: [], noticesTold: 0, clock: () => Date.now(), after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
    async request(name, body) {
      io.operations.push(name);
      const ok = value => ({ state: 'verified', value: structuredClone(value) });
      const e = body.entity, m = db.get(e);
      if (name === 'materials.overrides') {
        const overrides = [...db.values()].filter(x => x.clonedInstance).map(x => ({ scope: 'per_instance', entity: x.entity }));
        if (io.shared) overrides.push({ scope: 'model_shared' });
        return ok({ count: overrides.length, overrides });
      }
      if (name === 'materials.inspect') {
        io.onRead?.(m);
        return ok(m);
      }
      if (name === 'materials.set') {
        io.writes.push(body);
        m.clonedInstance = true;
        m.shaderGroup = '0xCD';
        if (io.sim) m.sharedShaderGroup = m.shaderGroup;
        const changes = body.shader.map(i => {
          const s = m.shaders[i];
          if (body.texture) {
            const t = s.textures[0];
            t.texObj = '0xFF';
            return { shaderIndex: i, paramHash: t.paramHash, askedTexObj: '0xFF', afterTexObj: t.texObj, confirmed: true };
          }
          const p = s.params[0];
          p.value = body.color.slice(0, 3);
          return { shaderIndex: i, paramHash: p.hash, after: p.value, confirmed: true };
        });
        const r = ok({ entity: e, path: 'stub', scope: 'per_instance', clonedInstance: true,
          confirmed: changes.length, changedCount: changes.length, changes, source: { texObj: '0xFF' } });
        io.onWrite?.(m, r);
        return r;
      }
      if (name === 'materials.restore') {
        io.restores.push(e);
        if (io.restoreFails === e) throw new Error('restore failed');
        if (io.restoreLies !== e) db.set(e, structuredClone(originals.get(e)));
        return ok({ restored: 1, stale: 0, failed: 0, remaining: 0 });
      }
      if (name === 'spawn') {
        io.spawns.push(body);
        return { cells: ['0x' + (body.pos[2] < 0 ? 100 + io.spawns.length : io.spawns.length), '0x1'] };
      }
      if (name === 'entity.delete') {
        io.removals.push(e);
        return ok({ deleted: !io.deletionFails });
      }
      throw new Error('unexpected request ' + name);
    },
  };
  const execute = code => engine.run(`
    me.pos = async () => [0, 0, 0];
    const a = entity("${panel}"), b = entity("${twin}"), n = entity("${sign}");
    ${code}`);
  const run = async code => {
    const result = await execute(code);
    assert.equal(result.ok, true, result.error);
    return result.value;
  };
  return { io, db, run, execute, engine };
}
const pink = '{ target: a, shader: "glass", color: "pink" }';
const neon = '{ target: n, shader: 0, color: [0,128,255] }';
const apply = (edits, controls = '[]') => 'return await materials.palette([' + edits + '], { apply: true, controls: ' + controls + ' });';
const undo = r => 'return await materials.undoPalette(' + JSON.stringify(r.undo) + ');';

test('preview is read-only and discloses swatch aliases, not an exact RGB promise', async () => {
  const { run, io } = scene();
  const r = await run(`return await materials.palette([${pink}, ${neon}], {controls: [b]})`);
  assert.equal(r.state, 'planned');
  assert.equal(r.undo, null);
  assert.equal(r.edits[0].confirmed, null);
  assert.equal(r.controls[0].unchanged, null);
  assert.deepEqual(r.edits[0].swatch.labels, ['pink', 'hotpink', 'magenta']);
  assert.ok(io.operations.every(op => ['materials.inspect', 'materials.overrides'].includes(op)));
});
test('all inputs checked before writes, including merged selectors and control aliases', async () => {
  const { run, execute, io, db } = scene();
  for (const bad of ['color: "constructor"', 'color: "#FF888870"', 'color: [-1,0,1]', 'color: "blue", scope: "shared"']) {
    assert.equal((await execute(apply(pink + ', { target: n, shader: 0, ' + bad + ' }'))).ok, false);
  }
  assert.equal((await execute('return await materials.palette([' + pink + '], {apply:"perhaps"})')).ok, false);
  for (const code of [
    apply(pink + ', ' + pink), apply(pink + ', {target:n, shader:["emissive", "glass"], color:"red"}'),
    apply(pink, '[a]'), apply(pink, '[n]'), apply(pink, '[b,b]'),
  ]) assert.equal((await run(code)).state, 'refused');
  io.shared = true;
  assert.equal((await run(apply(pink))).state, 'refused');
  io.shared = false;
  db.get(panel).perInstance.canCloneShaderGroup = false;
  assert.equal((await run(apply(neon + ',' + pink))).state, 'refused');
  db.get(sign).clonedInstance = true;
  assert.equal((await run(apply(neon))).state, 'refused');
  assert.deepEqual(io.writes, []);
  assert.deepEqual(io.spawns, []);
});
test('incomplete or unbound data cannot select an unrelated texture or fallback', async () => {
  const { run, db, io } = scene();
  db.get(panel).shaders[0].textures[0].paramHash = '0xBAD';
  db.get(sign).shaders[0].params[0].decoded = false;
  const r = await run(apply(pink + ',' + neon));
  assert.equal(r.state, 'refused');
  assert.match(r.problems.join(), /DiffuseTex.*emissive/);
  assert.deepEqual(io.writes, []);
});
test('public simulator check drives both routes on one object and cleans up', async () => {
  const { run, io } = scene();
  io.sim = true;
  const check = MODULES.find(m => m.name === 'palette').checks.find(c => c.in.includes('sim'));
  assert.equal(await run(check.code), true);
  assert.equal(io.writes.length, 3);
  assert.ok(io.writes.every(x => x.scope === 'instance'));
  assert.deepEqual(io.restores, [sign, panel]);
  assert.equal(io.removals.length, 5);
});
test('a same-model control checks isolation, not visual colour; persisted token restores once', async () => {
  const { run, execute, io } = scene();
  const r = await run(apply(pink, '[b]'));
  assert.equal(r.state, 'verified');
  assert.equal(r.edits[0].changed, true);
  assert.equal(r.edits[0].after, '0xFF');
  assert.equal(r.visualConfirmed, null);
  assert.equal(r.isolationConfirmed, true);
  assert.equal((await run(undo(r))).state, 'verified');
  assert.equal((await execute(undo(r))).ok, false);
  assert.deepEqual(io.restores, [panel]);
});
test('large palettes keep undo and isolation evidence ahead of MCP truncation', async () => {
  const { run } = scene(40);
  const r = await run(apply(pink, '[b]'));
  assert.equal(r.state, 'verified');
  assert.equal(r.edits.length, 40);
  // MCP cuts pretty-printed results at 14,000 characters. Test without its optional array shortening.
  const text = JSON.stringify(r, null, 1);
  assert.ok(text.length > 14000);
  const shown = text.slice(0, 14000);
  assert.ok(shown.includes(r.undo));
  assert.match(shown, /"isolationConfirmed": true/);
  assert.match(shown, /"visualConfirmed": null/);
  assert.equal((await run(undo(r))).state, 'verified');
});
test('a hidden emissive RGB is routed by hash; an unrelated edit blocks destructive undo', async () => {
  const { run, io, db } = scene();
  db.get(sign).shaders[0].role = 'unknown';
  const r = await run(apply(neon));
  assert.equal(r.state, 'verified');
  assert.equal(r.isolationConfirmed, null);
  assert.equal(r.edits[0].route, 'emissive_constant');
  assert.deepEqual(r.edits[0].after, [0, 0.502, 1]); // script serialization rounds to three decimals
  db.get(sign).shaders[1].textures[0].texObj = '0xC0';
  assert.equal((await run(undo(r))).state, 'partial');
  assert.deepEqual(io.restores, []);
});
test('failed or partial write rolls back even if the reply was lost', async () => {
  for (const inject of [
    () => { throw new Error('reply lost'); },
    (_, r) => { r.value.confirmed = 0; },
    (_, r) => { r.value.changes = []; },
    (_, r) => { r.state = 'partial'; },
    (m, r) => { m.shaders[0].params[0].value = [1, 1, 1]; },
  ]) {
    const { run, io } = scene();
    io.onWrite = inject;
    const r = await run(apply(neon));
    assert.equal(r.ok, false);
    assert.equal(r.rollback.ok, true);
    assert.equal(r.undo, null);
    assert.deepEqual(io.restores, [sign]);
  }
});
test('a later target can invalidate an earlier success; retry undoes only what is safe', async () => {
  const { run, io, db } = scene();
  io.onWrite = m => {
    if (m.entity === panel) db.get(sign).shaders[0].params[0].value = [1, 1, 1];
  };
  const r = await run(apply(neon + ', ' + pink, '[b]'));
  assert.equal(r.state, 'partial');
  assert.equal(r.edits[0].confirmed, false);
  assert.deepEqual(r.rollback.pending, [sign]);
  assert.deepEqual(io.restores, [panel]);
  db.get(sign).shaders[0].params[0].value = [0,128/255,1];
  assert.equal((await run(undo(r))).ok, true);
  assert.deepEqual(io.restores, [panel, sign]);
});
test('a changed control cannot pass and is never itself modified during rollback', async () => {
  const { run, io, db } = scene();
  io.onWrite = () => { db.get(twin).shaders[1].textures[0].texObj = '0xCC'; };
  const r = await run(apply(pink, '[b]'));
  assert.equal(r.ok, false);
  assert.equal(r.isolationConfirmed, false);
  assert.equal(r.controls[0].unchanged, false);
  assert.deepEqual(io.restores, [panel]);
});
test('shared override or failed release is retryable; a successful reply is not a readback', async () => {
  const { run, io } = scene();
  const r = await run(apply(neon));
  io.shared = true;
  assert.equal((await run(undo(r))).state, 'partial');
  assert.deepEqual(io.restores, []);
  io.shared = false;
  io.restoreFails = sign;
  assert.equal((await run(undo(r))).state, 'partial');
  io.restoreFails = null;
  io.restoreLies = sign;
  assert.equal((await run(undo(r))).state, 'partial');
  io.restoreLies = null;
  assert.equal((await run(undo(r))).state, 'verified');
});
test('unconfirmed temporary source deletion stays visible', async () => {
  const { run, io } = scene();
  io.deletionFails = true;
  const r = await run(apply(pink));
  assert.equal(r.state, 'partial');
  assert.ok(r.temporarySource);
  assert.match(r.problems.join(), /temporary swatch/);
  assert.equal(r.rollback.ok, true);
});
test('the setter cannot vouch for a different source or a shared edit', async () => {
  for (const inject of [
    (_, r) => { r.value.source.texObj = '0xABC'; },
    (_, r) => { r.value.scope = 'model_shared'; },
    (_, r) => { r.value.changes[0].shaderIndex = 99; },
  ]) {
    const { run, io } = scene();
    io.onWrite = inject;
    const r = await run(apply(pink));
    assert.equal(r.ok, false);
    assert.equal(r.rollback.ok, true);
    assert.equal(r.edits[0].confirmed, false);
  }
});
test('a later worker world cannot reuse an old token', async () => {
  const { run, execute, io, engine } = scene();
  const r = await run(apply(neon));
  engine._helloKey += '1';
  assert.equal((await execute(undo(r))).ok, false);
  assert.deepEqual(io.restores, []);
});
test('a control that changes before undo is reported, not restored', async () => {
  const { run, io, db } = scene();
  const r = await run(apply(pink, '[b]'));
  db.get(twin).shaders[0].textures[0].texObj = '0xC0';
  const u = await run(undo(r));
  assert.equal(u.state, 'partial');
  assert.match(u.problems.join(), /control differs/);
  assert.equal(u.undo, null);
  assert.deepEqual(io.restores, [panel]);
});
test('concurrent palettes in one language host cannot both claim an entity', async () => {
  const { run, io } = scene();
  const r = await run(`
    const edit = () => materials.palette([${neon}], { apply: true });
    const [first, second] = await Promise.allSettled([edit(), edit()]);
    return [first.status, second.status, (await materials.undoPalette(first.value)).ok];`);
  assert.deepEqual([...r], ['fulfilled', 'rejected', true]);
  assert.equal(io.writes.length, 1);
});
