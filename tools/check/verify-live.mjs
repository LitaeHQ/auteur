// Live GTA VI (build 1794606036) validation script for Auteur.
// Runs read-only capability/signature probes + safe reversible live tests (and cleans up all spawns).
import fs from 'node:fs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const host = new LanguageHost();
const results = [];

async function test(name, code, timeoutMs = 45000) {
  const t0 = Date.now();
  const r = await host.run(code, { timeoutMs }).catch(e => ({ ok: false, error: e.message, logs: [] }));
  const row = { name, ok: r.ok, ms: Date.now() - t0, value: r.value, logs: r.logs, error: r.error };
  results.push(row);
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${name.padEnd(42)} ${String(row.ms).padStart(5)} ms  ${r.ok ? JSON.stringify(r.value).slice(0, 180) : String(r.error).slice(0, 200)}`);
  return row;
}

const st = await test('status & protocol 4 handshake', 'return await game.status()');
if (!st.ok) {
  console.error('Game not reachable:', st.error);
  process.exit(1);
}

await test('capabilities matrix (real build 1794606036)', `
  const c = await game.capabilities();
  const summary = {};
  for (const [k, v] of Object.entries(c.providers || {})) {
    summary[k] = { available: v.available, level: v.level, ...(v.reason ? { reason: v.reason } : {}) };
  }
  return { build: c.build, protocol: c.protocol, instance: c.instance, providers: summary };
`);

await test('world.discover + coverage + world.ground', `
  const pos = await me.pos();
  const sc = await world.scan({ radius: 150, as: "records" });
  const gr = await world.ground(pos);
  return { pos, peds: sc.peds.length, vehicles: sc.vehicles.length, coverage: sc.coverage, ground: gr.value };
`);

await test('metaped.inspect & components on player', `
  const ins = await metaped.inspect(me);
  const cmp = await metaped.components(me);
  return { ok: ins.ok, state: ins.state, reason: ins.reason, gender: ins.value?.gender, hasBase: ins.value?.hasBase, count: cmp.value?.components?.length, sample: (cmp.value?.components || []).slice(0, 3) };
`);

await test('looks.list & body.read on player', `
  const lk = await me.looks();
  const bd = await me.body();
  return { looks: { ok: lk.ok, state: lk.state, count: lk.value?.count, reason: lk.reason }, body: { ok: bd.ok, state: bd.state, count: bd.value?.count, reason: bd.reason } };
`);

await test('scripts.threads & scripts.types', `
  const th = await scripts.threads();
  const ty = await scripts.types(16);
  return { threads: { ok: th.ok, state: th.state, count: th.value?.threads?.length, sample: (th.value?.threads || []).slice(0, 5), reason: th.reason }, types: { ok: ty.ok, state: ty.state, count: ty.value?.types?.length, reason: ty.reason } };
`);

await test('anim.scenarios & anim.scene.state', `
  const sc = await anim.scenarios({ radius: 50 });
  const as = await anim.scene.state(me);
  return { scenarios: { ok: sc.ok, state: sc.state, count: sc.value?.points?.length, reason: sc.reason }, animscene: { ok: as.ok, state: as.state, active: as.value?.active, reason: as.reason } };
`);

await test('bounded probes (read-only + camera_render)', `
  const names = ["metaped_inspect_me", "looks_list_me", "script_thread_iter", "script_types_reflect", "ground_probe", "animscene_state_me", "camera_render"];
  const out = {};
  for (const n of names) {
    const r = await native.probe(n);
    out[n] = { ok: r.ok, state: r.state, value: r.value, reason: r.reason };
  }
  return out;
`);

await test('me.heal() preserves MetaPed components', `
  const before = (await metaped.components(me)).value?.components?.length ?? -1;
  const h = await me.heal();
  const after = (await metaped.components(me)).value?.components?.length ?? -1;
  return { before, after, preserved: before === after, hp: await me.health(), maxHp: (await me.info()).maxHealth, res: h };
`);

await test('direct visible ped spawn + 20-ped formation + strip + cleanup', `
  const myPos0 = await me.pos();
  const myComp0 = (await metaped.components(me)).value?.components?.length ?? -1;
  const tSpawn = Date.now();
  const cast = await spawn.peds("cs_mandy", 20, { formation: "line", spacing: 1.5, facing: me, hold: true });
  const spawnMs = Date.now() - tSpawn;
  const vis = await Promise.all(cast.members.map(p => p.$.IS_ENTITY_VISIBLE()));
  const scanRec = await world.scan({ radius: 250, hops: 0, as: "records" });
  const tStrip = Date.now();
  const stripRes = await cast.strip();
  const stripMs = Date.now() - tStrip;
  const sampleBefore = stripRes.value?.results?.[0];
  const myPos1 = await me.pos();
  const myComp1 = (await metaped.components(me)).value?.components?.length ?? -1;
  const moved = Math.hypot(myPos1[0] - myPos0[0], myPos1[1] - myPos0[1], myPos1[2] - myPos0[2]);
  await cast.delete();
  return {
    spawned: cast.length,
    visibleCount: vis.filter(Boolean).length,
    ledgerPedsSeen: scanRec.peds.length,
    spawnMs,
    stripMs,
    stripOk: stripRes.ok,
    stripState: stripRes.state,
    sampleBefore,
    playerMovedM: Math.round(moved * 100) / 100,
    playerCompsUnchanged: myComp0 === myComp1,
  };
`, 90000);

await test('safe camera director focus + restore + trace', `
  const myPos0 = await me.pos();
  const ped = await spawn.ped("cs_mandy", { hold: true });
  const tr0 = await trace.start({ label: "live-validation" });
  const look = await cam.closeup(ped, "face");
  const stDuring = await cam.status();
  const rel = await cam.release();
  const stAfter = await cam.status();
  const tr1 = await trace.stop();
  const myPos1 = await me.pos();
  await ped.delete();
  const moved = Math.hypot(myPos1[0] - myPos0[0], myPos1[1] - myPos0[1], myPos1[2] - myPos0[2]);
  return {
    lookOk: look.ok, lookState: look.state, focusVerified: look.value?.focusVerified, lookReason: look.reason,
    duringRendering: stDuring.value?.rendering,
    afterRendering: stAfter.value?.rendering,
    afterActive: stAfter.value?.active,
    playerMovedM: Math.round(moved * 100) / 100,
    traceOk: tr0.ok && tr1.ok,
  };
`);

const outPath = process.argv[2] || 'live-validation-1794606036.json';
fs.writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`\nWrote live validation report to ${outPath}`);
process.exit(0);
