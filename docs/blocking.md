# Blocking an ensemble

Use `blocking` when fixed lines, grids and circles are too limiting. Use `spawn.peds` for a simple crowd.
All examples are **run** scripts. Positions are entity origins in world metres. Heading 0 is north; +90 is west.

## Block a scene offline

```js
const spec = {
  origin:[10,20,2], headingDeg:90, clearanceM:0.2,
  marks:{
    host:   {offset:[-1,0,0], face:"guest"},
    guest:  {offset:[2,0,0], from:"host", face:"host"},
    usher:  {offset:[0,-2,0], turnDeg:15, radiusM:0.5}
  },
  keepOut:[{pos:[10,19,2],radiusM:0.5}]
};
const original = blocking.plan(spec);
const fit = blocking.fit(spec,{shifts:[[0,0,0],[0,2,0],[0,-3,0]],turnsDeg:[0,30,-30]});
return {original,fit};
```

- A mark is `[right,forward,up]` in **stage axes**, even relative to another mark. You can chain
  `from` but not make a cycle. Mutual `face` works: positions resolve first. Otherwise `turnDeg`
  is relative to stage yaw. Use 1–16 distinct role names beginning with a letter.
- `minGapM` is the smallest horizontal edge-to-edge gap, negative for overlap. `shortM` includes
  required clearance. Radii default to 0.35 m; supply your own conservative estimates.
  Up to 64 keep-out circles stay fixed in world space. Heights do **not** prevent overlap.
- Fit tries the specified shifts (in the original stage axes) and turns, at most 256 combinations.
  Among feasible layouts it minimizes the sum of 3D mark displacements. Check `fit.ok` before using
  `fit.spec`. These are **static** checks, not a path, terrain, collision, or visibility solver.

## Learn or check marks without moving anything

```js
// Cast values are current Entity wrappers. Use the actual named cast in this script.
const cast = {host:firstPed,guest:secondPed};
const r = await blocking.copy(cast,{anchor:"host",radiiM:{guest:0.45}});
if (!r.ok) return r.problems;
return {original:await blocking.check(r.spec,cast),
        elsewhere:blocking.plan({...r.spec,origin:[25,30,2],headingDeg:120})};
```

Copy reads all origins and yaws in one `entity.inspectMany`. Its spec contains no models, handles,
tasks or guesses about who was facing whom. Even a measured formation can fail `r.plan.ok`.
Check reads another frame, not cached scan data. It compares all 3D positions, wrapped heading
errors and, for `face`, bearings to the **measured** partner. A missing partner is unconfirmed.
Measured clearances can fail even if every pose is within tolerance. The defaults are 0.25 m
and 5 degrees; the maxima are 2 m and 45 degrees. This is one sample, not proof of motion.

## One temporary take (live validation pending)

Use a clear, loaded exterior in offline Story Mode in a single controller session. Survey first.
Choose a nearby **real** layout, using ped origins about 1 m above ground; do not spawn at the
example coordinates. Use exact ped model names or keys, one per role. Allow time for cleanup.

```js
// spec and both model names come from this session, not the numerical example above.
const r = await blocking.take(spec,{host:hostModel,guest:guestModel},async cast => {
  await sleep(250);
  const later = await blocking.check(spec,cast);
  if (!later.ok) return later;
  await shot({fresh:true});
  return later;
});
return r;
```

Take requests a new held cast on ground-snapped marks. Marks must be within 100 m of the player
and clear of the player by 1 m plus their radius. A complete, uniquely matched batch and fresh
simultaneous pose readings must pass before the callback runs. The callback owns any extra edits:
await all work, do not overlap controllers, and unwind your own changes. `completed` means the cast
was on mark before the cue, the callback finished without reporting failure, and cleanup succeeded.
It does not prove a hold persisted, the performance worked or anyone was visible. Check the picture.

Return a single check directly, for example `return continuity.analyse(t, rules)`.
The original callback result stays in `r.result`. A contradiction, missed event or inconclusive
camera audit fails the take even if the opening marks and cleanup passed. This includes
`not_observed`, a timestamp in a gap or outside the watch, a tone comparison with no pick,
and a failed colour gain or restoration check. Missing evidence is **not** proof the action failed:
read the reported state before deciding what to retry.

Only the **top-level** result is judged. For multiple requirements return an explicit verdict,
e.g. `return {ok: motion.state === "observed" && audit.state === "sampled", motion, audit}`.
Plain telemetry, arrays and callbacks returning nothing don't assert an outcome. A nested failure
left inside telemetry won't stop the take. Inspect source and fresh pictures separately.

Inspect `reason`, `slots`, `check`, `cleanup` and `undo` on failure. Cleanup attempts only actors with a
fresh matching receipt, rechecks identities before removal and confirms absence afterwards.
A remaining `undo` token can retry failed entries with `await intent.undo(token)` in the same worker
and game session. If a timeout interrupts the script, inspect `intent.journals()` and the logged take
tag. `cleanup.uncertain` means a missing or untrusted receipt: reconcile manually, never bulk-delete
by tag or ledger difference. Sessions and individual bridge requests are not atomic.

Offline regression: `node --test tools/tests/blocking.test.mjs` uses real language scripts and
scripted addon answers. It does not establish Windows or game behavior.
