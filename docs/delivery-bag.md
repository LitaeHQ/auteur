# Freeze an explicit production handoff

The production bag keeps a shot package's **actual bytes**, expected roles,
editable timeline links and bounded technical evidence together. It is
especially useful when an updated derivative accidentally ships with a receipt
from an earlier render. It uses [BagIt 1.0, RFC 8493](https://www.rfc-editor.org/rfc/rfc8493.html)
inside an ordinary, deterministic USTAR archive. It does not publish or send
anything, read a Git worktree wholesale, or assert that a shot is ready to merge.

## Plan a package

Supply a JSON file listing **every chosen asset** and its expected SHA-256:

```json
{
  "format": "auteur.delivery-bag/1",
  "title": "Night arrival",
  "revision": "cut-07",
  "intent": "technical-review",
  "requiredRoles": ["binaural-wave"],
  "entries": [
    {
      "id": "dry",
      "role": "source-media",
      "file": "assets/dry.wav",
      "path": "source/dry.wav",
      "sha256": "<SHA-256 of dry.wav>"
    },
    {
      "id": "headphone",
      "role": "binaural-wave",
      "file": "review.wav",
      "path": "audio/review.wav",
      "sha256": "<SHA-256 of review.wav>",
      "dependsOn": ["dry"],
      "evidence": "headphoneProof"
    },
    {
      "id": "headphoneProof",
      "role": "technical-receipt",
      "file": "review-report.json",
      "sha256": "<SHA-256 of review-report.json>"
    }
  ]
}
```

Use the exact lower-case 64-hex digest in each field. `file` is inside
the spec's folder; `path` is inside the bag's `data/` directory
and defaults to `file`. Filenames must be portable ASCII,
case-consistent, with no parent components. Nothing is discovered recursively
or downloaded. Up to 32 files, 128 MiB per file, 192 MiB total.

`deliveryBag.plan(spec)` checks roles, missing dependencies/receipts,
cycles, and path collisions from MCP without reading bytes. It returns a
deterministic topological order, **not** a trusted file/receipt check. The CLI
then checks actual files against all those digests:

```sh
node tools/post/pack-delivery-bag.mjs --spec delivery.json --out cut-07.tar
```

The archive has no source absolute paths, current timestamps, links or
executable files. A second build from the same package values and payload bytes
is byte-identical, including when input declarations are reordered. It writes
nothing if a gate blocks and never overwrites an existing archive.

## Link edit and technical evidence

| Role | Intended payload | Technical-review receipt |
| --- | --- | --- |
| `source-media` | Original or separately supplied still/audio/picture | None; bytes/checksum only |
| `production-notes` | Markdown, text or JSON | None; bytes/checksum only |
| `editorial-timeline` | Manual or Auteur `.otio` | Reads supported relative local target URLs; all must identify declared packaged media dependencies |
| `sdr-preview` | Auteur's HDR-to-SDR PNG | Encoded PNG hash and the declared direct HDR source hash |
| `score-midi` | Auteur's editable score | Encoded Standard MIDI File hash |
| `lens-stmap` | Auteur's lens EXR | Encoded map hash and explicit direction |
| `photometric-ies` | Auteur's angular fixture file | Encoded IES hash and finite modeled luminous flux |
| `binaural-wave` | Auteur's headphone WAV | Rendered WAV hash and all reported dry input hashes |
| `review-video` | A captured clip under technical review | Passing `audit-clip-cadence.mjs` receipt with exact source clip hash |
| `technical-receipt` | JSON produced by a supported checker/exporter | Witness only; not a media dependency |

A `technical-review` bag needs at least one role that binds a
technical receipt to bytes. Every such selected artifact must carry its
role-specific receipt. A `draft` bag may omit these receipts, but
a receipt you do include must pass and be current. Both modes check the
declared role file signature where supported, and the same output/input
hashes rather than the filename, title or a generic “pass” flag. Current
output formats with no suitable byte-bound receipt can be carried as
`source-media`; that makes no technical verification claim.

For an OTIO in `data/picture/scene.otio` with a
`sources/take.mov` reference, put the consumed take at
`data/picture/sources/take.mov` and declare the take's ID in
the timeline's `dependsOn`. The packer does not rewrite a path or fetch
a target. Remote URLs, parent paths, undeclared media and unsupported
reference types are refused. Technical review refuses missing placeholders;
a draft can explicitly keep one. It verifies those file names and bytes, not
that a particular editor decodes the clips or plays them in sync.

The tar contains its BagIt declaration, `data/` payload,
`manifest-sha256.txt`, `tagmanifest-sha256.txt`,
`bag-info.txt` and `auteur-graph.json`. The receiver can verify
payload and tag checksums with any standard BagIt verifier after unpacking.
The graph records the stable order, required roles, included dependencies,
and exactly which hashes each technical report binds. A hash protects
consistency, **not authenticity**: a forged receipt with matching fields is
still supplied evidence. No test is rerun in a renderer, editor, game,
machine or on a display by the packer.
