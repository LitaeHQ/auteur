// End-to-end performance benchmark for Auteur against the simulator.
//
// Measures:
//   - Cold first calls (worker start, connect, hello, first run, cold help, cold find)
//   - Warm help(goal) / help(entry) and find() latency
//   - Fixed per-script overhead (no-op and knowledge-only scripts)
//   - Representative scripts from real agent sessions and verification checks:
//       wall time (ms), script requests (calls), pipe messages (wire), game frames elapsed, native calls
//   - Large response throughput (large batch > 64 KB) and parked-wait overhead
//
// Usage:
//   node tools/bench/bench-perf.mjs                       run and print table
//   node tools/bench/bench-perf.mjs --save file.json      also write raw JSON results
//   node tools/bench/bench-perf.mjs --compare before.json print before -> after comparison
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { startSim } from '../sim/session.mjs';

const args = process.argv.slice(2);
const argOf = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const savePath = argOf('--save');
const comparePath = argOf('--compare');

const sim = await startSim();
const { LanguageHost } = await import('../../mcp/lang/host.mjs');
const { Bridge } = await import('../../mcp/bridge.mjs');

const pingTicks = async () => (await sim.bridge.request('ping')).ticks;

async function measureHost(host, label, fn, { iterations = 1, setup } = {}) {
  let totalMs = 0, totalCalls = 0, totalWire = 0, totalFrames = 0, totalNatives = 0;
  for (let i = 0; i < iterations; i++) {
    if (setup) await setup(host);
    const wire0 = await host.ask('requests').catch(() => 0);
    const ticks0 = await pingTicks();
    const t0 = performance.now();
    const res = await fn(host);
    const ms = performance.now() - t0;
    const ticks1 = await pingTicks();
    const wire1 = await host.ask('requests').catch(() => wire0);
    if (res && typeof res === 'object' && 'ok' in res) {
      if (!res.ok) throw new Error(`${label} failed: ${res.error}`);
      if (res.value === false) throw new Error(`${label} returned false (logs: ${JSON.stringify(res.logs)})`);
      totalCalls += res.calls || 0;
      totalNatives += res.natives || 0;
    }
    totalMs += ms;
    totalWire += Math.max(0, wire1 - wire0);
    totalFrames += Math.max(0, ticks1 - ticks0);
  }
  return {
    name: label,
    iterations,
    ms: Number((totalMs / iterations).toFixed(2)),
    calls: Number((totalCalls / iterations).toFixed(2)),
    wire: Number((totalWire / iterations).toFixed(2)),
    frames: Number((totalFrames / iterations).toFixed(2)),
    natives: Number((totalNatives / iterations).toFixed(1)),
  };
}

async function measureCold(label, fn) {
  const host = new LanguageHost();
  try {
    const ticks0 = await pingTicks();
    const t0 = performance.now();
    const res = await fn(host);
    const ms = performance.now() - t0;
    const ticks1 = await pingTicks();
    const wire = await host.ask('requests').catch(() => 0);
    if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
      throw new Error(`${label} failed: ${res.error}`);
    }
    return {
      name: label,
      iterations: 1,
      ms: Number(ms.toFixed(2)),
      calls: res && typeof res === 'object' && 'calls' in res ? res.calls : 0,
      wire,
      frames: Math.max(0, ticks1 - ticks0),
      natives: res && typeof res === 'object' && 'natives' in res ? (res.natives || 0) : 0,
    };
  } finally {
    if (host.worker) { await host.worker.terminate(); host.worker = null; }
  }
}

const rows = [];

try {
  // ---- 1. Cold first calls (fresh worker each) ----
  rows.push(await measureCold('cold: run noop', h => h.run('return 1')));
  rows.push(await measureCold('cold: run me.pos()', h => h.run('return await me.pos()')));
  rows.push(await measureCold('cold: help(goal)', h => h.ask('orient', { goal: 'spawn 20 actors in a line facing me, never flee' })));
  rows.push(await measureCold('cold: find("cheetah")', h => h.ask('find', { args: { query: 'cheetah' } })));

  // ---- 2. Warm worker ----
  const host = new LanguageHost();
  try {
    // Warm up connection, natives DB, and knowledge base
    await host.run('await facts.schema("vehicle"); return await me.pos()');

    // ---- Fixed per-script overhead ----
    rows.push(await measureHost(host, 'fixed: noop (x10)', h => h.run('return 1'), { iterations: 10 }));
    rows.push(await measureHost(host, 'fixed: facts-only (x5)',
      h => h.run('return (await facts.query("vehicle", { where: { type: "car", price: ["<", 150000] }, sort: "-topSpeedKmh", limit: 3 })).map(r => r.id)'),
      { iterations: 5 }));

    // ---- Warm help / find ----
    rows.push(await measureHost(host, 'warm: help(goal)', h => h.ask('orient', { goal: 'put me in the passenger seat and let the plane fly itself' }), { iterations: 3 }));
    rows.push(await measureHost(host, 'warm: help("spawn.peds")', h => h.ask('orient', { goal: 'spawn.peds' }), { iterations: 5 }));
    rows.push(await measureHost(host, 'warm: find("cheetah")', h => h.ask('find', { args: { query: 'cheetah' } }), { iterations: 3 }));
    rows.push(await measureHost(host, 'warm: find("field", place)', h => h.ask('find', { args: { query: 'field', kind: 'place', limit: 7 } }), { iterations: 5 }));

    // ---- Representative scripts (from archive + verify checks) ----
    rows.push(await measureHost(host, 'script: me.pos + me.heading',
      h => h.run('return [await me.pos(), await me.heading()]'), { iterations: 3 }));

    rows.push(await measureHost(host, 'script: me.info + me.where',
      h => h.run('const i = await me.info(); const w = await me.where(); return i.exists && w.areas.length >= 0 && (await me.distance(i.pos)) < 1'), { iterations: 3 }));

    rows.push(await measureHost(host, 'script: game.status + clock',
      h => h.run('const s = await game.status(); const c = await game.clock(); await game.setClock((c.hours + 3) % 24, 15); const d = await game.clock(); await game.setClock(c.hours, c.minutes); return typeof s.build === "number" && (d.minutes === 15 || d.minutes === 16)'), { iterations: 3 }));

    rows.push(await measureHost(host, 'script: world-state bundle',
      h => h.run('return [await game.clock(), await native.GET_NEXT_WEATHER_TYPE_HASH_NAME(), await cam.status(), (await world.scan({ radius: 140 })).vehicles.length, await me.pos()]'), { iterations: 3 }));

    rows.push(await measureHost(host, 'script: parallel reads (5x)',
      h => h.run('return await Promise.all([me.pos(), me.heading(), me.health(), game.clock(), cam.status()])'), { iterations: 3 }));

    rows.push(await measureHost(host, 'script: spawn vehicle + seats',
      h => h.run('const car = await spawn.vehicle("emerus"); const seats = await car.seats(); await expect("I drive it", async () => (await me.seat()) === -1); await me.enter(car, "passenger"); const seat = await me.seat(); const type = await car.type(); const f = await car.facts(); const left = await me.leave(); const recent = await spawn.recent(); const gone = await car.delete(); return seats.length >= 2 && seat === 0 && type === "car" && !!f && left.onFoot && recent.length >= 1 && gone.deleted'),
      { iterations: 2 }));

    rows.push(await measureHost(host, 'script: wardrobe + body',
      h => h.run('const [piece] = await facts.find("black mini skirt",{kinds:["clothing"],limit:1}); const result = await wardrobe.wear(piece); const worn = (await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); const listed = (await wardrobe.wearing()).length; const control = Object.keys((await me.body()).value.values)[0]; await wardrobe.body({ [control]: 0.4 }); const set = (await me.body()).value.values[control]; await wardrobe.takeOff(piece); const off = !(await metaped.components(me)).value.components.some(c => c.item.toLowerCase() === piece.id.toLowerCase()); await wardrobe.body({ [control]: 0 }); return result.on.includes(piece.name) && worn && listed > 0 && Math.abs(set - 0.4) < 0.01 && off'),
      { iterations: 2 }));

    rows.push(await measureHost(host, 'script: find named entity',
      h => h.run('const byName = await entity("Bench Getaway"); const [newest] = await world.find({ kind: "vehicle", limit: 1 }); const tagged = await world.find({ tag: "stage" }); const byId = await entity(newest.id); const kept = await state.get("bench-car"); const near = await world.find({ within: 500, kind: "vehicle" }); await byName.delete(); return [newest.handle, byId.handle, tagged[0].handle, kept.car.handle].every(h => h === byName.handle) && near.length >= 1'),
      {
        iterations: 2,
        setup: async h => {
          const r = await h.run('const car = await spawn.vehicle("emerus", { inside: false }); await car.name("Bench Getaway"); await car.tag("bench", "stage"); await state.set("bench-car", { car, note: 7 }); return true');
          if (!r.ok) throw new Error('setup failed: ' + r.error);
        },
      }));

    rows.push(await measureHost(host, 'script: bodyguard + drive',
      h => h.run('const car = await spawn.vehicle("granger"); const guard = await spawn.bodyguard(); const d = await guard.drive(car, { style: "calm" }); const mySeat = await me.seat(); await guard.stopDriving(); await me.leave(); await car.delete(); await guard.delete(); return d.driving === "car" && mySeat === 0'),
      { iterations: 2 }));

    rows.push(await measureHost(host, 'script: cast 20 + parallel vis',
      h => h.run('const cast = await spawn.peds("cs_mandy", 20, { formation: "line", spacing: 1.5, facing: me, hold: true }); const vis = await Promise.all(cast.members.map(p => p.$.IS_ENTITY_VISIBLE())); await cast.delete(); return cast.length === 20 && vis.every(Boolean)'),
      { iterations: 2 }));

    rows.push(await measureHost(host, 'script: me.weapons() (289+)',
      h => h.run('return Array.isArray(await me.weapons())'), { iterations: 2 }));

    rows.push(await measureHost(host, 'script: large batch (400 calls)',
      h => h.run('const r = await native.batch(Array.from({ length: 400 }, () => ["GET_ENTITY_COORDS", me, false])); return r.length === 400'), { iterations: 3 }));

    // ---- 3. Pipe & scheduler stress: large response + parked waits ----
    {
      const b = new Bridge();
      await b.connect();
      try {
        // 32 parked waits, then measure 10 pings latency
        const aborts = Array.from({ length: 32 }, () => new AbortController());
        const waits = aborts.map(c => b.request('wait', { ms: 30000 }, { signal: c.signal }).catch(() => null));
        const t0 = performance.now();
        const tk0 = await pingTicks();
        for (let i = 0; i < 10; i++) await b.request('ping');
        const ms = performance.now() - t0;
        const tk1 = await pingTicks();
        aborts.forEach(c => c.abort());
        await Promise.all(waits);
        rows.push({
          name: 'pipe: 10 pings w/ 32 parked waits',
          iterations: 10,
          ms: Number((ms / 10).toFixed(2)),
          calls: 1,
          wire: 1,
          frames: Number((Math.max(0, tk1 - tk0) / 10).toFixed(2)),
          natives: 0,
        });
      } finally { b.close(); }
    }
  } finally {
    if (host.worker) { await host.worker.terminate(); host.worker = null; }
  }
} finally {
  await sim.stop();
}

// ---- Output ----
const prior = comparePath && fs.existsSync(comparePath) ? JSON.parse(fs.readFileSync(comparePath, 'utf8')) : null;
const priorMap = prior ? new Map(prior.rows.map(r => [r.name, r])) : null;

if (priorMap) {
  console.log('\n' + 'Benchmark'.padEnd(36) + 'Before ms -> After ms'.padStart(24) + '   Before req -> After req'.padStart(26) + '   Before fr -> After fr'.padStart(24));
  console.log('-'.repeat(112));
  for (const r of rows) {
    const p = priorMap.get(r.name);
    if (!p) {
      console.log(`${r.name.padEnd(36)} ${String(r.ms).padStart(10)} ms   wire=${r.wire}   frames=${r.frames}`);
      continue;
    }
    const msStr = `${p.ms.toFixed(1)} -> ${r.ms.toFixed(1)}`;
    const reqStr = `${p.wire} -> ${r.wire}`;
    const frStr = `${p.frames.toFixed(1)} -> ${r.frames.toFixed(1)}`;
    console.log(`${r.name.padEnd(36)} ${msStr.padStart(24)}   ${reqStr.padStart(23)}   ${frStr.padStart(21)}`);
  }
} else {
  console.log('\n' + 'Benchmark'.padEnd(36) + 'Wall (ms)'.padStart(11) + 'Calls'.padStart(8) + 'Wire'.padStart(8) + 'Frames'.padStart(9) + 'Natives'.padStart(9));
  console.log('-'.repeat(81));
  for (const r of rows) {
    console.log(
      r.name.padEnd(36) +
      r.ms.toFixed(2).padStart(11) +
      String(r.calls).padStart(8) +
      String(r.wire).padStart(8) +
      r.frames.toFixed(1).padStart(9) +
      String(r.natives).padStart(9)
    );
  }
}

if (savePath) {
  fs.writeFileSync(savePath, JSON.stringify({ at: new Date().toISOString(), rows }, null, 2) + '\n');
  console.log(`\nSaved benchmark to ${savePath}`);
}
