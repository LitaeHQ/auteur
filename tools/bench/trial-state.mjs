// The addon lists jobs globally. Names and a timestamp are not proof of ownership.
// Refuse a busy session and report leaks; never call stopJob() on somebody else's work.
// stay:key is Auteur's own: the key that ends what was made to stay, watched for a while after the last of it has gone.
const idleCode = `
const jobs = (await game.jobs()).filter(j => j.state === "running" && !(j.name === "stay:key" && j.client === "stay:resident")).map(j => j.name);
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

// Which client made an entity is the game's own record: a server started with AUTEUR_CLIENT names its
// connection once, in its first hello, and the addon writes that name on everything the connection creates
// (spawns, assembly parts, what its jobs spawn). A trial gets a fresh random name. Never infer ownership from
// the global ledger delta or accept a claim in an agent's answer or a --setup script's output.
export const newTrialClient = () => 'trial-' + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const clientName = /^trial-[0-9a-f]{16}$/;

// Session, build and spawn baseline for an external trial, read on the harness's own (unnamed) connection.
export async function beginClientTrial(run, client) {
  if (!clientName.test(client)) throw Error('A trial needs a fresh client name');
  const b = await run(`
    ${sessionOf}
    const start = await game.status(), session = sessionOf(start);
    if (typeof start.client !== 'string') throw Error('This addon does not record which client made an entity; update Auteur.asi');
    if (start.client !== '') throw Error('The harness connection must not carry a client name');
    if ((await spawn.recent({ client: ${JSON.stringify(client)} })).length) throw Error('The trial client name is already in use');
    const handles = (await spawn.recent()).map(e => e.handle);
    if (session !== sessionOf(await game.status())) throw Error('Game session changed during baseline');
    return { session, build: start.build, addonBuilt: start.addonBuilt ?? null, handles, count: handles.length };`);
  const v = b.value;
  if (b.error || b.ok === false || !v?.session || !Array.isArray(v.handles) || v.count !== v.handles.length)
    throw Error('Cannot start a named-client trial: ' + (b.error || 'check game session and ledger'));
  return { session: v.session, build: v.build, addonBuilt: v.addonBuilt ?? null, baseline: v.handles, client };
}

// These helpers execute inside the language worker, not against the host filesystem.
// Their only inputs are the harness baseline, the reference script's receipts,
// and fresh game readbacks. No mutable worker state is shared between trials.
function sessionOf(s) {
  if (typeof s?.instance !== 'string' || !s.instance.trim() || !(s.protocol >= 4) ||
      s.build == null || typeof s.simulator !== 'boolean') throw Error('Cannot identify the game session');
  return JSON.stringify([s.instance, s.build, s.protocol, s.simulator]);
}

export function clientPrelude(scope) {
  if (!clientName.test(scope?.client)) throw Error('Missing trial client name');
  return `${sessionOf}
${clientTrial}
const trial = clientTrial(${JSON.stringify(scope.session)}, ${JSON.stringify(scope.client)});
`;
}

// Runs inside the language worker, on the harness's connection. Everything it counts or deletes is read
// from the game now: the ledger's client name, owner and source for each handle, in the same game session.
function clientTrial(session, client) {
  let revoked = false;
  const sameSession = async () => {
    revoked = true; // also covers a failed or incomplete status read
    if (sessionOf(await game.status()) !== session) throw Error('Game session changed');
    revoked = false;
  };
  const identity = async e => {
    const r = await e.inspect(), v = r?.value;
    if (r?.ok !== true || r.state !== 'verified' || v?.exists !== true || v.owner !== 'auteur' || v.client !== client ||
        !['direct_spawn', 'assembly'].includes(v.source) || typeof v.id !== 'string' || !v.id ||
        !v.handle || v.handle !== e.handle || baseline.has(v.handle))
      throw Error('Unconfirmed trial spawn');
    return v;
  };
  const resolve = async (remove = false) => {
    await sameSession();
    const listed = await spawn.recent({ client });
    const found = [], errors = [];
    let deleted = 0;
    for (const item of listed) {
      try {
        const e = await entity(item.handle);
        await identity(e);
        if (!remove) { found.push(e); continue; }
        await sameSession();
        const d = await e.delete();
        if (d?.state !== 'verified' || d.deleted !== true || await e.exists() !== false)
          throw Error(d?.reason || 'Deletion unconfirmed');
        deleted++;
      } catch (err) {
        if (revoked) throw err;
        // Deleting a thing takes what hangs on it along: a part that is gone when its turn comes was deleted.
        if (remove && /not in the world|no longer exists|does not exist/.test(String(err))) {
          let there = true; try { there = await entity(item.handle).exists(); } catch { /* unreadable: not confirmed gone */ }
          if (there === false) { deleted++; continue; }
        }
        errors.push({ handle: item.handle, error: String(err).slice(0, 160) });
      }
    }
    await sameSession();
    if (!remove) {
      if (errors.length) throw Error('Cannot verify trial spawns: ' + JSON.stringify(errors));
      return found;
    }
    // A job carries the name of the client that started it: only those are this trial's to stop.
    const stopped = [];
    for (const j of await game.jobs()) {
      if (j.state !== 'running' || j.client !== client) continue;
      try { await game.stopJob(j.name); stopped.push(j.name); }
      catch (err) { errors.push({ job: j.name, error: String(err).slice(0, 160) }); }
    }
    return { deleted, jobsStopped: stopped, failed: errors.length, errors };
  };
  // The entities this trial's requests addressed by handle, its own and ones that were already there.
  const addressed = async () => { await sameSession(); return (await game.addressed(client)).handles; };
  // The ones among them that it did something to: a request that only asked about an entity (where it is, what
  // its hand is doing) does not make it the trial's.
  const directed = async () => { await sameSession(); return (await game.addressed(client)).directed; };
  return { client, resolve, addressed, directed };
}
