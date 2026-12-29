# Mesh Closure: repair only the named holes in native virtual artwork

Use Mesh Closure when a virtual set asset already exists as an OBJ and one panel opening needs an explicit patch. This is not a new layout, automatic remeshing, mesh healing by guesswork, or a request to cap every opening. Original faces, per-corner OBJ UV/normal references, and supported labels carry through; the patch is separate and deliberately has no texture coordinates or authored normals. The tool checks the patch itself against other authored faces, including a flange hidden from the front.

## See, authorize, replay

This simple source example is an open tetrahedron. Save it as source.obj or supply the same text to public MCP:

    v 0 0 0
    v 1 0 0
    v 0 1 0
    v 0 0 1
    f 1 2 4
    f 2 3 4
    f 3 1 4

1. **meshClosure.scan(obj,{welds?})** reports existing directed open loops. Each result shows original one-based positional indices, exact metre strings, and a loop SHA-256. If an intentional UV seam used duplicate position indices, offer the exact weld before scanning. For example **welds:[{keep:7,merge:[13]}]** preserves one existing position and changes just those positional references. The supplied positions must be exactly coincident. No near-point collapse, averaging, or width inflation occurs, even a nanometre away. Per-corner UV/normal assignments remain independent.
2. **meshClosure.plan(obj,options)** takes caps such as **{loop:yourScanHash,group:"RoofPatch"}** using the returned exact digest. Include the same weld decisions you scanned with. Use **keepOpen:[anotherLoopHash]** to preserve a known hole, and use **requireClosed:true** only if all remaining boundaries should be gone; it rejects a still-open asset. The repair preserves every other loop, not only ones named keepOpen. The on-wire positional table may be compacted by a weld, so a rescan of the *output* may give an unchanged opening different index numbers and a new identity hash.
3. An approved cap is a simple planar polygon triangulated from the original rim. A nonplanar outline, ambiguous fan/winding, missing or stale hash, coplanar overlap, or any transverse crossing of the cap is not accepted. The intersection check uses exact coordinates, covers surviving original faces and other added caps, and allows only the intended shared boundary. A cap cannot inherit a passage or appearance claim from a topological match. In a closed result the reported signed volume belongs to the modeled oriented surface; it is not proof that the original source was globally non-self-intersecting.
4. **meshClosure.page(plan,{offset:0,length:4608})** supplies exact OBJ windows. Concatenate decoded bytes following next offsets and check SHA-256. **meshClosure.check(obj,options,manifest)** independently rebuilds and compares the source, explicit actions and native asset. A digest is not visual confirmation.

File workflow:

    node tools/export/export-mesh-closure.mjs scan source.obj
    node tools/export/export-mesh-closure.mjs scan source.obj options.json
    node tools/export/export-mesh-closure.mjs plan source.obj options.json review-output
    node tools/export/export-mesh-closure.mjs check source.obj options.json review-output

Write the actual scanned loop hash into options.json before plan. A scan with options uses only its weld decisions. Plan requires a fresh destination and writes repaired.obj and manifest.json. The filename does not imply protected holes were closed. Check refuses unexpected files and mismatched native bytes without rewriting them. For welded topology in Blender, import as metres, +Y forward/+Z up, without splitting objects/groups into separate meshes; original object/group labels remain in the file.

The accepted OBJ subset is bounded and intentionally explicit: vertex positions (metres, at most nine decimal places), per-corner numeric UV and normal references, simple planar faces of 3–16 vertices, and single local object, group, material-name or smoothing labels. External material libraries, paths and other OBJ directives are rejected; labels are not external lookups. Scientific notation and silent coordinate rounding are not supported. The plan caps up to eight 64-vertex loops, with at most 6,000 source triangles and 160,000 exact collision checks after bounding filters. A bound exceeded is **inconclusive**, not proof the cap is impossible. The workflow edits supplied virtual artwork only. It does not repair actual models in a game, determine material or load behavior, infer unseen scenery, or certify real physical clearance.
