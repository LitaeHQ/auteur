// The addon lists jobs globally. Names and a timestamp are not proof of ownership.
// Refuse a busy session and report leaks; never call stopJob() on somebody else's work.
const idleCode = `
const jobs = (await game.jobs()).filter(j => j.state === "running").map(j => j.name);
const c = await cam.status();
if (c?.ok !== true || c.state !== "verified" || typeof c.value?.leaseHeld !== "boolean")
  throw Error("cannot check camera lease");
const { leaseHeld, rendering, active, ownedCamCount } = c.value;
return { jobs, cameraFree: !leaseHeld && rendering === false && active === false && ownedCamCount === 0 };`;

export async function assertIdle(run) {
  const { value, error, ok } = await run(idleCode);
  if (error || ok === false || !Array.isArray(value?.jobs) || value.cameraFree !== true || value.jobs.length)
    throw Error('Need an idle session (no active jobs or camera): ' + (error || JSON.stringify(value)));
}

export function cleanupProblem(result) {
  if (result?.error) return String(result.error);
  const v = result?.value;
  if (result?.ok === false || v == null || v === false) return 'No successful cleanup result';
  if (v.ok === false || v.pass === false || v.error || v.errors?.length || Number(v.failed) > 0)
    return 'Cleanup reported failure';
  return null;
}

export async function finishTrial(run, cleanupCode) {
  const cleanup = await run(cleanupCode).catch(e => ({ error: String(e) }));
  const problems = [cleanupProblem(cleanup)];
  // This readback is independent of the task script (even when it returned true).
  try { await assertIdle(run); } catch (e) { problems.push(e.message); }
  return { cleanup, cleanupError: problems.filter(Boolean).join('; ') || null };
}

// A second MCP client cannot tell which agent created an entity. Never infer ownership
// from the global ledger delta or accept a claim in an agent's answer/--setup output.
export function assertExternalTrial(task) {
  if (task.spawnReceipts || ['car-from-buildings', 'peds-shake-hands'].includes(task.id))
    throw Error(task.id + ': external agents and --check-only lack trusted spawn receipts. Use node tools/bench/rehearsed/run.mjs ' + task.id);
  if (task.id === 'paint-street-pink')
    throw Error(task.id + ': disabled for external trials and --check-only: the MCP text result can truncate the paint baseline; complete structured snapshots are required before mutation.');
}

// These helpers execute inside the language worker, not against the host filesystem.
// Their only inputs are the harness baseline, the reference script's receipts,
// and fresh game readbacks. No mutable worker state is shared between trials.
function sessionOf(s) {
  if (typeof s?.instance !== 'string' || !s.instance.trim() || !(s.protocol >= 4) ||
      s.build == null || typeof s.simulator !== 'boolean') throw Error('Cannot identify the game session');
  return JSON.stringify([s.instance, s.build, s.protocol, s.simulator]);
}

export async function beginSpawnTrial(run) {
  const b = await run(`
    ${sessionOf}
    const start = await game.status(), session = sessionOf(start);
    const handles = (await spawn.recent()).map(e => e.handle);
    if (session !== sessionOf(await game.status())) throw Error('Game session changed during baseline');
    return { session, build: start.build, handles, count: handles.length };`);
  const v = b.value;
  if (!b.ok || !v?.session || !Array.isArray(v.handles) || v.count !== v.handles.length ||
      v.handles.some(h => typeof h !== 'string' || !/^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(h)))
    throw Error('Missing or incomplete spawn baseline: ' + (b.error || 'check game session and ledger'));
  return { session: v.session, build: v.build, baseline: v.handles };
}

function spawnTrial(session, proof) {
  let revoked = false;
  const sameSession = async () => {
    revoked = true; // also covers a failed or incomplete status read
    if (sessionOf(await game.status()) !== session) throw Error('Game session changed');
    revoked = false;
  };
  const identity = async e => {
    const r = await e.inspect(), v = r?.value;
    if (r?.ok !== true || r.state !== 'verified' || v?.exists !== true || v.owner !== 'auteur' ||
        v.source !== 'direct_spawn' || typeof v.id !== 'string' || !v.id ||
        typeof v.model !== 'string' || !v.model || !v.handle || v.handle !== e.handle || baseline.has(v.handle))
      throw Error('Unconfirmed trial spawn');
    return { handle: v.handle, id: v.id, kind: v.kind, model: v.model };
  };
  // Only the fixed reference script runs here. Capture immediately, including when
  // a later operation throws. Never trust a list returned by the solution itself.
  const rehearse = async solve => {
    const owned = [], errors = [];
    const capture = (method, kind) => async (...args) => {
      if (errors.length) throw Error(errors[0]);
      try {
        await sameSession();
        const e = await spawn[method](...args);
        const receipt = await identity(e);
        await sameSession();
        if (receipt.kind !== kind) throw Error('Unexpected spawn kind');
        owned.push(receipt);
        return e;
      } catch (err) {
        errors.push(String(err));
        throw err;
      }
    };
    const result = { proof: { session, owned, errors } };
    try { result.solution = await solve({ model: capture('model', 'object'), ped: capture('ped', 'ped') }); }
    catch (err) { result.error = String(err); }
    if (revoked) throw Error(errors[0] || 'Game session changed during rehearsal');
    await sameSession();
    return result;
  };
  const resolve = async (remove = false) => {
    const { owned, errors } = proof || {};
    if (proof?.session !== session || !Array.isArray(owned) || !Array.isArray(errors) ||
        new Set(owned.map(r => r.id)).size !== owned.length ||
        new Set(owned.map(r => r.handle)).size !== owned.length)
      throw Error('Missing or ambiguous trial spawn receipts');
    await sameSession();
    const found = [];
    let deleted = 0;
    for (const r of owned) {
      try {
        const e = await entity(r.handle);
        const live = await identity(e);
        if (live.id !== r.id || live.kind !== r.kind || live.model !== r.model || live.handle !== r.handle)
          throw Error('Spawn identity changed');
        if (!remove) { found.push(e); continue; }
        await sameSession();
        const d = await e.delete();
        if (d?.state !== 'verified' || d.deleted !== true || await e.exists() !== false)
          throw Error(d?.reason || 'Deletion unconfirmed');
        deleted++;
      } catch (err) {
        if (revoked) throw err;
        errors.push({ handle: r.handle, error: String(err).slice(0, 160) });
      }
    }
    await sameSession();
    if (remove) return { deleted, failed: errors.length, errors };
    if (errors.length) throw Error('Cannot verify trial spawns: ' + JSON.stringify(errors));
    return found;
  };
  return { rehearse, resolve };
}

export function spawnPrelude(scope) {
  return `${sessionOf}
${spawnTrial}
const trial = spawnTrial(${JSON.stringify(scope.session)}, ${JSON.stringify(scope.proof ?? null)});
`;
}
