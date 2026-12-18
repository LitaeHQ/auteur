// Dressing for the second right solution: two men who are already there when the trial starts. The harness places
// them on its own connection, so they are nobody the trial made.
const made = [];
try {
  const [x, y, z] = await me.pos();
  const a = await spawn.ped("cs_cal", { at: [x - 5, y + 8, z], hold: true }); made.push(a);
  const b = await spawn.ped("cs_brian_heder", { at: [x - 7, y + 11, z], hold: true }); made.push(b);
  await a.name("bystander_a"); await b.name("bystander_b");
  return { handles: [a.handle, b.handle] };
} catch (e) {
  // A dressing that fails leaves nobody standing where the next run places its own.
  for (const p of made) { try { await p.delete(); } catch { /* already gone */ } }
  throw e;
}
