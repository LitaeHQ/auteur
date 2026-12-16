# Read the scene before choosing a subject

Ask **help** for `world.survey`. In **run**, take one snapshot and reuse it for different
questions. Below, find a vehicle with a corroborated driver and look for props ahead of
*that vehicle*, regardless of which way the player or camera is facing.

```js
const s = await world.survey({ radius: 40, limit: 10 });
const car = world.select(s, { role: 'driven' }).matches[0];
if (!car) return { found: false, coverage: s.coverage, reports: s.links };
const props = world.select(s, { from: car.handle, kind: 'object', side: 'ahead', withinM: 15 });
return { car, props, source: s.source, coverage: s.coverage };
```

- **Reported:** one protocol-4 `world.discover` operation per survey, using the ledger,
  seats, nearby lists (zero extra hops) and pools when available. `source.runtime`
  distinguishes the game from the simulator. The receipt time is the server clock, not a
  render timestamp. Pose, speed, model hash and driver/vehicle fields are addon reports,
  not independent verification. An optional `catalogueLabel` is a cached name.
- **Derived:** `nearby[].distanceM` is 3D distance from the query centre; `localM` is
  metres right, forward and up from the **player**, using heading only. `world.select`
  recomputes both relative to its `from` handle. `side` tests a half-plane, not a view
  cone. `nearestShown` uses only the displayed sample including the player. These are
  point distances, not clearance, collision, reachability or visibility tests.
- **Relationships:** `links[].status === "driver"` requires the ped's vehicle and that
  vehicle's driver to point to one another. A one-way report, conflict or missing peer
  does not qualify. `usingVehicle` alone does not establish a passenger seat. No driver
  report does not mean vacant. Ownership in the ledger is not permission to change an actor.

## When the answer is incomplete

`radius` is 1–200 m, default 40. An explicit `center: [x,y,z]` does not load a distant
part of the map. The addon returns at most `limit` per kind (1–12, default 8).
The shortlist keeps up to **that many total**, besides the player. It favours one
nearest representative of each requested kind before filling remaining slots by
distance. `coverage.counts` gives found, received and shown counts per kind;
`discarded` counts bad or duplicate rows and `omitted` counts valid rows dropped by
the shortlist. Even complete coverage is scoped to the loaded query. Try
`kinds: "objects"` (or `"vehicles"`, `"peds"`) or use `world.scan` for more results.

## What moved?

```js
const a = await world.survey();
await sleep(600);
const b = await world.survey();
return { delta: world.changes(a,b), coverage: [a.coverage,b.coverage] };
```

Both `world.select` and `world.changes` work on saved, complete JSON surveys without
new observations. Only compare surveys from one game build, process and addon instance.
The session mark groups observations; it does not authenticate supplied data.
A changed model, kind or ledger ID blocks comparison of that handle. Even identical
handles and models can be reused. `newlySeen` and `notResampled` describe the sample,
not creation or deletion. A position shift is not evidence that a specific path was
followed. Recheck a candidate with `await entity(handle).inspect()` before acting.
