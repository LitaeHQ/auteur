// What a script does besides what it was asked is in its answer, in one form (mcp/lang/besides.mjs); what it was asked is not
// told again. In the simulator, with the built addon.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const built = fs.existsSync(path.resolve(import.meta.dirname, '../../build/sim/auteur-sim.exe')), skip = !built && 'the simulator is not built';
let sim, engine;
before(async () => { if (!built) return; sim = await (await import('../sim/session.mjs')).startSim(); engine = new (await import('../../mcp/lang/engine.mjs')).Engine(); });
after(async () => { await sim?.stop(); });
const also = async code => { const r = await engine.run(code, { timeoutMs: 30000 }); assert.ok(r.ok, r.error); return (r.also ?? []).join('\n'); };

test('the player put into a new car, and the car from before gone, are told; a seat that was asked for is not', { skip }, async () => {
  assert.match(await also('await spawn.vehicle("emerus")'), /^spawn\.vehicle: the player sits in emerus .* was on foot\.$/);
  const second = await also('await spawn.vehicle("bogan")');
  assert.match(second, /the car made for the player before \(veh:\d+\) was removed/); assert.match(second, /sits in bogan .* before it was emerus/);
  assert.equal(second.split('\n').length, 2, 'each thing once: ' + second);
  assert.doesNotMatch(await also('await spawn.vehicle("emerus", { inside: true })'), /sits in/);
});

test('others that are moved or let go are told', { skip }, async () => {
  assert.match(await also('const c = await me.vehicle(), p = await spawn.ped("a_m_x_aa_daywear_casual_mixed_mid_00"); await c.put(p, "driver");'), /whoever sat in that seat .* was put in seat/);
  assert.match(await also('const p = await spawn.ped("a_m_x_aa_daywear_casual_mixed_mid_00", { hold: true }), q = await p.pos(); await p.goTo([q[0] + 2, q[1], q[2]], { seconds: 2 }).catch(() => {});'), /held in place, and were let go/);
});

test('what no call says of itself is seen all the same: a call that hurts the player and moves them, by its author unmentioned', { skip }, async () => {
  const { Besides } = await import('../../mcp/lang/besides.mjs'), was = Besides.prototype.after;
  // The same script, told to the watcher as a call that is not there for it.
  Besides.prototype.after = function (call, args) { return was.call(this, 'spawn.model', args, false); };
  try {
    const text = await also('await me.leave().catch(() => {}); const p = await me.pos(); await me.teleport([p[0] + 300, p[1]]); await me.setHealth(Math.round(await me.health() / 2));');
    assert.match(text, /the player is \d+ m from where they were/); assert.match(text, /the player is hurt: health/);
  } finally { Besides.prototype.after = was; }
});

test('harm that comes a while after the call is told at the end', { skip }, async () => {
  await engine.run('await me.heal();'); const other = new (await import('../../mcp/lang/engine.mjs')).Engine();
  const late = new Promise(r => setTimeout(r, 1200)).then(() => other.run('await me.setHealth(Math.round(await me.health() / 2));'));
  assert.match(await also('const p = await me.pos(); await world.explode([p[0] + 60, p[1], p[2]]); await sleep(3000);'), /the player is hurt: health/);
  assert.ok((await late).ok);
});

test('others who are hurt or lose their seat are told, and not when that was asked for (switched on)', { skip }, async () => {
  process.env.AUTEUR_OTHERS = '1';
  try {
    assert.equal(await also('const p = await me.pos(), a = await spawn.ped("a_m_x_aa_daywear_casual_mixed_mid_00", { at: [p[0] + 30, p[1], p[2]] }); await a.name("ann-others");'), '');
    assert.equal(await also('await (await entity("ann-others")).setHealth(150);'), '');
    assert.match(await also('const p = await (await entity("ann-others")).pos(); await world.explode(p); await sleep(500);'), /(?:dead or wrecked|hurt or damaged) since the script began: .*"ann-others"/);
    assert.equal(await also('await (await entity("ann-others")).delete()'), '');
  } finally { delete process.env.AUTEUR_OTHERS; }
});

test('a script that only asks, moves the player as asked or removes what it made has nothing to add', { skip }, async () => {
  assert.equal(await also('return [await me.pos(), (await world.peds(30)).length]'), '');
  assert.equal(await also('const p = await me.pos(); await me.teleport([p[0] + 50, p[1]])'), '');
  assert.equal(await also('const c = await spawn.vehicle("bogan", { inside: false }); await c.delete()'), '');
});
