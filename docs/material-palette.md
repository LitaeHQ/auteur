# A reversible material palette

Use `materials.palette` for several parts, or for one object whose glass and neon
need different treatments. Start with **clean entities**, not model names. For an
assembly, pass `assembly.part("front")` as a target. Use the existing
`entity.setMaterial` instead for a single low-level parameter or texture edit.

```js
// panel and copy are two instances of one model; sign is a third entity.
const edits = [
  { target: panel, shader: "glass", color: "pink" },
  { target: sign, shader: "emissive", color: "#23ACFF" }
]
const controls = [copy]
const plan = await materials.palette(edits, { controls })
if (plan.state !== "planned") return plan
log(plan.edits)
const r = await materials.palette(edits, { controls, apply: true })
try {
  if (r.ok) await shot({ focus: panel, fresh: true })
} finally {
  if (r.undo) log(await materials.undoPalette(r))
}
return r
```

- **Preview** reads the live materials. It does not write or spawn. Apply repeats the
  preflight. Pass a shader index, role, name substring, hash, list or `"all"`. Every
  selector must match. Two entries cannot write the same shader. Use opaque RGB
  (0–1 or 0–255), a named colour or #RRGGBB.
- **Scope.** No fallback to shared writes. Existing clones on targets or controls,
  shared overrides in the session, unsupported targets or unreadable colour
  bindings block the entire plan. Resolve any shared edits with their owner first:
  entity-wide restoration can also clear shared edits. Do not mix other material
  writers with this operation. Calls involve multiple frames, not an engine lock.
- **Evidence.** A verified result compares every requested slot after the last edit.
  Emissive RGB is checked within 0.0001 per channel. A texture is checked against
  the texture that was asked for by its binding, not by its pixels. With vicerpf and
  the game's files that is a texture of exactly your RGB (`exact: true`). Without them
  it is the nearest of the game's own plain props (`exact: false`, `swatch`), and
  several names can then share one: pink, hot pink and magenta do (`swatch.labels`).
  Read `changed` separately:
  a matching binding may have been present already. `visualConfirmed` is always
  null. Review pictures for visibility, transparency and colour.
- **Isolation.** Controls are distinct, untouched copies sharing an original
  shader group with a target. Each reports `unchanged`. `isolationConfirmed`
  is true only with coverage for every target, actual changes and all checks
  passing. In the example the sign lacks a control, so it remains null. A changed
  control reports false. These comparisons cover the reported texture bindings
  and parameter values, not undecoded bytes or pixels.
- **Undo.** Give the result or its `undo` token to `materials.undoPalette` in
  the same game and language host. It checks for later changes before releasing
  a clone. It then reads the originals again. If apply fails, check `rollback`;
  a remaining token retries only unresolved targets. Unknown ownership, a
  conflicting edit or a missing entity can require manual inspection. Controls
  are never written. If temporary swatch deletion failed, `temporarySource`
  identifies that separate prop; inspect it before cleanup. Cancellation or
  disconnection may interrupt recovery.

## Which materials take a colour

This is about the solid colour of `setMaterial`. To keep grain, weave, holes and gloss, use [`entity.color`](color.md).

The game's 36,457 props carry 220 kinds of material. `entity.setMaterial({ color })` gives 214 of them any RGB. On 207
that was seen in a picture. The other seven follow the same rule, but the game drew nothing of them to see it on (the glass of
mirrors, fish and duckweed in swarms, some stand-ins for far away):

| Material | How | What to know |
|---|---|---|
| Plain, layered, glass, cloth of curtains and flags, most others | A texture of the colour | Solid: glass turns opaque |
| Car parts that are props | The same, after their own paint is switched off | Real vehicles: `vehicle.paint` |
| Lamps and lit signs | The colour of the light, with white in place of its picture and palette | A tube keeps its shape; a sign with a moving picture becomes one lit plane. To keep the picture and only tint it: `setMaterial({ shader, param: "0x7AB0FD74", value: [r, g, b] })`. See-through lights (`standard_emissive_layer_alpha`, 14 props) say `multiplied`: the ghost ship takes the colour purely, the flames of the UFO's sun stay blue |
| Distant stand-ins, big rubbish skips, woven bags, shirts and phone cases | A plain material in place of their own | Weave, relief and wear are gone until you restore. A bag must have been in the picture once before |
| Letters on signs and plaques | Their palette | |
| Liquid in a bowl, toilet or tank | What the liquid scatters | **Every** thing of that model changes, and light and background show through |
| Labels and stains | A texture, times their own ink | Left alone unless you name them |

Not possible: numbers that the game prints (`signs`, `signs_emissive`: 97 props) and icons of the map (`radar`: 12). Their colour
lies in the points of the model, or they have no material that can be drawn. Woven clothes on a person are refused as well:
another material makes them lose their shape. `person.color` dyes them. `materials.palette` takes the textures and lights; use `setMaterial` for the
others.

`node tools/data/material-families.mjs <folder>` writes the table of all 220 again, from lists of the game's files and of what
was measured. `entity.setMaterial({ replace: { from: "model" } })` puts another thing's material on this one.

## Checks

`node --test tools/tests/palette.test.mjs` uses real language scripts with synthetic
addon replies. On Windows run `node tools/check/verify.mjs --sim --only palette:` for
mixed colour routes, control checks and undo in the simulator. This [focused check](preview.md)
passed at `787226c` on Windows. The simulator does not render the panels.

**Repeatable small live check.** In offline Story Mode on a disposable save,
start on foot with the camera free, an open area 10 m ahead, the game window
visible and no active shared overrides. Follow the [single-operator
handoff](preview.md#hand-off-one-live-session). From a clean candidate
checkout, set `$sha` to the approved full commit. Run the
[focused verifier](testing.md#one-check-at-an-exact-revision) once:

```powershell
node tools/check/verify.mjs --one game --expect $sha --all --only "palette: game:"
```

This spawns two `ds_13_bglass02` panels 5 m apart, freezes them, previews and
applies pink to the glass of the first only, then undoes and deletes both. Report
the game build, focused receipt, local diagnostics (before/after texture IDs,
control, undo and both deletions), and the three local `auteur-shot-palette-<time>-*.jpg` pictures:
before, applied, restored. A pass needs both director-reported framing at aim
time (camera rendering, target projected on screen, occlusion checked and
clear) and a separate fresh helper frame with an increasing clock. The framing
does not authenticate those pixels or imply optical focus. The timed cut-settle
wait is also separate from the fresh-frame check. Bindings, saved files and
script cleanup are checked by the script; inspect independent restoration
separately. Match the three
JPEGs to `attachments[0..2].sha256` in that order using
`(Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()`.
A missing or mismatched file blocks review. Inspect both panels in each
picture. Report separately whether just one turns pink and returns to its original look, or whether the view is inconclusive.


## Historical live evidence

The earlier `787226c` run passed its mechanical gate but did not pass visual
inspection. Later, the Windows operator reported two successful checks in one
disposable offline Story Mode session, on build `1794606036` / protocol 4, using
`c7796b958851362e0404dec15128bafc373f59c5` plus the capture change
`f3b3e4aea3a1b87c18d128a7d9a637c0e38d4752`. The two angles included a repeat
at 67°. In those operator-reviewed local stills only the target turned pink;
the twin stayed unchanged, undo returned the target to blue, and separate
checks reported no residues, a released camera and zero shared overrides. A
positive watcher in the repeat saw both panels appear and then disappear.
The installed add-on binary's source revision was not established.

Those findings are specific to those runs and their original scripts, local
attachments and runtime. They do not authenticate the captures in this
checkout, establish optical focus, or verify another branch or the framing
contract above. Changing the verification script changes its identity;
do not reclassify older receipts under the new check. The new framing proof
boundary has fixture coverage and requires a separately pinned live run
before claiming it passed live.

That pinned run came next, at `a5eff165aa15bf286b038ff3ef1ab1761f8df705`, in a
fresh disposable offline session on the same build. The focused
`--one game --expect <sha> --all --only "palette: game:"` receipt passed:

- **Capture.** The three attachment hashes matched the saved stills.
- **Pictures.** A reviewer saw only the target turn pink, an unchanged twin and
  the target restored by undo.
- **Cleanup.** A separate read-only pool watcher saw both panels appear and then
  go. Jobs, overrides, camera state and panel handles returned to baseline.

The capture preflight used the default 450 ms settle. A control aim with
`cutSettleMs: 0` gave a near-black frame. Framing came from the director's
projection and raycast at aim time, not from the pixels. Optical focus was not
measured, and the installed add-on's source revision was again not established.
