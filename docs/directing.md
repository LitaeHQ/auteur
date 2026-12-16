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
   is geometry of an unscaled model box, not a rendered mask. A fresh capture can establish that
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

## Carry lessons forward

Use `ext.list("keywords")` to find local recipes, and `ext.source(name)` to read the code,
prerequisites and cleanup notes before deciding whether to reuse one. A recipe's author check
belongs to the reported environment and game build. It is not proof of visual quality.
