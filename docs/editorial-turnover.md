# Hand an Auteur edit to a finishing editor

A film that `film.cut` makes brings its own timeline and files: [Go on in another editor](cutting.md#go-on-in-another-editor). This page is
for an edit that was planned frame by frame with [`editTime`](edit-time.md), whose files somebody else has.

Use `turnover.inspect` to see which cuts are ready to link and which
need rendered files. Use `tools/export/export-edit-otio.mjs` to write the
actual OpenTimelineIO project. Straight-speed cuts stay editable with
their original source timecode and handles. The exporter never replaces
a speed ramp or freeze with an ordinary clip or trusts an editor to
interpret an approximation.

## Produce a turnover

Save `turnover.json`:

```json
{
  "format":"auteur.editorial-turnover/1",
  "name":"Parcel reveal",
  "globalStartFrame":86400,
  "edit":{
    "fps":24,
    "sources":{"wide":{"fps":24,"frames":60},"detail":{"fps":60,"frames":180}},
    "segments":[
      {"id":"opening","source":"wide","outputFrames":12,
       "pins":[{"at":0,"frame":8},{"at":12,"frame":20}]},
      {"id":"insert","source":"detail","outputFrames":12,
       "pins":[{"at":0,"frame":20},{"at":12,"frame":50}]}
    ],
    "beats":[{"id":"bell","segment":"insert","atFrame":16,"sourceFrame":30}]
  },
  "media":{
    "wide":{"file":"takes/wide.mov","frames":60},
    "detail":{"file":"takes/detail.mxf","frames":180}
  }
}
```

```sh
node tools/export/export-edit-otio.mjs --spec turnover.json
node tools/export/export-edit-otio.mjs --spec turnover.json --out reveal.otio
```

The first command reports the plan without writing a file. The second
adds two editable trims to a picture track. The edit is 24 frames at
24 fps; the insert uses 30 frames at 60 fps. The bell becomes a
zero-duration track marker at output frame 16, relative to the start.
`globalStartFrame` can set a project timecode origin (86400 is 01:00:00
at 24 fps); it never changes the source trims.

In MCP, `turnover.inspect(spec)` takes the same object and returns the
report as `ready`, `draft`, or `blocked`, with `written:false`.
Save your authored input, not a rounded `editTime.plan` summary.
The normal [edit-time rules](edit-time.md) still apply when an input
source has cuts or a cue moves a pin.

## Relink and replace precisely

- `media` keys are original source IDs. `frames` is the available file
  frame count, at the source's stated frame rate. `sourceFrame0` is the
  frame on the **authored source clock** that starts the file. If it is
  6 and the edit starts at source frame 8, the file has two frames of
  handles before the used range. `mediaStart` is the file's start
  timecode expressed as a frame at its own rate, not an edit position.
  Both default to zero. An optional `label` names the media reference.
- Only a solved curve that stays at normal speed (one source second per
  output second) produces an editable native clip. The tool checks all
  cubic intervals, including beat-constrained parts. A clip with the same
  overall source and output duration can still contain a speed ramp.
- For a ramp or hold, use the report's `planKey` and `outputFrames`.
  Use the [local picture conformer](picture-conform.md) or render the
  exact segment separately at **edit fps**, then map its ID
  under `conformed` to `{file, frames, planKey, mediaStart?, label?}`.
  A prepared clip must contain exactly the segment's output frame count.
  A stale key or mismatched count blocks the file. The key binds the
  planned coordinates, not the content or validity of the linked media.
  The local tool does not generate any of these clips.
- With no binding to original media, the default is to block. If a
  paper-only turnover is useful, set `placeholders:true` for explicitly
  marked `MissingReference` entries on *native* clips. This does not
  turn ramps or freezes into placeholders.
- An optional `mix:{file,sampleRate,frames,offsetSamples?,label?}` adds
  an already-conformed stereo WAV on a separate audio track. Its
  declared available sample span must cover the whole edit. This does
  not retime or mix audio, and does not change any embedded audio in
  the linked videos. Use picture-only media if needed by your editor.

File references must be simple relative paths using forward slashes,
relative to where you place the `.otio` file. No URLs or absolute paths.
The exporter does not open or check the linked files, rename assets, or
overwrite a turnover. Blocked specifications return exit 2 without a
file; invalid input or an output path that already exists returns exit 1.

Tested against the official [OpenTimelineIO 0.18.1 reader](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/releases/tag/v0.18.1).
Run `node --test tools/tests/export-edit-otio.test.mjs` for CLI and
disconnected MCP checks. If the Python library is installed, it also
checks timeline start, clip offsets and trims, track duration and beat
positions through the official reader. A reader pass does not verify
media sync, GUI import into a particular editor, or live game behavior.
