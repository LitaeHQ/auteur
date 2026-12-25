# Direct, observe, correct

Auteur's game controls are for offline Story Mode. A script can make changes, but a successful call
is not automatically evidence that the scene looks right. Use four separate questions:

1. **Was the plan valid?** Use `anim.rehearse` to validate actor names and order cues without touching
   the game. Use `cam.inspect(subject, { planOnly: true })` to plan camera cuts from the bounds of
   existing subjects and sample clearance without moving the camera.
2. **Did the game do what you asked?** Give `anim.sequence` more than one `checkAt` time for a clip
   that must stay active. Check settled placement after the whole assembly is built, not just
   after the first piece. When the shot matters, read back each subject. A clear ray to its centre
   is not proof that every part of it is visible.
3. **Does it look right?** Compare actual pictures. The silhouette estimate in `spatial.inShot`
   is a projected model box, not a rendered mask. A fresh capture can establish that
   pixels changed, but does not establish that the intended feature changed or that it looks right.
4. **Did a fix improve the result?** Use explicit checks, take screenshots when appearance matters,
   and record the old state before changing it. Keep uncertainty visible; do not promote a
   partial result to a visual pass.

## Compose a rehearsal and a shoot

```js
const cues = ['host', 'guest'].map(actor => ({
  at: 0, actor, dict: 'welcome', clip: 'wave', checkAt: [0.5, 1],
}));
return anim.rehearse({ actors: ['host', 'guest'], duration: 3, cues });
```

This is a schedule example, not a claim that those clip names exist on your machine. Resolve real
clips and cast roles before playing. For an existing target:

```js
const plan = await cam.inspect(me, { angles: [30, 150, 270], planOnly: true });
return plan.views.map(({ angleDeg, distanceM, clearance }) => ({ angleDeg, distanceM, clearance }));
```

After choosing clear views, remove `planOnly` and add `pictures: true` to get actual views and
camera release status. Do not start it over a camera another script owns. For an occluder, a tight
close-up, or scaled parts, examine the image before claiming the result.

For a fitted prop, use its scale consistently. Otherwise the camera may try to frame a full-size
wall rather than the set piece. Given `panel`, `car` and a successful `place.fit` result named `fit`:

```js
const scale = fit.scaleApplied ?? fit.scale;
const wall = { entity: panel, scale };
const bounds = await spatial.box(panel, { scale });
const contact = await spatial.relation(wall, car);
const plan = await cam.inspect([car, wall], { angles: [30, 150, 270], planOnly: true });
const [chassis, panelNow] = await spatial.inShot([car, wall]); // current view, not a planned cut
return { size: bounds.size, contact, views: plan.views, panelNow };
```

The scale must be a number above 0 and at most 20 (2 to 5 are proven in the game, 10 and 20 were tried once). It changes the estimated box and centre probe
about the prop's pivot, not the prop itself. `scaleSource: "supplied"` is not a new measurement.
For an Assembly, `cam.inspect` uses the collision probe when available. With only a requested scale
it frames both the original and requested extents. A scaled part can still produce a `partial`
inspection even with clear centre rays. Inspect fresh pictures for the visible result.

To compare screen changes before and after a selected scene action, keep both observations in the
same script:

```js
const before = await capture.observe({ frames: 1 });
await sleep(500);
const after = await capture.observe({ frames: 1, previous: before, region: [0.25, 0.25, 0.75, 0.75] });
return { state: after.state, delta: after.frames[0]?.delta, issues: after.frames[0]?.issues };
```

The example only waits; replace the wait with the action you want to measure if appropriate.
A missing or stale frame is an unknown result. Camera motion can change the pixels even when
the subject did not change; inspect the camera comparison before reading much into an RGB delta.

## Keep the better take

For a correction whose side effects can be restored, opt into `intent.correct(..., { keepBest: true })`.
Register the current state in the supplied journal before each change. Earlier successful checks
must not get worse just because the current fix improves a different check.

```js
const [prop] = await spawn.recent();
if (!prop) return { state: 'not-run', reason: 'No trial entity' };
const subject = await entity(prop.handle);
const [x, y, z] = await subject.pos();
const goal = [x + 1, y, z];
const result = await intent.correct([{
  name: 'trial entity at mark',
  read: intent.reads.pos(subject),
  want: { near: goal, tol: 0.05 },
  fix: async (_got, _attempt, { journal }) => {
    await journal.entity(subject);
    await intent.place(subject, goal);
  },
}], { keepBest: true });
return { state: result.state, rounds: result.rounds,
  restored: result.undo ? await intent.undo(result.undo) : null };
```

This changes and then restores a trial entity. Use only a disposable object you created for this
check. A partial rollback is a reason to stop and inspect, not to make another round of changes.
This checks position only; add independent framing or picture checks if the outcome is visual.

## Carry lessons forward

Use `ext.list("keywords")` to find local recipes, and `ext.source(name)` to read the code,
prerequisites and cleanup notes before deciding whether to reuse one. A recipe's author check
belongs to the reported environment and game build. It is not proof of visual quality.
