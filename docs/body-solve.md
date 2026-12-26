# Body Solve Desk: from calibrated 3D marks to editable rigid motion

Use this when the output needs to be a moving parent you can attach a prop or proxy
to, not a cloud of independently animated tracking points. The tool solves a
translation and proper rotation at every original native frame from fit markers.
It keeps an author-declared, genuinely different off-plane marker out of the fit,
then checks the exported pose against that witness from the same original pictures.

This is an offline editor's handoff, not a Blender plug-in, camera/geometry calibration,
marker identity check, physical sync detector, or an import into a running game.
Nothing is fitted between sample keys, and no scale, reflection, dynamics, geometry
deformation, or source-frame replacement is allowed.

## 1. Prepare the real source track batches

Use [Motion Witness](motion-witness.md) to prepare two to four exact local batches
over the **same byte-pinned native photos, actual RGB, declared time grid, fixed
camera calibration, and fixed controls**. Use different moving marker names and
nonoverlapping color signatures between batches. One batch can hold all three fit
markers, and another the independent witness. Another rig can have its own marks.
The tool needs the original JSON and its local source PNGs, as well as the actual
exported `world-track.json` and `motion.glb` in each named original folder.

Keep an independent copy of the exact recipe and receipt **file** SHA-256 values
when accepting the original results. The receipt pin is the complete saved JSON
file, not its internal canonical-content `sha256` string. The body solve reopens all
related named files, reconstructs the original world tracks from the images, and
compares both original artifacts exactly. A new hash for edited receipt bytes cannot
make them replay correctly.

## 2. Declare the original source clock and body-local metre positions

`bodySolve.schema()` and `bodySolve.plan(spec)` are inert, disconnected-safe MCP
methods. They give an exact recipe and checks without reading local files. For example
(replace digest placeholders with the independently kept SHA-256 values):

```json
{
  "format": "auteur.body-solve/1",
  "title": "Rehearsal cart turnover",
  "clock": {"num": 30000, "den": 1001, "firstFrame": 1351, "frames": 6},
  "sources": [
    {"id": "basis", "spec": "basis.json", "specSha256": "<64 HEX>", "folder": "basis", "receiptSha256": "<64 HEX>"},
    {"id": "controls", "spec": "controls.json", "specSha256": "<64 HEX>", "folder": "controls", "receiptSha256": "<64 HEX>"}
  ],
  "bodies": [{
    "id": "CartRig",
    "markers": [
      {"id": "nose", "role": "fit", "localM": [-0.71, 0, 0.03]},
      {"id": "seat", "role": "fit", "localM": [0.62, 0.03, 0.17]},
      {"id": "pivot", "role": "fit", "localM": [0.04, 0.18, -0.78]},
      {"id": "rear", "role": "withheld", "localM": [0.17, 0.75, 0.53]}
    ],
    "gates": {"fitErrorM": 0.025, "witnessErrorM": 0.04, "minAltitudeM": 0.08, "maxStepM": 0.8, "maxStepDeg": 80}
  }]
}
```

All names must be distinct and one marker never owns two bodies. Body axes are
authored right-handed X/Y/Z in metres around the desired pivot. At least three fit
points must form a non-collinear chart, and an independently named withheld point must
be off that chart's plane. Extra fit or held-out marks can strengthen the check.
The sampled step gates are an explicit rejection threshold, not a motion law.
Use only named ordinary relative files and directories under the recipe. No symlink
or incidental adjacent file is accepted.

## 3. Create and reopen

```sh
node tools/export/export-body-solve.mjs --spec RIG.json --out NEW-directory
node tools/export/export-body-solve.mjs --spec RIG.json --verify EXISTING-directory
```

The exact folder holds `rig.glb` and `rig-proof.json`. Proof records bind original
accepted sources, the shared native frame evidence and per-frame residuals, fit
versus withheld markers, signed observed chirality, and the GLB bytes. The local
binary has two STEP channels per body (translation and quaternion rotation), with
fixed marker/pivot attachments as children. glTF uses X, Z, −Y from authored XYZ,
and animation seconds start at zero for the first original native frame. Use the
exact rational rate and original frame origin in the receipt to align editorially.
Any smooth interpolation or physical constraint added later is an authored choice,
not something established by this receipt.

Import `rig.glb` into Blender as glTF 2.0 and edit or attach to the named parent.
This is a geometry-independent parent rig; the export does not copy an existing
asset or guarantee that a mesh attaches at the intended origin unless you author
its transform correctly.

If the calibration/footage disagrees, a marker shifts on the body, a reflection
reverses the held-out witness, or an exported key exceeds declared tolerances with
the **actual** Float32 translation/rotation, the tool refuses the entire handoff,
prints a frame-specific diagnostic and creates no output. A stale byte pin or
altered artifact is an integrity error, not a candidate for automatic repair.
