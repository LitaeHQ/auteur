# Check a planned reveal against paired pixels

A projected box can be behind a modeled screen while a reflection, a
transparent part or an inaccurate mesh still changes pixels. Use
`capture.matte` to investigate an independently isolated **pixel effect**.
It does not tell what is visible or what caused it.

## Design the four observations

Keep the same pose, lens, crop, output dimensions, exposure and colour
encoding. Hold the subject at the same mark and verify identities and
times separately. If the test cannot isolate an effect without changing
other things, don't pretend a before/after scene is a controlled pair.

| Pixels | What you intend to change |
| --- | --- |
| Reference off | Clear view, controlled target effect off |
| Reference on | Same clear view, just target effect on |
| Treatment off | Proposed setup (e.g. behind a screen), target effect off |
| Treatment on | Same proposed setup, just target effect on |

The off/on labels are your experimental controls, not measured game states.
The treatment baseline may differ **within** the target crop; for example,
the screen may cover it. Keep independent control patches outside the
target unchanged across all four observations, and inspect them for camera
motion, exposure drift, traffic, reflections or a moving overlay. Don't
reuse stale pixels. Identical encoded rasters might be independent stills
of a static view or the same still twice; the comparator cannot tell.

## Send aligned RGB8 crops to `run`

Supply four **base64 raw RGB8** crops in row-major order (RGB, three bytes
per pixel, no alpha, no header). Decode your actual images separately with
an approved local image pipeline and keep the original reports and media.
Do not pass PNG/JPEG bytes, URLs, paths, RGBA, unrelated stills, or different
coordinate transforms. Use 8–192 pixels per axis and at most 16,384
pixels. Crops reduce payload, but don't rescale differently between pairs.
Pick rectangles in crop pixels using half-open
`[left,top,right,bottom]` (at least 16 pixels each). Include one to three
unrelated nonoverlapping control rectangles.

```js
// Each named variable is the raw RGB8 base64 for that independently
// reviewed crop. This snippet doesn't capture, open or decode an image.
return capture.matte({
  width:64, height:48, target:[4,4,36,36],
  controls:[[42,4,56,20],[42,24,56,40]],
  reference:{off:clearOff,on:clearOn},
  treatment:{off:screenOff,on:screenOn},
  mask:true
});
```

With a minimum per-channel change of `threshold` (default 12 code levels),
the clear pair defines reference support. The treatment pair then shows
a **matching** signed change (default tolerance 20 code levels), a
**suppressed** change (quiet with detectable directional headroom), a
**different** signature, or **no headroom** (e.g. a bright channel was
already clipped). A treatment-only change outside reference support is
**novel** and might indicate misalignment, another effect or scene motion.
Nothing here separates a prop from its reflection, glow, shadow, or
unrelated changes with the same RGB signature.

The result withholds matching and suppression percentages when controls
drift across or within the pairs, too few reference or comparable pixels
remain (`minSupport`, default 16), or there are too many novel or ambiguous
pixels. Look at `counts`, `issues` and `regions` for the diagnostic.
The default caps are 2% changed control pixels, 5% novel outside-support
pixels, and 10% ambiguous on-support pixels. Setting a looser threshold
after a failed take doesn't establish a better observation. `regions`
are bounding rectangles, not the shape. Optional `mask:true` returns
only classification rows for the target region (up to 2,048 pixels and
64 rows): `+` matching, `-` suppressed, `?` different, `c` no headroom,
`!` novel, `.` quiet outside reference support.

Start with [the reveal geometry](reveal.md) to choose potential times and
foreground cover; gather the pairs separately if the real setup allows.
If the model predicts total cover but the effect persists in half the
supported pixels, investigate the conditions and inspect the original
stills. Neither number establishes whether a particular person or prop
was visible. `visibility` and `semanticVerdict` always remain null.
Keep any timeline, camera lease, actual video review and cleanup
separate. A four-still comparison does not establish a continuous take.

`node --test tools/tests/paired-matte.test.mjs` uses only invented RGB
samples and a real disconnected MCP. The cross-tool test deliberately
disagrees with a supplied reveal model; it does not simulate or render GTA.
