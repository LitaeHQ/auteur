# Plate Match: native cuts between independent rehearsals

Find a match-on-action boundary between **two separate, fixed-camera
rehearsal clips**. Use explicit colored marks on one known plane: four
ordered corners, independent withheld controls, and a moving pivot plus
tip. The plates can differ in angle, source frame rate and when the
movement happened. No global clip synchronization is assumed.

Use the local CLI for actual media. It can write an editable picture-only
OpenTimelineIO draft, exact measurements, and two PNG pairs of actual
decoded frames:

```sh
node tools/post/match-action-plates.mjs --spec plates.json --name gallery-match
```

All sources must be explicit, bounded local MOV/MP4/M4V files inside the
spec directory. The output name is an unused simple basename in that
directory. This keeps both original links usable, without overwriting,
rewriting, renaming or uploading the source files. A rejection saves the
report and measured points, but writes **no** edit or positive evidence
pair. Rejected results exit 2. Invalid media/spec errors exit 1.

## Plate contract

The fixture generator in `tools/tests/plate-match-fixture.mjs` writes a
complete example spec and two different small authored clips. Its
important fields are:

- `format:"auteur.action-plate-match/1"`, `name`, plane dimensions in
  metres `planeM:[width,height]` and exact editorial `outputRate:[n,d]`.
- `markers.corners`: four `{id,rgb}` controls, in the same fixed
  northwest, northeast, southeast, southwest order on the authored
  plane. `markers.checks`: two to four **withheld** `{id,uv,rgb}`
  controls. Their UVs are interior, distributed plane positions, with
  top-left origin, not pixel coordinates copied from the plate.
- `markers.pivot` and `markers.tip`: separately identifiable
  `{id,rgb}` codes on the moving, approximately rigid marker pair.
  `markers.extentM:[min,max]` bounds their coplanar separation. Pick
  distinct stable codes already visible in both clips; no marker is
  hallucinated from a body or prop. Detection requires one compact
  connected component per code. `detector` optionally bounds
  `tolerance8`, `minPixels`, `maxPixels`, `maxDiameter` and
  `minFill`. Color is measured in decoded RGB8, not HDR brightness.
- `outgoing`, `incoming`: `{file,rate:[n,d],trim,window:[lo,hi],anchorFrame}`.
  Frames are zero-based decoded presentation ordinals. The outgoing
  `trim` is the locked kept **start**, its candidate boundary is the
  kept **exclusive end**. The incoming candidate is the kept
  **inclusive start**, its `trim` is the locked **exclusive end**.
  Each inclusive candidate window spans at most twenty native frames.
  `anchorFrame` has the fixed and withheld controls unobstructed.
- Clips are CFR, unrotated, progressive and square-pixel, at most
  96 frames, 76,800 pixels per frame edge-bounded at 480,
  ordinary local 8-bit SDR video, and zero presentation timestamp on
  their first frame. Use a short rehearsal excerpt when the larger
  material falls outside these bounds. Packet time and actual decoded
  frame count are checked. Declare a native rate exactly, for example
  `[24000,1001]`, not an approximate decimal. Mixed source rates are OK
  only where both trims land exactly on the requested editorial grid.

## What qualifies a cut

1. **Register each clip independently.** Solve its perspective plane
   from the four corners, test unrelated withheld controls, and
   refuse weak, flipped, contradicted or missing control geometry.
   Recheck these fixed controls from the first kept frame through the
   last kept frame and needed native motion brackets. A drifting
   camera or missing control cannot be patched by fitting the moving
   subject. Moving marks must be reliable in the cut brackets; they
   need not remain on screen in unrelated lead-in/out frames.
2. **Compare one action phase, not identical file time.** Use both
   source-exclusive-A and source-inclusive-B boundary observations
   to compare recovered planar pivot and tip, heading, pre/post
   world motion and per-second speed. Separately require compatible
   screen motion; a visually backwards action can still be wrong
   even with nearly identical calibrated stage phase. Weak/dwelling
   directions, intervening backwards steps, unsupported native
   samples and a backwards displayed step are refused. Configure
   tighter independent thresholds under `gates` if needed.
3. **Keep the model and shown samples separate.** In a mixed-rate
   edit the last output frame can use a prior outgoing source frame
   even though the next outgoing frame determined the phase. The
   display PNG uses the exact prior-frame output-grid readback and
   incoming first source frame; the boundary PNG uses the two matched
   phase source frames. Their exact RGB-byte digests and tile offsets
   are in the report. Camera viewpoint, world marker motion, and
   authored pose estimates are never labeled as an observed 3D solve.
4. **Do not force a winner from repetitive motion.** If distinct
   motion phases rank nearly identically, report both but write no
   linked edit. Narrow the explicit native windows rather than rely
   on arbitrary source index. The published draft uses only a
   qualified native constant-speed trim, with original source hashes
   and a separate decoded-evidence key. It is picture-only: no audio
   conform, format transcode, editor playback/import check, or release.

For a script that already has exact native point measurements,
`plateMatch.plan` accepts the same interpreted data as
`<name>-measured-points.json`. It never reads a file and cannot claim
those points were actually decoded. `plateMatch.plan` distinguishes a
calibration refusal, a missing/weak native witness, no valid cut pair,
and an ambiguous repeated phase; read `rejections` and
`nearestRejected` before adjusting the brief.

The independent gallery example cuts at outgoing boundary 18 and incoming
frame 23, while showing the outgoing native frame 17 in the last display
sample. The native clocks are 24000/1001 and 30000/1001. Its editable
draft keeps source ranges [0,18) and [23,43), and the calibrated pivots
are approximately 6.4 mm apart at the intended phase. The negative
reversed-view source independently passes both withheld plane controls
but loses the qualified edit when the real screen motion reverses.
