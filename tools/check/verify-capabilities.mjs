// Comprehensive Auteur capability & regression verification suite.
// Exercises Protocol 4 capabilities, envelopes, leases, 20-actor formations, shared-settling MetaPed strip,
// teleport landing & rollback, appearance-safe heal, stayUndressed policy, incompatible item refusal,
// per-ped Looks/Body isolation, per-vehicle Mod isolation, safe camera director & lease conflicts,
// blips, attachments, scenarios, scripts, animscene, probes, traces, bounded rules, stale handles,
// and alternate-build isolation.
//
// Usage:
//   node tools/check/verify-capabilities.mjs --sim
//   node tools/check/verify-capabilities.mjs          (against live game, read-only + safe checks)
const isSim = process.argv.includes('--sim');

let pass = 0, fail = 0;
async function runCheck(host, name, code, timeoutMs = 45000) {
  const t0 = Date.now();
  const r = await host.run(code, { timeoutMs }).catch(e => ({ ok: false, error: e.message, checks: [], logs: [] }));
  const ok = r.ok && r.value === true && (r.checks || []).every(c => c.ok);
  ok ? pass++ : fail++;
  const detail = ok ? (r.logs?.length ? '  ' + r.logs.join(' | ').slice(0, 140) : '') : '\n        ' + (r.ok ? `returned ${JSON.stringify(r.value)} | logs: ${(r.logs || []).join(' | ')}` : String(r.error)).slice(0, 500);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(48)} ${String(Date.now() - t0).padStart(5)} ms${detail}`);
  return ok;
}

let sim = null;
if (isSim) {
  const { startSim } = await import('../sim/session.mjs');
  sim = await startSim();
}
// Import LanguageHost AFTER startSim() so AUTEUR_PIPE is bound to the simulator pipe!
const { LanguageHost } = await import('../../mcp/lang/host.mjs');
const host = new LanguageHost();

const hello = await host.run('return await game.status()', { timeoutMs: 20000 }).catch(e => ({ ok: false, error: e.message }));
if (!hello.ok) {
  console.error('Cannot connect:', hello.error);
  await sim?.stop();
  process.exit(1);
}
console.log(`verify-capabilities against ${isSim ? 'simulator' : 'live game'} (build ${hello.value.build}, protocol ${hello.value.protocol})\n`);

// 1. Handshake, capabilities, stats, evidence
await runCheck(host, 'protocol 4 capabilities & stats envelope', `
  const st = await game.status();
  const caps = await game.capabilities();
  const stats = await game.stats();
  const ev = await game.evidence();
  const provCount = Object.keys(caps.providers || {}).length;
  log("proto", st.protocol, "providers", provCount, "instance", st.instance);
  return st.protocol === 4 && !!st.instance && caps.protocol === 4 && provCount >= 10 && typeof stats.uptimeMs === "number" && Array.isArray(ev.items);
`);

if (isSim) {
  // 2. 20 actors outside AI limits (visible + tracked in ledger > 16 nearby cap)
  await runCheck(host, '20-actor formation visible & ledger > 16 cap', `
    const cast = await spawn.peds("cs_mandy", 20, { formation: "line", spacing: 1.5, facing: me, hold: true });
    const visChecks = await Promise.all(cast.members.map(p => p.$.IS_ENTITY_VISIBLE()));
    const scanRec = await world.scan({ radius: 300, hops: 0, as: "records" });
    const allTracked = cast.members.every(p => scanRec.peds.some(r => r.handle === p.handle));
    log("spawned", cast.length, "visible", visChecks.filter(Boolean).length, "ledgerPeds", scanRec.peds.length);
    await cast.delete();
    return cast.length === 20 && visChecks.every(Boolean) && scanRec.peds.length >= 20 && allTracked && !!scanRec.coverage;
  `);

  // 3. 20-target metaped.strip under 6s with zero player teleports & player untouched
  await runCheck(host, '20-target metaped.strip <6s, zero player moves', `
    const myPos0 = await me.pos();
    const myComp0 = (await metaped.components(me)).value.components.length;
    const cast = await spawn.peds("cs_mandy", 20, { formation: "arc", spacing: 1.4, facing: me, hold: true });
    const t0 = Date.now();
    const res = await cast.strip();
    const dt = Date.now() - t0;
    const myPos1 = await me.pos();
    const myComp1 = (await metaped.components(me)).value.components.length;
    const sampleAfter = (await metaped.components(cast.members[0])).value.components;
    const sampleLast = (await metaped.components(cast.members[19])).value.components;
    const moved = Math.hypot(myPos1[0] - myPos0[0], myPos1[1] - myPos0[1], myPos1[2] - myPos0[2]);
    log("stripMs", dt, "moved", moved.toFixed(2), "sampleComps", sampleAfter.length, "myComps", myComp0, "->", myComp1);
    await cast.delete();
    return res.ok && dt < 6000 && moved < 0.05 && myComp1 === myComp0 && sampleAfter.length === 4 && sampleLast.length === 4;
  `);

  // 4. Runway teleport landing + Void teleport rollback
  await runCheck(host, 'runway teleport landing & void fallback rollback', `
    const start = await me.pos();
    const landed = await me.teleport([-1234, 5678]);
    const runwayZ = landed.pos[2];
    let rolledBack = false;
    let errMsg = "";
    try {
      await me.teleport([-9999, -9999]);
    } catch (e) {
      errMsg = e.message;
      const afterVoid = await me.pos();
      rolledBack = Math.hypot(afterVoid[0] - (-1234), afterVoid[1] - 5678) < 25;
    }
    await me.teleport(start, { exact: true });
    log("runwayZ", runwayZ, "rolledBack", rolledBack, errMsg.slice(0, 60));
    return Math.abs(runwayZ - 14.5) < 2.0 && rolledBack;
  `);

  // 5. me.heal() preserves undressed appearance
  await runCheck(host, 'me.heal() restores HP without re-dressing', `
    const dressedCount = (await metaped.components(me)).value.components.length;
    await metaped.strip(me);
    const undressedCount = (await metaped.components(me)).value.components.length;
    await me.setHealth(50);
    await me.heal();
    const hpAfter = await me.health();
    const compAfter = (await metaped.components(me)).value.components.length;
    log("hpAfter", hpAfter, "comps", dressedCount, "->", undressedCount, "->", compAfter);
    return hpAfter >= 130 && undressedCount < dressedCount && compAfter === undressedCount;
  `);

  // 6. Hair change preserves stayUndressed policy
  await runCheck(host, 'hair change preserves stayUndressed policy', `
    await metaped.strip(me);
    const pol = await metaped.policy(me, { stayUndressed: true });
    const eq = await metaped.equip(me, "0x22000099");
    const comps = (await metaped.components(me)).value.components;
    const hasHair = comps.some(c => c.item.toLowerCase() === "0x22000099");
    const noClothes = !comps.some(c => c.category.toLowerCase() === "0x1b3e549c" || c.category.toLowerCase() === "0x1d4c528a");
    await metaped.policy(me, { stayUndressed: false });
    log("comps", comps.length, "hasHair", hasHair, "noClothes", noClothes);
    return pol.ok && eq.ok && hasHair && noClothes;
  `);

  // 7. Incompatible cosmetic refusal
  await runCheck(host, 'incompatible cosmetic & wrong-gender refusal', `
    const p1 = await metaped.probe(me, "0xDEADBEEF");
    const e1 = await metaped.equip(me, "0xDEADBEEF");
    const e2 = await metaped.equip(me, "0x10101010"); // male-only on female Lucia
    log("probeCompat", p1.value?.compatible, "e1State", e1.state, "e2State", e2.state);
    return p1.value?.compatible === false && !e1.ok && e1.state === "refused" && !e2.ok && e2.state === "refused";
  `);

  // 8. Frozen actor orientation + Looks & Body ECS isolation
  await runCheck(host, 'frozen orientation + per-ped Looks & Body isolation', `
    const p = await spawn.ped("cs_mandy");
    await p.hold();
    await p.face(me);
    const looks = await p.looks();
    const applied = await p.wearLook(1);
    const myBody0 = (await me.body()).value.values.chest_muscle;
    const sb = await p.setBody("chest_muscle", 0.75);
    const pedBody = (await p.body()).value.values.chest_muscle;
    const myBody1 = (await me.body()).value.values.chest_muscle;
    await p.delete();
    log("looks", looks.value?.looks?.length, "pedBody", pedBody, "myBody", myBody0, "->", myBody1);
    return looks.ok && applied.ok && sb.ok && Math.abs(pedBody - 0.75) < 0.01 && Math.abs(myBody1 - myBody0) < 0.01;
  `);

  // 9. Vehicle mod isolation (v1 modified, v2 untouched, snapshot & restore)
  await runCheck(host, 'vehicle mods & presets isolated per handle', `
    const v1 = await spawn.vehicle("emerus", { inside: false, keepPrevious: true });
    const v2 = await spawn.vehicle("zorrusso", { inside: false, keepPrevious: true });
    const v2Before = JSON.stringify((await v2.parts()).value.parts);
    const snap = await v1.snapshot();
    await v1.fit("0x70000009");
    await v1.applyPreset("0x90000002");
    await v1.paint(0, "0xAA112233");
    const v1Mod = (await v1.parts()).value.parts;
    const v2After = JSON.stringify((await v2.parts()).value.parts);
    await v1.restore(snap.value.snapshot);
    await v1.delete();
    await v2.delete();
    log("v1Parts", v1Mod.length, "v2Unchanged", v2Before === v2After);
    return v1Mod.some(p => p.item.toLowerCase() === "0x70000009") && v2Before === v2After;
  `);

  // 10. Focused screenshot camera restore + exclusive lease conflict + never moves player
  await runCheck(host, 'safe camera director, lease conflict & restoration', `
    const myPos0 = await me.pos();
    const ped = await spawn.ped("cs_mandy");
    const img = await shot({ focus: ped, distance: 2.5 });
    const statusAfterShot = await cam.status();
    const acq1 = await cam.acquire({ owner: "ownerA" });
    const acq2 = await cam.acquire({ owner: "ownerB" });
    await cam.release();
    const statusAfterRel = await cam.status();
    const myPos1 = await me.pos();
    const moved = Math.hypot(myPos1[0] - myPos0[0], myPos1[1] - myPos0[1], myPos1[2] - myPos0[2]);
    await ped.delete();
    log("acq1", acq1.ok, "acq2", acq2.state, "renderingAfter", statusAfterRel.value?.rendering, "moved", moved.toFixed(2));
    return !!img && statusAfterShot.value?.rendering === false && acq1.ok && !acq2.ok && acq2.state === "refused" && statusAfterRel.value?.rendering === false && moved < 0.05;
  `);

  // 11. Attachments, Blips, Scenarios, Scripts, AnimScene, Probes, Trace, Rules
  await runCheck(host, 'attachments, blips, scenarios, scripts, probe, trace', `
    const p = await spawn.ped("cs_mandy");
    const v = await spawn.vehicle("emerus", { inside: false, keepPrevious: true });
    const att = await p.attachTo(v, { offset: [0, 0, 1.5] });
    const det = await p.detach();
    const b = await world.blips.add({ pos: await p.pos(), scale: 1.2 });
    const bu = await world.blips.update(b.value.blipId, { scale: 1.5 });
    const br = await world.blips.remove(b.value.blipId);
    const sc = await anim.scenarios({ radius: 50 });
    const th = await scripts.threads();
    const pr = await native.probe("metaped_inspect_me");
    const tr0 = await trace.start({ label: "cap-test" });
    await sleep(40);
    const tr1 = await trace.stop();
    await p.delete();
    await v.delete();
    log("threads", th.value?.threads?.length, "scenarios", sc.value?.points?.length, "probeOk", pr.ok);
    return att.ok && det.ok && b.ok && bu.ok && br.ok && sc.ok && th.ok && th.value.threads.length >= 1 && pr.ok && tr0.ok && tr1.ok;
  `);

  // 12. Stale entity rejection
  await runCheck(host, 'stale entity rejection without crash', `
    const p = await spawn.ped("cs_mandy");
    await p.delete();
    const ex = await p.exists();
    const mp = await metaped.inspect(p);
    log("existsAfterDelete", ex, "metapedOk", mp.ok, "state", mp.state);
    return ex === false && !mp.ok;
  `);
}

await sim?.stop();

// 13. Alternate build isolation (AUTEUR_SIM_ALT_BUILD=1)
if (isSim) {
  console.log('\nChecking alternate-build isolation (AUTEUR_SIM_ALT_BUILD=1)...');
  process.env.AUTEUR_SIM_ALT_BUILD = '1';
  // The other build has a native catalogue of its own (this build's, under that build's number): without one the language
  // refuses to run at all, and what is checked here is what it does when it can.
  const { default: fsx } = await import('node:fs'), { default: osx } = await import('node:os'), { default: pathx } = await import('node:path');
  const catalogue = pathx.join(osx.tmpdir(), `auteur-natives-alt-${process.pid}.json`), given = process.env.AUTEUR_NATIVES;
  const from = pathx.join(import.meta.dirname, '..', '..', 'upstream', 'vicehook', 'data');
  const db = JSON.parse(fsx.readFileSync(pathx.join(from, fsx.readdirSync(from).find(f => /^natives-\d+\.json$/.test(f))), 'utf8'));
  fsx.writeFileSync(catalogue, JSON.stringify({ ...db, build: { ...db.build, pe_timestamp: 2 } }));
  process.env.AUTEUR_NATIVES = catalogue;
  const { startSim } = await import('../sim/session.mjs');
  const sim2 = await startSim();
  try {
    const host2 = new LanguageHost();
    await runCheck(host2, 'alternate build disables build-specific adapters', `
      const st = await game.status();
      const caps = await game.capabilities();
      const mp = await metaped.inspect(me);
      const c = await cam.acquire({ owner: "alt-test" });
      const mpAvail = caps.providers?.["engine.metaped"]?.available;
      const camAvail = caps.providers?.["engine.camera"]?.available;
      log("build", st.build, "mpAvail", mpAvail, "camAvail", camAvail, "mpState", mp.state, "camState", c.state);
      return st.build === 2 && mpAvail === false && camAvail === false && !mp.ok && mp.state === "unsupported" && !c.ok && c.state === "unsupported";
    `);
  } finally {
    delete process.env.AUTEUR_SIM_ALT_BUILD;
    if (given === undefined) delete process.env.AUTEUR_NATIVES; else process.env.AUTEUR_NATIVES = given;
    fsx.rmSync(catalogue, { force: true });
    await sim2?.stop();
  }
}

console.log(`\nverify-capabilities: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
