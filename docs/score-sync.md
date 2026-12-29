# Score-to-picture MIDI conformance

Use this when cut points and musical hit points are known, but a composer needs
an **editable MIDI tempo and note track** synced to those frames. It performs the
inverse of [rhythm planning](rhythm.md): there, an existing pulse guides the edit.
Here, the edit and authored score grid guide MIDI tempo. It does not recognize a
beat, compose a melody, open footage, render audio, or play MIDI.

## Two cuts, one held-out hit

```js
const s = {
  format: "auteur.score-sync/1", title: "Night arrival",
  fps: {num: 24000, den: 1001}, ppqn: 960,
  anchors: [
    {id: "start",  frame: 0,   tick: 0},
    {id: "reveal", frame: 48,  tick: 3840},
    {id: "end",    frame: 120, tick: 7680}
  ],
  checks: [{id: "door", frame: 84, tick: 5760, toleranceUs: 10000}],
  meter: [{tick: 0, beats: 4, unit: 4}, {tick: 3840, beats: 7, unit: 8}],
  tracks: [
    {name: "Keys", channel: 1, program: 4, notes: [
      {tick: 3840, length: 1920, pitch: 57, velocity: 85},
      {tick: 5760, length: 1920, pitch: 64, velocity: 90}
    ]},
    {name: "Percussion", channel: 10, notes: [
      {tick: 5760, length: 240, pitch: 36, velocity: 100}
    ]}
  ]
};
const p = scoreSync.plan(s);
return p.state === "planned" ? scoreSync.midi(p) : p;
```

This example encodes 500,500 and 750,750 microseconds per quarter note
(119.880120 and 79.920080 quarter notes/minute). The held-out door at tick 5,760
lands at 3.503500 seconds, and the file ends at 5.005000 seconds. Tick locations,
notes and markers remain editable in any importer that supports these SMF
features. Program numbers are MIDI values 0–127, not a DAW's 1-based display.
Channel 10 is conventional General MIDI percussion; imported instruments and
sound still depend on the receiving setup.

## Keep timing pinned to the cut

Pass an original local `editTime.plan(...)` receipt to
`scoreSync.forEdit(editPlan, scoreSpec)`. Replace `frame` with a
`segment` ID, an optional `edge: "start" | "end"` (default start),
and an optional integer `offsetFrames`. Pin the first and last anchor to
the beginning and exclusive end. When the cut moves, recompute from the new
original edit receipt: the notes stay in their musical positions but their wall
times change. A held-out hit pinned to a different edit location will refuse
export if the new map misses it. A fractional edit requires an explicit exact
rational picture rate matching the supplied edit rate. Prefer one shared
picture clock rather than rounding each cut to milliseconds.

Save a JSON version of the score as `score.json`. For edit-backed use,
the CLI accepts `{"edit":{...},"score":{...}}`, where `edit` is
the plain input configuration, not a previously returned report.

```sh
node tools/export/export-score-midi.mjs --spec score.json --out night-arrival.mid
```

The exporter prints a timing receipt and SHA-256, never overwrites an existing
file, and writes nothing when a conform is blocked. From MCP,
`scoreSync.midi(p)` returns `base64` of the same file plus
byte length and SHA-256; it accepts only the original successful same-call plan.

## Timing contract and limitations

- Anchors are strictly ordered integer frame/tick pairs beginning at 0/0 (up
  to 18). Set 96–9,600 PPQN in multiples of 24. Default PPQN is 960.
- A separate set of up to 18 checks measures known picture hits **excluded**
  from the tempo fit. No check can reuse an anchor's tick. No check means no
  held-out evidence.
- Fit a constant integer MIDI tempo for each anchor interval against the
  absolute endpoint, carrying prior quantization error. This is a deterministic
  fit, not a global search over nearby tempo choices or tempo ramps. Each anchor
  is checked against exact rational elapsed time. The default 250 µs anchor and
  10,000 µs held-out tolerances are expressed in microseconds.
- The default tempo bounds are 45–210 quarter notes/minute and at most
  40 quarter notes/minute change at an anchor. Explicit bounds may permit a wider
  range, but no fit quietly overrides them. Meter changes must start on
  a bar line under the previous meter; an optional `metronomeClocks`
  overrides the click interval expressed in MIDI clocks. Compound meter does
  not redefine BPM in the tempo report.
- Up to 16 instrument tracks with an exclusive channel each, and a total of up
  to 192 notes. Same-pitch, same-channel overlaps are rejected, but adjacent
  retriggers and polyphony are allowed. There are no controller, sustain,
  pitch-bend, or SysEx events.
- The file's conductor track holds tempo, meter, location markers and the
  exclusive duration; note tracks share its PPQN clock. Enable **tempo map
  import** and align the DAW's picture origin to the MIDI start. Some editors
  import note tracks without tempo/marker metadata by default.
- Measured results are arithmetic and encoded-file timing, not capture sync,
  film appearance, musical quality, or any live game signal. Integration tests
  exercise private MCP with no game requests and independently parse the
  produced file with Java Sound when a source-launch-capable JDK is available.
  See [MIDI Association: Standard MIDI Files](https://midi.org/standard-midi-files)
  and [the MIDI file format overview](https://midi.org/about-midi-part-4midi-files).
