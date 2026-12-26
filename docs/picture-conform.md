# Prepare a ramp or hold as a local picture file

Use `tools/post/conform-edit-picture.mjs` to make the video file required by
an [editorial turnover](editorial-turnover.md). It reads an authored
[edit-time spec](edit-time.md) and one local source, then writes a silent
MOV at the exact requested output frame rate. Native-speed cuts should
stay editable and do not need this step.

## Prepare a short reveal

Save `picture-conform.json` next to `wide.mov`. Use a source at 24 fps;
the example needs at least 12 available source frames. Create the
`prepared` folder next to the spec.

```json
{
  "format":"auteur.picture-conform/1",
  "segment":"reveal",
  "frameRate":"24/1",
  "source":{"file":"wide.mov"},
  "edit":{
    "fps":24,
    "sources":{"wide":{"fps":24,"frames":60}},
    "segments":[
      {"id":"reveal","source":"wide","outputFrames":24,
       "pins":[{"at":0,"frame":0},{"at":24,"frame":12}]},
      {"id":"hold","source":"wide","outputFrames":6,"holdFrame":12}
    ]
  }
}
```

```sh
node tools/post/conform-edit-picture.mjs --spec picture-conform.json --out prepared/reveal.mov
```

Change `segment` to `hold` and write a separate `prepared/hold.mov` for
the held shot, using a file with at least 13 source frames. Keep the same
authored edit in both specs and in the turnover. Each JSON report
contains a `conformed` object ready to combine into the turnover spec;
place the `.otio` next to the spec so its relative file paths resolve.
Use `24000/1001` for a 23.976 fps project authored at the equivalent
numeric rate, not `24/1` or the rounded value 23.976.

## What is conformed

- Each output frame takes the legal prior source frame on the authored
  map. Fractional source positions do not invent motion-blurred or
  interpolated pixels. A hold repeats the one selected picture. Cuts
  and exclusive trim ends cannot pull from the subsequent shot.
- Use one local MOV, MP4 or M4V with one video track, 2×2 through
  1920×1080, and a declared and decoded count of 1–360 frames. The
  source is restricted to square-pixel, progressive, supported 8-bit
  formats without HDR or rotation tags. Each decoded PTS must land on
  the declared source clock; VFR, duplicate or missing times are
  refused, regardless of the advertised average rate. If the file
  begins after the take's start, set `source.sourceFrame0` to the
  integer source frame of its first picture. For a longer take, make a
  separate short lossless source excerpt and declare that origin.
- Install ordinary local `ffmpeg` and `ffprobe` binaries on the path,
  with the MOV/MP4 demuxer and PNG encoder. The tool uses no shell,
  asset search, external MOV references or network. Source and output
  stay inside the spec directory, and any existing output is preserved.
- The output has a lossless PNG track in a MOV container: lossless
  **after conversion to RGB24**. It is not a color-managed master;
  source metadata, HDR and embedded audio are not carried forward.
  Use an already conformed WAV for the separate mix track. The output
  is verified for encoded frame count, dimensions and presentation
  timestamps before delivery. Compatibility with a particular editing
  application and synchronization with actual events are not checked.

Run `node --test tools/tests/conform-edit-picture.test.mjs`. With
FFmpeg tools installed, the tests generate independent sources, compare
every decoded output RGB byte to the selected source picture, reject
irregular timestamps, and link both results into an actual turnover.
