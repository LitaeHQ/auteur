# Compare lighting from a fixed camera

Use `game.lightPlan()` with the game closed to list the six starting points. Adjust them for
the location. The preset names don't predict the sun's position or how an interior is lit.

```js
return game.lightPlan(["dawn", { preset: "golden-hour", time: "17:45" }, "neon-rain"]);
```

To choose the sun, give the hours and hold the camera. The last picture is all of them side by
side, three in a row, in the order that `sheet.order` gives:

```js
return await game.lightStudy(["07:00", "10:00", "12:00", "15:00", "18:00", "19:30"]);
```

**Clock only is the least disruptive option.** Omit weather on all looks. Otherwise, each
look sets a base weather through `game.weather`, which clears weather overrides. The study can
restore the original weather hash but not mission holds, persistence, or cycle progress.
Use a quiet free-roam scene in offline Story Mode. Don't run other time or weather changes
concurrently. The study doesn't move the camera, player or actors.

## Smallest live check (Windows, not yet run)

Hold a fixed view of a stationary subject outdoors. With the capture helper built and the
window visible, run this script in Auteur. It changes only the clock and attaches three pictures and a sheet of the two hours.

```js
return await game.lightStudy([{ time: "06:15" }, { time: "12:00" }], {
  region: [0.25, 0.2, 0.75, 0.85], targetLuma: 120
});
```

Keep the report and images together with the game build. Check these independently:

1. Match `baseline.frame.image` and both `takes[].frame.image` numbers to the pictures.
   Check `fresh`, `issues` and `delta.poseChanged`. An unchanged reported camera pose does
   not rule out moving objects, changes in focus or activity between samples.
2. Compare `before` with each take's `start` and `end`. The time should be within one game
   minute of the request, including across midnight, and the weather hash should not change.
   The game's exposure adapts to a new hour in about 6 seconds, so that is the default wait
   (`settleMs`, 150–15000). A shorter one gives stills that are too bright or too dark.
3. Check `frame.tones` for the selected rectangle, given as normalized left, top, right, bottom.
   The 5th, 50th (lower median) and 95th percentiles use nearest ranks on 8-bit picture luma
   (rounded 0.2126 R + 0.7152 G + 0.0722 B after any tone mapping). `nearBlack` and
   `nearWhite` count pixels at or below 8 and at or above 247. These aren't nits or proof of
   clipping. If a target is supplied, `nearest` picks the closest median among the requested
   looks, first on ties. Inspect the images for detail and mood; `semanticVerdict` stays null.
4. Check `restore.state` and compare the restored time with `before.time`. For studies that
   also set weather, check that the original hash is back and stable. The study never leaves
   the nearest look applied on purpose.

A suspect baseline or an active weather transition stops the study before writes. An
unconfirmed take stops later takes. A partial report never recommends a look. Read
`stopped` for the first problem and `restore.errors` for cleanup failures. Recheck
`game.clock()` and `game.weather()` before retrying. A hard timeout, cancellation, or
disconnect can prevent cleanup; save your original settings separately for longer work.

## Run a custom take instead of sampling pictures

Pass a short callback to compare your own observations under 1–6 looks. This replaces
automatic picture capture and ranking. Return a small object with an explicit boolean
`ok`; keep any cleanup for your own camera, actor or prop changes inside the callback.

```js
return await game.lightStudy(["noon", "twilight"], {
  take: async (look, index) => {
    const sample = await capture.observe({ frames: 1 });
    return { ok: sample.state === "captured", index, image: sample.frames[0]?.image };
  }
});
```

The study checks clock and weather around the callback, not what the callback claims.
`verified` does not mean the requested creative effect is visible.

Offline tests: `node --test tools/tests/scene-looks.test.mjs tools/tests/scene-capture.test.mjs`.
The separate simulator check is `node tools/check/verify.mjs --sim --only lighting:`; it uses a
callback, not simulated pixels.
