// A lamp for filming: how strong it is follows from how far it hangs, its whites are whites, and in a simulator of this
// test's own it goes with a car, is refused where the request makes no sense, and is let go with its script unless it stays.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { DAY, intensityFor, kelvin, lampColour } from '../../mcp/lang/modules/lamp.mjs';

const root = path.resolve(import.meta.dirname, '../..'), slot = `lamp-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`);
let sim, host, run, no;
before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f), path.join(dir, f));
  process.env.AUTEUR_SLOT = slot;
  sim = await (await import('../sim/session.mjs')).startSim();
  host = new (await import('../../mcp/lang/host.mjs')).LanguageHost();
  run = async code => { const r = await host.run(code, { timeoutMs: 30000 }); assert.ok(r.ok, r.error); return r.value; };
  no = async (code, says) => { const r = await host.run(code, { timeoutMs: 30000 }); assert.ok(!r.ok, `${code} was taken: ${JSON.stringify(r.value)}`); assert.match(r.error, says, code); };
});
after(async () => { await sim?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('the same brightness from twice as far takes four times the light', () => {
  assert.equal(intensityFor(1, DAY.fromM), DAY.intensity);
  assert.ok(Math.abs(intensityFor(1, DAY.fromM * 2) / DAY.intensity - 4) < 1e-9);
  assert.ok(Math.abs(intensityFor(0.25, DAY.fromM * 2) / DAY.intensity - 1) < 1e-9);
});

test('a white by word or temperature: candles are red, noon is white, shade is blue', () => {
  assert.deepEqual(kelvin(6600), [1, 1, 1]);
  const [warm, cool] = [lampColour('3200K', 'x', Error), lampColour('cool', 'x', Error)];
  assert.ok(warm[0] === 1 && warm[1] > warm[2] && warm[2] < 0.6, warm.join());
  assert.ok(cool[2] === 1 && cool[0] < 1, cool.join());
  assert.deepEqual(lampColour('warm white', 'x', Error), kelvin(3000));
  assert.deepEqual(lampColour('#ff0000', 'x', Error), [1, 0, 0]);
  assert.throws(() => lampColour('900000K', 'x', Error), /1500K to 12000K|unknown colour/);
});

test('a lamp on a driver goes with the car, and goes out with its script', async () => {
  const r = await run(`
    const car = await spawn.vehicle("bogan", { inside: false }), p = await spawn.ped("s_m_x_aa_officeworkermid_00", { hold: true });
    await car.put(p, "driver");
    const a = await lamp.on(p, { colour: "warm" }), c0 = await car.pos();
    await car.setPos([c0[0] + 30, c0[1], c0[2]]); await sleep(300);
    const c1 = await car.pos(), [l] = await lamp.list();
    return { a, car: car.handle, moved: c1.map((v, i) => v - c0[i]), lit: l.at.map((v, i) => v - a.at[i]), frames: l.frames };`);
  assert.equal(r.a.state, 'dispatched', 'a drawn light has no record to read back');
  assert.equal(r.a.with, r.car, 'the lamp goes with the car, not with the head');
  assert.equal(r.a.distanceM, 0.9);
  assert.ok(r.moved[0] > 20 && r.lit.every((v, i) => Math.abs(v - r.moved[i]) < 0.6), JSON.stringify(r));
  assert.ok(r.frames > 5);
  assert.deepEqual(await run('return await lamp.list()'), [], 'it was let go with its script');
});

test('stay keeps it for the next script, which can change it and put it out', async () => {
  await run('await lamp.on(await me.pos(), { stay: true, brightness: 0.5 }); await lamp.on(me, { colour: "red" })');
  const r = await run('const [l, more] = await lamp.list(), set = await lamp.set(l, { brightness: 1, on: false }); return { more: !!more, l, set, off: await lamp.off(l), again: await lamp.off(l), left: await lamp.list() }');
  assert.equal(r.more, false);
  assert.equal(r.set.state, 'verified');
  assert.equal(r.set.on, false);
  assert.ok(Math.abs(r.set.intensity / r.l.intensity - 2) < 0.01, 'brightness 1 is twice 0.5 at the same distance');
  assert.equal(r.off.out, 1);
  assert.equal(r.again.over, true);
  assert.deepEqual(r.left, []);
});

test('it ends by itself after its seconds, and with what it is on', async () => {
  assert.deepEqual(await run('await lamp.on(me, { seconds: 0.5 }); await until(async () => !(await lamp.list()).length, { timeout: 5000 }); return await lamp.list()'), []);
  assert.deepEqual(await run('const car = await spawn.vehicle("bogan", { inside: false }); await lamp.on(car, { from: "above" }); await car.delete(); await until(async () => !(await lamp.list()).length, { timeout: 8000 }); return await lamp.list()'), []);
});

test('what makes no sense is refused, and says what to give', async () => {
  await no('await lamp.on(undefined)', /person, a vehicle, a thing or a point/);
  await no('await lamp.on(me, { from: "north" })', /front, left, right/);
  await no('await lamp.on(await me.pos(), { from: "left" })', /hangs right there/);
  await no('await lamp.on(me, { brightness: -1 })', /brightness is 0 to 100/);
  await no('await lamp.set(1, {})', /say what changes/);
  await no('await lamp.off(undefined)', /names nothing/);
  await no('for (let i = 0; i < 9; i++) await lamp.on(me)', /8 lamps are on already/);
  assert.deepEqual(await run('return await lamp.list()'), [], 'a script that failed leaves none');
});
