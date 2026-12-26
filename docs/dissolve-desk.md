# Witnessed Dissolve Desk

Pick a visually usable dissolve from a handful of **authorized native
overlap handles**, rather than assuming anything played over the same
timeline beats will blend cleanly. The desk measures declared picture
signals on real decoded RGB pictures. It refuses to release a dissolve
that makes a protected cue disappear or shows two independently placed
versions of the same subject.

This is picture-only, from supplied already aligned/rated input stills. It
does not align two cameras, retime clips, grade, restore cadence, compare
audio, track semantic objects or assume that a color signal is readable text.

## How it decides

1. Supply consecutive native source stills for both takes and declare their
   exact rational rates. They must match; conform differing rates in their
   own separate witnessed steps. Use the same raster dimensions and known
   SDR-sRGB code response on both takes. At most 36 supplied frames per
   handle, 16–480 pixels per side, 76,800 pixels per raster, and 5 MiB
   of canonical encoded input. Declare output timeline start and positive
   before/overlap/after frame counts.
2. Offer 1–8 choices with the exact first outgoing and incoming native
   frame that may be mixed, explicit `linear` or `smooth` blend, and
   integer preference (lower wins). There must be enough real original
   handles for the unmatched head and tail. The overlap uses incoming
   weight `(j+1)/(N+1)` or its smoothstep for frame `j`. It reads exactly
   two original native frames at each of those addresses and encodes the
   linear-light RGB result. Bookends do not change a single code value.
3. Declare distinct **fit** and **witness** regions, signal/companion
   background color signatures, and an exact editorial interval for each
   required constraint. Same-source fit and withheld regions must not
   overlap. Candidate selection observes only fit constraints. It retains
   the first fit-passing choice by preference and stable ID, then freezes
   it. Check the original, held-out separate cues on that one choice only.
   A failed independent observation retains the diagnostic and refuses the
   entire edit; it is not permission to search for another favorable score.
4. `visible` means the actual final picture preserves the polarity and
   required fraction of the original encoded RGB contrast at the observed
   feature/ground samples. `exclusive` tests known placements on both
   original sides during the overlap. If both remain distinguishable in
   the actual blend, matched masks must overlap sufficiently and their
   independently observed centers must be close. It detects a concrete
   double exposure, not every possible artistic ghost. Missing or
   pixel-ambiguous feature/ground evidence does not establish absence.

## Run locally with real supplied PNGs

Schematic rows (add the remaining native frames and probes):

```json
{
  "format":"auteur.witnessed-dissolve-brief/1",
  "name":"Relay to wide",
  "size":[120,80],
  "startFrame":880,"before":3,"overlap":6,"after":3,
  "out":{"rate":[24000,1001],"frames":[{"sourceFrame":102,"pngFile":"out/102.png"}]},
  "in":{"rate":[24000,1001],"frames":[{"sourceFrame":205,"pngFile":"in/205.png"}]},
  "options":[{"id":"aligned","outStart":105,"inStart":205,"curve":"linear","preference":0}],
  "probes":[
    {"id":"hero_out","phase":"fit","side":"out","rect":[10,10,106,38],
     "foreground":[246,169,42],"ground":[30,37,48],"tolerance8":0,"minPixels":10},
    {"id":"hero_in","phase":"fit","side":"in","rect":[10,10,106,38],
     "foreground":[246,169,42],"ground":[30,37,48],"tolerance8":0,"minPixels":10},
    {"id":"badge","phase":"witness","side":"out","rect":[70,45,101,67],
     "foreground":[239,58,100],"ground":[37,45,57],"tolerance8":0,"minPixels":10}
  ],
  "checks":[
    {"id":"no_double","type":"exclusive","phase":"fit","from":883,"exclusiveEnd":889,
     "probe":"hero_out","other":"hero_in","minRetention":0.31,"maxGapPx":4,"minIou":0.51},
    {"id":"keep_badge","type":"visible","phase":"witness","from":886,"exclusiveEnd":887,
     "probe":"badge","minRetention":0.46}
  ]
}
```

```sh
node tools/export/export-dissolve-desk.mjs --spec inputs.json --out NEW_review --frame 886
```

The optional frame argument selects exact rendered diagnostics; omit it
for the middle of the overlap. PNG paths are explicit regular files
inside the specification directory. The CLI uses FFmpeg and ffprobe,
never overwrites a folder, and independently decodes/checks the issued
lossless PNG/RGB24 QuickTime files. Exit 0 means the supplied native edit
was checked and delivered. Exit 1 means evidence refusal and no edit or
MOV. Exit 2 means invalid inputs, encoding tool failure or output setup.

- `checked-dissolve.mov` is the exact native picture-only result.
- `dissolve.otio` is a three-clip, editable timeline that links the
  unmodified outgoing and incoming image-sequence handles and the exact
  baked overlap MOV. It does **not** substitute a different NLE dissolve
  curve or expose fabricated source frames. The original trims can be
  adjusted; editing the overlapping weights means re-running the supplied
  recipe and its independent checks.
- `native-dissolve-map.json` binds source IDs, native frame counts,
  rational clock, hashes and weights. MOV samples use file-local time
  starting at zero; the OTIO puts them at the authored editorial origin.
  The sidecar keeps the exact numerator and denominator even if the
  receiving application represents frame rate as a floating value.
- Diagnostic PNGs contain the actual native source pictures plus the
  mathematically blended comparison. A refusal label stays in metadata
  and the report; no native video or editorial handoff is issued.

## Disconnected MCP

Supply `png` (or `rgb8`) canonical base64 for each picture, not `pngFile`.
Keep the source asset files outside the chat. The compact API gives source
hashes, full frame address bindings and diagnostics, not file access:

```js
const result = dissolveDesk.plan(spec);
if (!result.clock) return result;
const f = dissolveDesk.frame(result, result.clock.firstFrame + spec.before);
const ready = dissolveDesk.handoff(result);
return { selected:result.selected, result:result.state, gate:ready.state, frame:f };
```

Use a previously trusted `renderKey` as `expectedKey` when replaying. This
pins the original bytes, all options and gates, blend policy and output;
it does not authenticate the original archive. No process, camera, game or
audio is involved. The complete fixture runs with
`node --test tools/tests/dissolve-desk.test.mjs`.
