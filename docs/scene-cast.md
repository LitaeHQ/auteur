# Did the right actors play the scene?

## Before touching the game

Use `anim.scene.planCast` when you have a scene name or hash but are unsure how to cast it.
It reads the same local scripts as `anim.scene.recipe`; an empty roles object lists the clues without
committing to a cast. The values below are placeholders. They are never resolved by the planner.

```js
return await anim.scene.planCast("0x8BD45BC8", { roles: { brian: "guest", player: me } })
```

- Compare **one creation site at a time**. Each row keeps the source line, entity expression and
  matching keys from your cast. `missing` lists direct literal roles not supplied. `extra` lists keys
  the site did not mention. Neither proves a role is required or wrong.
- A `oneOf` is a choice, not two actors. A computed key may be unknowable. A call marked
  `elsewhere` might refer to a different stage or scene. Inspect `await scripts.source(site.script,
  { line: row.line })` before deciding. No roles, flags or variables are applied from the index.
- `indexed: false`, no sites, or `partial: true` means the index was unavailable, found no matching
  setup, or hit the search budget/site limit. The limit defaults to 6 (1–12); check up to 32 roles.
  A name and its hash denote the same slot. Supplying both is rejected before scene creation when
  `checkCast` is on.

## During playback

`checkCast: true` does the preflight, then reads **only your supplied roles** after start and before
waiting for completion. It does not require the index. The default remains off. The compact
`cast.plan.sites` joins each site's direct roles to those readbacks: `confirmed`, `unconfirmed`,
`missing` and `extra`. If creation or binding fails, the preflight is still in the answer.

`cast.state` is independent of playback, the recipe and cleanup:

- `verified`: every requested role returned the intended ped handle between two running scene
  reports. This is a sample over several calls, not proof of continuous playback.
- `mismatch`: a different ped was read while running. Compare `expected` and `actual` on each row.
- `unconfirmed`: no roles, missing getter, unavailable ped, or an incomplete playback window.
  A role for an object or vehicle may have no ped. An interrupted read can still show individual
  matches; only a bracketed sample counts toward a site's confirmed roles.

For staged work call `await sc.checkCast()` while running. A wrapper reopened by
`anim.scene.of(id)` has no record of earlier binds: pass `await sc.checkCast(savedRoles)` with
the expected roles. Check timing, contact and appearance separately in pictures or footage.

## Direct a scene by phase

Use `beats` to take measurements or issue cues when the scene reaches a particular point, not
after a guessed delay. For example, on a disposable offline save, with a scene and two idle actors
already chosen, this measures the distance between their positions at two points. Replace
`lead` and `guest` with the roles for **one** scripted setup. Position is not hand contact.

```js
const measure = async ({ actors, phase }) => {
  const a = await actors.lead.pos(), b = await actors.guest.pos();
  return { phase, gapM: Math.hypot(...a.map((v, i) => v - b[i])) };
};
const r = await anim.scene.play(sceneHash, {
  roles: { lead: firstPed, guest: secondPed }, checkCast: true,
  beats: [{ phase: 0.2, run: measure }, { phase: 0.6, run: measure }],
  wait: "end", timeoutMs: 15000
});
return { state: r.state, reason: r.reason, beats: r.beats, warnings: r.warnings,
  released: r.released, objectId: r.objectId };
```

- Provide 1–16 strictly increasing phases, from 0 inclusive to 1 exclusive. `wait: "start"`
  cannot drive beats. Omit `run` for a checkpoint without a callback.
- Auteur polls the scene's `GetPhase`. Each beat records its requested `phase` and the last
  `observed` phase before dispatch. With `checkCast: true`, the cast is checked **at each beat**
  instead of just after start. Each `beat.cast` keeps its own readback; `r.cast` describes
  the last cast sample, not the whole scene. The callback receives the resolved actors and
  observed phase, and its answer is in `beat.result`.
- A cue cannot fire more than 0.1 phase late, at or beyond the next beat, or after the scene
  ends. The window is checked again after reading the cast. The callback itself can take
  several frames; these are sampled cues, not frame-accurate synchronization.
- A missed window, missing or reversed phase, unconfirmed cast, thrown error, `false` or
  failed/partial callback result fails the take. A direct [negative or inconclusive check](blocking.md)
  such as `continuity.analyse` returning `contradicted` also stops later beats. For multiple
  checks, return `{ok, ...}`: nested telemetry isn't judged. Inspect `reached`, `missed`, `failed` and
  `skipped` on the individual beats. A reached beat does not verify a callback's effects.
  Keep callbacks short and handle their own cleanup. Auteur attempts to stop the scene
  after a failure and won't unpin it while the stop is uncertain. Check `released` and
  warnings before another take. Never reuse an object ID after a session change.

Offline coverage: `node --test tools/tests/scene-beats.test.mjs` uses the real language runner
with scripted game replies. Live phase timing and appearance still need checking.

## Small live check (pending)

Windows, offline Story Mode, disposable session on foot near one idle NPC. The example scene
is known from the local recipe only. This can move the NPC. Run this once via MCP **run**; use
the game build reported by **status** when recording the result.

```js
const player = await me.ref();
const ped = (await world.peds(15)).find(p => p.handle !== player);
if (!ped) return "No nearby NPC; no scene created";
const r = await anim.scene.play("0x8BD45BC8", {
  roles: { brian: ped }, checkCast: true, wait: "end", timeoutMs: 15000
});
return { expected: ped.handle, state: r.state, reason: r.reason, cast: r.cast,
  released: r.released, objectId: r.objectId, warnings: r.warnings };
```

Keep the returned fields. Look for running reports before and after the sample, a matching
`brian` handle, a completed scene and `released: true`. If indexed, compare the direct-site
results too. Report refusals, missing sites or missing evidence as such. If still running and held,
use `anim.scene.of(objectId)` to check state, stop the scene and release it after it stops.

Offline: `node --test tools/tests/scene-cast.test.mjs` uses an original miniature script through
the real local index and scripted game replies. It does not run the game or simulator.
