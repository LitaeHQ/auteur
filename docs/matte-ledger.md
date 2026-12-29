# Make reselectable Cryptomatte EXRs from existing visible mattes

Use Matte Ledger if you already have separately exported object coverage
maps and need a compositor to pick the same named objects across supplied
native frames. This does not calculate an ID from beauty pixels, reconstruct
layers, decide which object is in front, or re-create a deep render.

Ask MCP help for “pack supplied object ID coverage masks into Cryptomatte
EXRs without dropping overlapping ranks,” then read `matteLedger.schema()`.

## Prepare the original coverage exports

1. Supply one **grayscale8 untagged noninterlaced PNG** for every stable,
   uniquely named object and every original frame. These are **already
   visible weights after occlusion/sample filtering**, not ordinary
   pre-occlusion alpha layers to stack. Each byte represents coverage out
   of 255. Do not apply a gamma curve to those values. An absent object
   needs an explicitly supplied zero matte. Record exact original PNG
   SHA-256 values, source frame numbers and a reduced native rational FPS.
2. Keep the names stable. Unicode labels are supported if normalized to
   NFC; the UTF-8 bytes are hashed. IDs use MurmurHash3 and its prescribed
   conversion to finite float32 bits. A post-conversion name collision
   blocks the original brief instead of aliasing two actors.
   [Psyop Cryptomatte specification](https://github.com/Psyop/Cryptomatte/blob/master/specification/cryptomatte_specification.pdf),
   [reference hash conversion](https://github.com/Psyop/Cryptomatte/blob/master/nuke/cryptomatte_utilities.py).
3. From independently supplied compositor values or a held-out source
   reference, record at least three whole-pixel expected sums per frame:
   one empty, one with multiple visible named IDs, and one with some
   remaining background. Expected codes for all names plus background
   must equal 255. An expected edge from the same unvalidated export, or
   a value copied from `pick()`, is not independent evidence.
4. Choose 2, 4 or 6 ranks. If the total named coverage is under 255, the
   unassigned remainder is an explicit null/zero-ID rank. If named weights
   exceed 255 or the needed ranks exceed your grant, this tool refuses
   **the entire sequence**. It does not clamp, normalize, or silently
   discard the lowest coverage object.
   [Psyop ID ranks and null background](https://github.com/Psyop/Cryptomatte/blob/master/specification/IDmattes_poster.pdf).

```js
const m = matteLedger.plan({
  format:'auteur.matte-ledger/1', title:'Dock signage',
  viewport:[320,180], layer:'CryptoObject', maxRanks:6,
  clock:{source:'dockShot',num:24000,den:1001},
  names:['Ferry/Hook','Café/Sign','Rail guard'],
  // Each {frame,mattes:{[name]:{sha256,png OR image}}}; exact native addresses.
  frames:suppliedNativeCoverageFrames,
  // Each {id,frame,at:[x,y],expected:{[everyName]:0..255},background:0..255}.
  witnesses:independentSelectedPixelCodes,
});
if (m.state !== 'cryptomatte_ready')
  return {m,failed:matteLedger.inspect(m,m.failed[0].frame)};
return {m,handoff:matteLedger.handoff(m).artifact?.output};
```

`inspect` shows an exact native frame/pixel at which coverage or a
different named selection fails. `pick` reads ranked IDs and their
weights from actual encoded EXR rank bytes. `mask` re-extracts a named
union as real **untagged grayscale coverage data**, not display
color. A correct total isn't a correct matte if another named object
received the coverage. Only the complete proved sequence can export
selected previews or an EXR handoff.

## Export and verify the exact bytes

`handoff` binds source identities, frame numbers, channel/manifest
metadata, separate witnesses and real EXR digests. `wirePage` transfers
the exact machine-readable proof; `check(original,artifact)` replays
the actual source bytes and rank output. The public MCP methods never
read or write local files themselves. For native delivery save the same
original JSON brief with embedded base64 PNGs, not an ephemeral MCP image
index, and run explicitly from the repository:

~~~sh
node tools/export/export-matte-ledger.mjs --spec MATTE-BRIEF.json   --out NEW-MATTE-DIRECTORY --expect EXPECTED_HANDOFF_SHA256
~~~

`--expect` is optional but protects against a different source brief or
change since MCP proof. It pins the handoff's stated `sha256`, not the
SHA of a pretty-printed JSON document. The exporter writes only to a new
directory, once, and fails before writing on any bad native frame or
mismatched proof. It emits one uncompressed float32 single-part scanline
EXR per supplied native source frame; number gaps are retained. The
manifest includes the same stable IDs even when an object is absent in
one supplied frame. It does **not** embed the beauty render; keep
original picture and its independent registration evidence alongside
the matte files. Do not convert ID channels to half float or display
color data; those are bit identifiers, not image color.

This proves numerical coverage and documented encoded rank semantics
only. A compositor version or pipeline not exercised separately should
not be marked compatible. No beauty/image identity, in-game state,
actual motion, camera or time interpolation was established here.
