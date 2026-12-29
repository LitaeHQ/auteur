# Pulldown Desk: recover an exact native-speed source

A lossless picture handoff can contain a **3:2 cadence** rather than its original progressive frames. Use Pulldown Desk to turn a known, silent 29.97 hard weave or a 59.94 whole-picture frame-hold export into an editable, exact 24000/1001 source. It changes neither running time nor color codes. It does not convert an arbitrary 60 fps recording, "improve" motion, deinterlace individual exposures or reinterpret an edit as slow motion.

Use [Clip Cadence](clip-cadence.md) first when you only need to distinguish display timestamps from picture changes. The desk is a separate, deliberately strict *recovery* path. For example, a clip from a game or emulator with changing generated frames, variable insertion, a missed frame or a simple 2:2 cadence is not a valid input.

## Start from a known intermediate

- Use an upright, square-pixel, lossless **RGB24 PNG-in-MOV** intermediate with exactly one picture track and the declared full-range SDR transfer. Materialize the actual held frames or woven scanlines losslessly **without** an automatic bob/deinterlace or temporal filter. Source pictures must start at zero on the exact CFR clock. The desk opens every sample and checks its clock, format and number. It refuses to drop audio, subtitles, timecode tracks, a fourth channel or HDR metadata; keep those in your edit and use this new media as a *picture-only* relink.
- Choose `woven-fields` for actual 30000/1001 samples comprising two interleaved rows (raster even lines belong to the top field). Choose `held-frames` for actual 60000/1001 progressive whole-picture holds. Neither choice is inferred from a filename or FPS alone. Unknown/progressive field metadata is normal for RGB PNG storage; an explicit supported woven tag must agree with the repeat evidence.
- Mark every cadence discontinuity as its own ordered run from the exact complete-cycle boundary. One full cycle is five woven samples or ten held frames, delivering four frames at 24000/1001. Full cycles must cover **all** included material. There is no implicit trim, extra terminal frame, or time shift. Each run needs at least two learning cycles and two further test cycles. A completely frozen or ambiguous validation window is not a useful witness. Prepare shorter clean selects if you exceed the 160-delivered-frame or data bounds.
- Most ordinary lossy sources will fail repeated-byte checks even where movement looks the same. Don't quantize the whole picture or loosen a threshold to get a pass. Missing, mismatched and mixed input is explicitly unsupported.
- If a camera, render or original pre-pulldown export can give you independent reference pictures, optionally include their RGB frame digests as `witnesses`. Hash **headerless row-major rgb24 bytes**, not PNG/MOV file bytes, on the same raster and transfer. An anchor must be in the run's held-out portion, not the learning prefix. A check only proves equality to the supplied reference bytes, not who produced them.

Save a UTF-8 manifest beside your media. Example (replace the digest with that of your real source):

~~~json
{
  "format": "auteur.pulldown-desk/1",
  "title": "Night arrival",
  "source": {
    "file": "takes/weave.mov",
    "sha256": "<64 lowercase hexadecimal characters>",
    "mode": "woven-fields",
    "transfer": "srgb"
  },
  "raster": [1920, 1080],
  "runs": [
    {"id": "walk", "cycles": 4, "learnCycles": 2},
    {"id": "reaction", "cycles": 4, "learnCycles": 2}
  ]
}
~~~

~~~sh
node tools/post/pulldown-desk.mjs --spec pulldown.json --out restored-night-arrival
~~~

`pulldownDesk.plan(manifest)` is the MCP entry point for checking the manifest shape and seeing exact input/output frame spans. It does not open files or tell you whether the cadence is actually present. Only the local command reads the named file, within the manifest directory, and creates the new output on success. An evidence refusal exits 2 and leaves no output. Setup, decoder, invalid arguments or existing-output errors exit 1.

## Read the evidence

For each run, the learning checks require a unique match among both repeat phases; woven material also tests both time orders of top and bottom rows. Fixed-phase checks then run on **all** held-out material. The held-out set must itself distinguish the selected recipe from every rival, but cannot change that recipe. A mid-run change is a failure, even if a different recipe would work later. Exact repeated whole planes/frames are compared from actual decoded RGB bytes, not metadata or similarity scores.

The command then creates `restored.mov`, reopens it, verifies actual progressive RGB codes, exact frame cadence/count and color signaling, and writes `pulldown-proof.json`. Its frame lineage records each selected source sample/row parity, every consumed duplicate unit, and the reopened picture SHA-256. A complete raw frame may have even rows from one source sample and odd rows from another. No row is interpolated, blended, or thrown away unless the repeated plane is byte-identical. Use the resulting file, rate, digest, encoding, and half-open available frame range from `output` as a new independent native-speed source for editorial turnover. Old timeline source labels or application timecode are not imported for you.

**What's not proven:** Native sensor/engine frame chronology, perceived motion, or any in-game result. Exact repeated fields constrain cadence, but a unique input line may already be wrong. The desk cannot tell that without independent reference pixels. It does not claim the chosen boundary is creatively correct, display comfort, sync with separate audio, or suitability for master delivery. If mixing authentic 29.97 interlaced footage with telecined material, keep those ranges separate for a qualified transfer instead of forcing this proof.
