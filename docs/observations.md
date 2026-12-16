# Read a large result without losing half of it

Use `observations.open` **inside** the first `run`, before its result is formatted.
It cannot recover a result that has already been cut. These three calls package
data in memory; they do not query or change the game. Your source calls still
have their own costs and limits.

### Sample once, ask more questions later

For example, read up to four vehicles **from the ledger**, retaining its coverage
figures, the per-vehicle shader counts, warnings and any failed reads:

```js
const cars = await world.find({ kind: "vehicle", limit: 4 });
const rows = [];
for (const car of cars) {
  try {
    rows.push({ handle: car.handle, materials: await car.materials() });
  } catch (e) {
    rows.push({ handle: car.handle, failed: String(e) });
  }
}
return await observations.open({
  source: "world.find", matched: cars.matched ?? null, truncated: cars.truncated ?? null,
  searched: cars.searched ?? null, rows
});
```

Return **one page alone**. In the next `run` on the same server, copy the exact
`next` token into `return observations.page("…")`. Repeat until `next` is null.
Use the `snapshot` token to replay page 1. Do not mix pages from different
snapshots even if their input hashes match. A restart of the language worker, ten
minutes since opening, or four newer snapshots invalidates the tokens. A new
invocation of the standalone MCP CLI also starts a new server.

Often you don't need to read every page. For example, on a later `run`, filter
the full frozen read, including the values not yet returned:

```js
const s = observations.read("…"); // snapshot, not next
return {
  source: s.source, matched: s.matched, truncated: s.truncated,
  rows: s.rows.map(({ handle, materials: m, failed }) => failed
    ? { handle, failed }
    : { handle, reported: m.shaderCount, received: m.shaders.length,
        glass: m.shaders.filter(x => x.role === "glass").length })
};
```

`read` returns a fresh copy. Returning it in full would once again be subject to
ordinary display limits. To page a large projection, open it as a new snapshot
and carry the source id and caveats along.

### Scope and wire format

* `openedAt` is when the data was packaged (Unix milliseconds), not a game
  timestamp. Source reads may have occurred in different frames. All pages
  together describe only the supplied JSON. `worldComplete` is always null:
  a partial source stays partial. Recheck current handles and conditions before
  acting. A snapshot is neither visual proof nor a restore plan.
* Require pages 1 through `pages` from the same `snapshot`. Each record's
  `path` starts at the input root (`[]`); numbers are array indexes, strings
  are object keys. Set that location to `value` (including null), or parse
  `json` as one JSON value when the normal display would round numbers, clip an
  array or alter a nested object. For long strings concatenate `text` for that
  path, checking contiguous `offset` from zero to `length` in UTF-16 code units.
  Use own properties when rebuilding objects. Check `inputBytes` and `sha256`
  against UTF-8 `JSON.stringify` of the reconstructed data in original order.
* Pass plain JSON: finite numbers, arrays without holes or extra properties,
  plain records with enumerable data fields, strings, booleans and null. Normal
  JSON rules apply (`-0` becomes `0`). Project entities to identifiers and data;
  keep extra array properties such as `matched` outside the array. Unsupported
  values, getters, cycles and oversize inputs are rejected rather than dropped.
* Limits: 2 MiB of JSON, 100,000 values, depth 32, keys up to 256 UTF-16 units,
  plus a 16 Mi-character cap on expanded page records. Select a smaller subtree
  for unusually long paths or high overhead. No file or saved game state is used.

`node --test tools/tests/observations.test.mjs` exercises the real MCP server
with a synthetic multi-vehicle read on an absent pipe. It tests transport and
selection, not any live game's materials or rendering.
