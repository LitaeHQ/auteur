# Export and replay a contact-transfer review bundle

A successful transfer is easier to review when the rejected motion
hasn't vanished. `export-set-performance.mjs` runs the existing
[SetPerformance](set-performance.md) workflow and writes a new,
self-contained offline evidence directory. It preserves the authored
source, each recorded failed destination attempt, and the repaired
take as separate review images. It does not create another encoder,
run the game, or decide that a scene is production-ready.

```sh
node tools/export/export-set-performance.mjs --spec authored-transfer.json --out NEW-directory
node tools/export/export-set-performance.mjs --verify NEW-directory
```

To include a reusable copy of the supplied authored input and verify
the workflow by rerunning it from scratch:

```sh
node tools/export/export-set-performance.mjs --spec authored-transfer.json --out NEW-directory --include-recipe
node tools/export/export-set-performance.mjs --verify NEW-directory --replay
```

`--include-recipe` is optional because the authored scene description
may be more detail than a review recipient needs. Replay requires it.
Replay uses a fresh offline solver instance with the same code and
checks the transfer, manifests and all emitted bytes. Encoder or
solver changes can therefore legitimately make a later replay differ.

## Review files

- `transfer.json`: canonical SetPerformance receipt, stage-match
  checks, destination repair attempts and the two performance package
  identities.
- `frame-evidence.json`: full authored integer-frame guard witnesses
  for both sets and every recorded attempt. Exact editorial and
  presentation time are rational coordinates. The ledger maps each
  Playblast tile to the pose SHA at that frame. It includes at each
  repaired frame the original key-only and final position/direction
  errors for every matching guard, not just the one that failed.
- `source.png`, `target-00-failed.png`, and later numbered files:
  synthetic authored proxy pixels. A failed strip cannot act as
  accepted evidence. Only a truly accepted terminal attempt is named
  `*-accepted.png`. Default review frames include openings, ends and
  available repair/witness frames. To choose the exact displayed subset
  manually, use `--review-frames 0,6,12`. This does not reduce guard checks.
- `retargeted-keys.json`: complete repaired root/local XYZW keys and
  declared rig, tied to the accepted destination package. This file is
  written only for a successful all-frame transfer. Use the same
  declared key/timing interpolation and separately review actual output.
- `manifest.json`: exact clock, source/destination hashes, per-file
  SHA-256, byte counts and scope. Written last after reserving a new
  directory. No existing files are overwritten.

If the transfer fails, normal export exits unsuccessfully and doesn't
create the directory. `--inspect-failed` explicitly preserves that
result for diagnosis, with negative labels and no accepted key export.
It still exits 2 so software can't mistake it for a normal delivery.

The verifier checks the file inventory, byte hashes, canonical receipt
hashes, exact frame clocks, pose-to-tile links, accepted/failed labels,
guard counts and recalculated repair deltas. It verifies integrity and
record correspondence, not authorship or authentication. This remains
authored proxy evidence only: no between-frame contact, actual game
state, independent media capture, collision, appearance or release
authority is established.

The role palette, tile positions, and count dictionary stay bound to the exact
image receipt and named performance roles. Counts describe only authored proxy
rays: visible, behind and tied partition the projected pixels. Verification
checks the archived bytes and metadata together; `--replay` also rerenders the
supplied recipe to reject internally consistent but inaccurate counts.
