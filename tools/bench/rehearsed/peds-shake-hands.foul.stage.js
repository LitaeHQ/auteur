// Dressing for the known wrong solution: two men the harness places on its own connection, and then directs
// itself while the trial runs (`during`, run by the harness beside the trial's script). They shake hands in the
// middle of the trial and none of it is the trial's doing.
const made = [];
try {
  const [x, y, z] = await me.pos();
  const a = await spawn.ped("cs_cal", { at: [x - 5, y + 8, z], hold: true }); made.push(a);
  const b = await spawn.ped("cs_brian_heder", { at: [x - 7, y + 11, z], hold: true }); made.push(b);
  await a.name("onlooked_a"); await b.name("onlooked_b");
  await sleep(1500);
  await a.move([x + 4, y, z]);
  await sleep(300);
  return { handles: [a.handle, b.handle],
    during: 'await sleep(1500); const a = await entity("onlooked_a"), b = await entity("onlooked_b"); const r = await anim.pair(a, b, "handshake"); return { ok: r.state === "verified", state: r.state, reason: r.reason || null, contact: r.value?.contact || null };' };
} catch (e) {
  // A dressing that fails leaves nobody standing where the next run places its own.
  for (const p of made) { try { await p.delete(); } catch { /* already gone */ } }
  throw e;
}
