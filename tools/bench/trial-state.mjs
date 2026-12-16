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
