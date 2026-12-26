# Give a dry sound a modeled room

Use `roomSound.plan` to see how one rehearsal sound arrives at a fixed
listening position. A side wall can remain audible even when a prop
blocks the direct line. The tool checks the actual modeled reflection
point and **both** legs; it does not add a generic echo just because
there is a wall in the scene.

```js
const room = {
  listener:{pos:[0,0,1.2],forward:[0,1,0]},
  emitter:[0,4,1.2],
  walls:[
    {id:"right-wall",center:[3,2,1.2],u:[0,1,0],v:[0,0,1],
     size:[8,3],lossDb:-8,lowPassHz:2200}
  ],
  occluders:[
    {id:"counter",min:[-.15,1.8,.8],max:[.15,2.2,1.5]}
  ]
};
const output = roomSound.plan(room);
return output.state === "planned" ? {
  paths:output.paths,refusals:output.excluded,
  taps:roomSound.taps(output,24000).taps
} : output;
```

Here the counter blocks the four-metre direct ray, but the sound reaches
the wall at `[3,2,1.2]` and travels about 7.21 m to the listener. It
arrives from the listener's right, about 9.36 ms after where the direct
ray would have arrived. This is a geometric result, **not** a
measurement of a room or of audio from GTA.

## Supply explicit geometry and a clock

- Use metres. A wall is a finite rectangle with a center, perpendicular
  `u` and `v` directions, and full `size:[width,height]` in metres.
  It is an opaque geometric obstacle as well as a possible reflector.
  Include floor or ceiling rectangles if they act as reflectors; a side
  that is not supplied cannot be checked.
- The reflection requires emitter and listener on the same side of the
  wall and a point away from the rectangle's edges. `edgeMarginM`
  defaults to .02 m. A reflective path that touches an inclusive
  occluder box, crosses another wall, or duplicates another reflection
  point is refused rather than counted as extra gain. Sound that bends
  around a corner is not modeled.
- `lossDb` is adjustable per reflection (default -8), and optional
  `lowPassHz` colors that path only. Path gain falls as
  `referenceM / distance` above the reference distance (default 1 m).
  `dryDb` and `wetDb` apply independently (0 and -3 by default).
  Stereo gain is equal-power pan from the **arrival** direction and
  given listener axes, not a head-related transfer function.
- `origin:"direct-distance"` measures all delays relative to the
  theoretical direct arrival, even when it is blocked. Use
  `origin:"emission"` to include direct propagation time. The
  default `soundSpeed` is 343 m/s and `maxDelayMs` is 300 on the chosen
  origin. The model returns both accepted paths and named refusals.

## Render a real rehearsal WAV

Put one supported-rate, mono, signed PCM16 `bell.wav` next to
`room.json`:

```json
{
  "format":"auteur.room-reflections/1",
  "sampleRate":24000,
  "sourceFile":"bell.wav",
  "peakCeilingDb":-2,
  "scene":{
    "listener":{"pos":[0,0,1.2],"forward":[0,1,0]},
    "emitter":[0,4,1.2],
    "walls":[{
      "id":"right-wall","center":[3,2,1.2],"u":[0,1,0],"v":[0,0,1],
      "size":[8,3],"lossDb":-8,"lowPassHz":2200
    }],
    "occluders":[{"id":"counter","min":[-0.15,1.8,0.8],"max":[0.15,2.2,1.5]}]
  }
}
```

```sh
node tools/post/render-room-reflections.mjs --spec room.json --out counter-echo.wav
```

Use `"impulse":0.5` **instead of** `"sourceFile"` to render only a test
impulse and inspect the arrivals or import them into an offline
convolver. Do not mix the input over the output again if the latter
already contains a direct signal. No sound is fetched or resampled.

Each arrival is an explicitly causal, two-sample fractional delay.
An optional one-pole low-pass has a bounded tail, cut after -100 dB
relative amplitude. The renderer measures every output sample after
summing paths and checks peak headroom before writing. A blocked model
or excessive sample peak returns exit 2 with no WAV. Nothing gets
limited, auto-normalized, or overwritten. A successful WAV is not
proof of true peak, loudness, perceived realism, or live game acoustics.

Run `node --test tools/tests/room-reflections.test.mjs` to check geometry,
fractional sample timing, filtering, local WAV output and the disconnected
MCP. If available, FFprobe also reads the actual written stereo stream.
