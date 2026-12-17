# Check a rack focus on supplied dailies

A good camera key or a feasible [focus model](focus-design.md) does not show
what the output pixels look like. Rack Dailies is one small offline workflow
for supplied opaque SDR PNG samples. It checks that usable detail actually
changes from a named near detail to a named far detail, without claiming
that a control changed with the shot or that an optical focus setting caused
the observed change. It never advances a camera or reads a video.

Ask MCP help for **"verify the rack focus in supplied dailies, with a sharp
near detail, a soft far detail and an unchanged stationary control"**.
Read `rackDailies.schema()` before preparing an unfamiliar brief.

## Prepare a witness

- Freeze the same **three independent physical or authored details** before
  evaluation. Pick near and far features that are meant to trade emphasis
  and a stationary control that should retain its detail. Mark a stable,
  isolated light-to-dark edge at each role. Mark the same real detail in
  each sample, not the strongest edge you can find that day.
- Record original native frame addresses and a reduced rational playback
  clock. Declare at least two samples in each held state and one during the
  transfer. Deliberately keep any desired timing gaps or failed frames.
  Searching through inputs to pick successful frames would change the
  question. Adjacent sampled frames do not prove anything between them.
- Use actual opaque sRGB8 RGB(A) PNG bytes and include their SHA-256. Do
  not add sharpen, rescale, tone-map or locally enhance a role, and do not
  present the same decoded pixels as multiple independent evidence frames.
  A genuinely static identical encoded frame also cannot prove an independent
  observation here; conservatively acquire a distinct source sample.
- For each frame, supply three distinct half-open integer rectangles and
  signed pixel-edge endpoints. Endpoints run toward a **positive brighter
  side** by normal `[-dy,dx]`; if geometric orientation is correct but
  polarity is dark, reverse the endpoints. Use a straight but **slanted**
  isolated edge, not an axis-perfect one. Each entire marked segment and
  ±8-pixel normal band must fit inside the rectangle. Long edges and adequate
  row phases avoid unsupported oversampling. Keep clipping and competing
  edges outside the bands.

```js
const rack = rackDailies.plan({
  format: 'auteur.rack-dailies/1', transfer: 'srgb',
  title: 'Focus from ferry lever to timetable',
  viewport: [960, 540],
  clock: {source:'ferryRack',num:24000,den:1001},
  roles: {near:'lever',far:'timetable',control:'windowFrame'},
  windows: {near:[71,73],transfer:[75,77,79],far:[81,83]},
  // Each object is {frame,sha256,png,marks}; image: N can replace png.
  // Three authored marks per frame:
  // {lever:{rect:[L,T,R,B],edge:[[x,y],[x,y]]},timetable:{...},windowFrame:{...}}
  frames: suppliedNativePngSamples,
});
if (rack.state !== 'sampled_rack_proof_ready') {
  return {rack,problem:rackDailies.inspect(rack,rack.failed[0]),
    strip:rackDailies.render(rack)};
}
return {rack,strip:rackDailies.render(rack),sampleCue:rackDailies.handoff(rack).artifact.cutNote};
```

The optional thresholds in `schema()` are bounded. Freeze them against
your creative requirements; they are not interoperability, optical, or
audience standards. The default min sharp and max soft thresholds are
0.23 and 0.16 cycles per image pixel. Near/far must both meet their hold
obligations and their measured separation. The transfer witnessed from
the last near sample to the first far sample cannot materially reverse or
return to near dominance after far takes over. The stationary control must
stay sharp, within the measurement band, and match the original control
measurement for focus, contrast and edge location within bounded tolerance.

## Interpret the result

- A slanted line yields measured luminance at many subpixel phases,
  normalized by independently sampled left and right plateaus. Insufficient
  phase occupancy, reversed polarity, low contrast, clipped/noisy plateaus,
  excess ringing, off-line edges or incomplete spread fail instead of
  generating confidence. The monotone crossings give measured 10–90
  width; a tapered derivative's sampled frequency response gives the first
  50% contrast crossing under Nyquist. An unresolved stronger edge has only
  a lower bound, which can satisfy a sharp hold but not time-order or control
  drift comparison. This calibrated-by-input proxy is **not ISO lens MTF**;
  placement, local texture, tonal processing and compression can affect it.
- `inspect(rack,frame)` identifies exactly which role failed at each native
  frame. Retake or reacquire the named failed sample with the same authored
  obligations. Don't drop a problematic transition frame or use endpoint
  success as proof of the whole rack.
- `render(rack)` attaches a native-pixel proof strip: the declared near role
  on top, far in the middle, and original control at the bottom.
  The reported tile map binds each crop to its exact source PNG and absolute
  frame. No source pixels are resized, sharpened or marked over. A rejected
  sequence can still produce a **diagnostic-only** strip.
- `handoff(rack)` only seals a complete proof. The portable cue brackets
  the last measured near-dominant and the first measured far-dominant
  addresses. It is not a switch instant, EDL, instruction to retime,
  real-footage approval or game result. Use `wirePage(rack,{offset,length})`
  to transfer unrounded archive JSON by digest; `check(original,artifact)`
  independently decodes all original byte identities and replays the proof.
  Keep the original frame bytes and images with the sealed artifact.

No game/native request, capture, visual confirmation, human review,
continuous timing or permission to release is implied. For a live source
verify actual runtime separately, then give this tool independent samples.
