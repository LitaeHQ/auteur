// node tools/check/check-journey.mjs -- no game, simulator, SDK or local data required.
// Deterministic trips exercise the language module. Then exercise the real language
// entry point, including batch decoding and evidence, with a read-only test bridge.
import assert from 'node:assert/strict';
import { install, checks } from '../../mcp/lang/modules/journey.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { orient } from '../../mcp/lang/assist.mjs';
import { RUNNING } from '../tests/fake-bridge.mjs';

const origin = [0,0,4], a = [50,0,4], b = [50,60,4];
function fixture(frames, opts = {}) {
  let ms = 0, index = 0, current;
  const tasks = [], stops = [], reads = [];
  class Ped {
    constructor(handle) { this.handle = handle; }
    async isPlayer() { return opts.player ?? false; }
    async drive(car, params) {
      tasks.push({ driver: this.handle, car: car.handle, ...params });
      if (opts.throwDrive) throw new Error('test dispatch');
      ms += opts.driveMs || 0;
      return { driving: 'car', moving: opts.moving ?? true, retried: false };
    }
    async stopDriving() { stops.push(this.handle); if (opts.throwStop) throw new Error('test stop'); }
  }
  class Vehicle {
    handle = 'vehicle';
    async model() { return 'road car'; }
    async driver() { return current?.swapped ? other : driver; }
    async seats() { return opts.empty ? [] : [{ seat: 0, ped: rider }]; }
  }
  const car = new Vehicle(), driver = new Ped('driver'), other = new Ped('other'), rider = new Ped('passenger');
  const E = { resolve: async (kind, name, { strict }) => {
    assert.equal(kind, 'place'); assert.ok(strict);
    if (name === 'ambiguous') throw Error('ambiguous');
    return { name: 'West pier', pos: name === 'flat' ? [1,2] : a };
  } };
  const ctx = { E, Ped, Vehicle, GtaError: Error, s: opts.session || {}, handleOf: async p => p.handle,
    files: { modelRecord: () => ({ type: opts.kind || 'car' }) },
    deg: r => (r*180/Math.PI+360)%360, sleep: async n => { ms += n; },
    calls: async batch => {
      reads.push(batch.length);
      const f = current = frames[Math.min(index++, frames.length-1)];
      if (f.error) throw Error(f.error);
      ms += f.delay || 0;
      return batch.map(({ name, args: [e, seat] }) => {
        switch (name) {
          case 'GET_ENTITY_COORDS': return f.pos || origin;
          case 'GET_ENTITY_SPEED': return f.speed ?? 0;
          case 'GET_ENTITY_HEADING': return (f.heading ?? 0)*Math.PI/180;
          case 'DOES_ENTITY_EXIST': return f.gone !== e.handle;
          case 'IS_ENTITY_DEAD': return f.dead === e.handle;
          case 'GET_PED_IN_VEHICLE_SEAT':
            assert.equal(e, car);
            if (seat === -1) return f.swapped ? other : driver;
            assert.equal(seat, 0); return f.lost ? null : rider;
          default: assert.fail(name);
        }
      });
    } };
  const { journey } = install(ctx, () => ms).globals;
  return { car, driver, rider, journey, tasks, stops, reads,
    drive: (route, o) => journey.drive(driver, car, route, o), watch: (route, o) => journey.watch(driver, car, route, o) };
}

{
  const f = fixture([{}]);
  const p = await f.journey.plan(['pier', { at: b, radiusM: 10 }]);
  assert.deepEqual(p.places, ['West pier', null]);
  assert.equal(p.warnings.length, 1);
  assert.deepEqual((await f.journey.plan(p.stops)).stops, p.stops);
  const target = [...b];
  const pending = f.journey.plan(['pier', target]);
  target[1] = 100;
  assert.deepEqual((await pending).stops[1].at, b);
  for (const stops of [[], [a,'ambiguous'], [a,'flat'], [a,[0,0]], [a,[0,NaN,0]], [a,[1e100,2,3]], [a,a],
    [a,[80,0,4]], Array(17).fill(a), [a,{ at: b, raduisM: 3 }], [a,{ at: b, radiusM: -1 }]])
    await assert.rejects(f.drive(stops));
  for (const o of [{speedKmh: NaN}, {speedKmh: 0}, {style: 'unknown'}, {passenger: f.driver}, {everyMs: 1}, {timeoutMs: 0}])
    await assert.rejects(f.drive([a],o));
  await assert.rejects(f.watch([a],{speedKmh: 50}), /unknown option/);
  assert.equal(f.tasks.length + f.reads.length, 0);
  for (const options of [{player: true}, {kind: 'plane'}, {kind: 'unknown'}, {empty: true}]) {
    const bad = fixture([{}], options);
    await assert.rejects(bad.drive([a],{ passenger: bad.rider }));
    assert.equal(bad.tasks.length, 0);
  }
  console.log('pass  full-route preflight, named places, snapshot inputs, overlap, occupant and vehicle gates');
}
{
  const f = fixture([{ heading: 350 },{ pos: [41,0,4], speed: 9, heading: 10 },{ pos: [42,0,4] },
    { pos: b, speed: 0, heading: 85 }, { pos: b, speed: 5 }, { pos: b }, { pos: b, delay: 1500 }, { pos: b }]);
  const r = await f.drive([a,b],{passenger: f.rider, speedKmh: 38});
  assert.equal(r.state, 'verified');
  assert.equal(r.reached, 2);
  assert.equal(r.legs[0].maxTurnDeg, 20);
  assert.equal(r.legs[0].sampledM, 41);
  assert.equal(r.legs[1].maxTurnDeg, 85);
  assert.equal(r.legs[1].settledMs, 750);
  assert.equal(r.legs[1].samples, 7); // high speed resets the clock; so does a telemetry gap
  assert.ok(f.reads.every(n => n === 11));
  assert.deepEqual(f.tasks.map(t => [t.to,t.speedKmh]), [[a,38],[b,38]]);
  assert.deepEqual(f.stops, []);
  const w = fixture([{}, {pos: a, speed: 8}, {pos: a}, {pos: b, speed: 7}],{player:true});
  assert.equal((await w.watch([a,b],{settleMs:0})).arrived,true);
  assert.equal(w.tasks.length + w.stops.length, 0);
  const quiet = fixture([{}, {pos:a}], {moving:false});
  assert.ok((await quiet.drive([a])).arrived); // readback, not the initial motion flag
  console.log('pass  ordered stops, 3D travel, wrapped heading, dwell resets, passenger seat and read-only watch');
}
{
  const cases = [
    [[{pos:a}], 'already_inside'], [[{}, {pos:a, swapped:true}], 'driver_changed'],
    [[{}, {pos:a, lost:true}], 'passenger_lost'], [[{}, {gone:'vehicle'}], 'vehicle_gone'],
    [[{}, {gone:'driver'}], 'driver_gone'], [[{}, {dead:'vehicle'}], 'vehicle_wrecked'],
    [[{}, {dead:'driver'}], 'driver_dead'], [[{}, {pos:a, speed:NaN}], 'invalid_readback'],
    [[{}, {pos:[NaN,0,4]}], 'invalid_readback'], [[{}, {error:'sensor'}], 'read_error'],
    [[{}, {speed:20}], 'stalled'], [[{}, {pos:[50,0,40]}], 'stalled'],
    [[{}, {pos:a, speed:10}], 'timeout'], [[{}, {pos:a, delay:2200}], 'timeout'],
  ];
  for (const [frames, reason] of cases) {
    const f = fixture(frames);
    const r = await f.drive([{at:a,settleMs:750},b],{passenger: f.rider, timeoutMs: 2000, stallMs: 1000});
    assert.equal(r.reason, reason, JSON.stringify({frames,r}));
    assert.equal(r.arrived, false);
    assert.equal(r.reached, 0);
    assert.equal(f.tasks.length, reason === 'already_inside' ? 0 : 1);
    assert.equal(f.stops.length, ['driver_changed','already_inside'].includes(reason) ? 0 : 1);
  }
  const f = fixture([{}, {pos:a}, {pos:a}, {lost:true}], {throwStop:true});
  const r = await f.drive([a,b], {passenger: f.rider});
  assert.equal(r.reached,1);
  assert.equal(r.state,'partial');
  assert.equal(r.reason,'passenger_lost');
  assert.equal(r.stopTask,'unconfirmed');
  assert.match(r.warnings.at(-1), /test stop/);
  const d = fixture([{}], {throwDrive:true});
  assert.equal((await d.drive([a])).reason, 'dispatch_error');
  assert.equal(d.stops.length,0);
  const late = fixture([{}], {driveMs: 3000});
  assert.equal((await late.drive([a],{timeoutMs: 1000})).reason,'timeout');
  const soon = fixture([{}], {session:{deadline:Date.now()+5000}});
  assert.equal((await soon.drive([a])).reason, 'script_deadline');
  assert.equal(soon.tasks.length,0);
  const busy = fixture([{}, {pos:a}]);
  const race = await Promise.allSettled([busy.drive([a]),busy.drive([a])]);
  assert.equal(race.filter(x => x.status === 'fulfilled' && x.value.arrived).length,1);
  assert.match(race.find(x => x.status === 'rejected').reason.message,/active/);
  assert.equal((await busy.drive([a])).reason, 'already_inside'); // lock released
  console.log('pass  speed-only, wrong level, missed stop, seat loss, stalled, timeouts, failure cleanup and concurrency');
}

// Synthetic wire replies only. There is deliberately no game pipe or SDK in this test.
{
  const e = new Engine();
  const catalog = [
    ['DOES_ENTITY_EXIST','bool','entity'], ['IS_ENTITY_DEAD','bool','entity'],
    ['GET_PED_IN_VEHICLE_SEAT','entity','entity','int'], ['GET_ENTITY_COORDS','vector3','entity','bool'],
    ['GET_ENTITY_SPEED','float','entity'], ['GET_ENTITY_HEADING','float','entity'],
  ];
  for (const [name,ret,...params] of catalog) {
    const n = { name,ret,params,id:String(e.natives.list.length+1) };
    e.natives.byName.set(name,n); e.natives.list.push(n);
  }
  e.natives.meta = {};
  e.hello = async () => ({ protocol:4, player:'0x7:0x0' });
  e.know = async () => null;
  e.learned = { isStopped() {}, endings() {}, ran() {} };
  const bits = n => { const buf=Buffer.alloc(4); buf.writeFloatLE(n); return buf.readUInt32LE(); };
  let frame = 0;
  e.bridge = { ...RUNNING, notices:[], noticesTold:0, connect:async () => {}, request:async (op,params) => {
    if (op === 'entity.resolve') {
      const car = params.entity === 'cab';
      return { value: {kind:car?'vehicle':'ped', handle:car?'0x2:0x0':'0x1:0x0'} };
    }
    assert.equal(op,'batch');
    assert.equal(params.steps.length,8);
    const pos = frame++ ? a : origin;
    const values = [[1],[0],[1,0],[bits(pos[0]),bits(pos[2])],[bits(5)],[0]];
    return {results:params.steps.map(step => ({ok:true,result:{cells:values[Number(step.id)-1]}}))};
  } };
  assert.match(await orient(e,'journey.watch'), /Read-only/);
  const planned = await e.run(checks[0].code);
  assert.equal(planned.value,true, planned.error);
  assert.ok(planned.invoked.includes('journey.plan'));
  const r = await e.run('return await journey.watch(await entity("driver"), await entity("cab"), [[50,0,4]], { settleMs:0, everyMs:100 })');
  assert.equal(r.ok,true,r.error);
  assert.equal(r.value.arrived,true,JSON.stringify(r.value));
  assert.equal(r.value.legs[0].last.speedKmh,18);
  assert.equal(r.value.legs[0].sampledM,50);
  assert.ok(r.invoked.includes('journey.watch'));
  assert.equal(frame,2);
  console.log('pass  help and Engine.run: plan, typed entities, batched telemetry, measured watch result and invocation evidence');
}
