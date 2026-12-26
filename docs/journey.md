# Did the trip actually happen?

`ped.drive` tests initial speed. Use `journey.drive` for one or more measured stops,
or `journey.watch` to apply the **same checks without giving any orders**.

```js
// Start as a passenger in a known car with an NPC already driving.
// Substitute two world points on your road. These numbers illustrate the format.
const car = await me.vehicle();
if (!car || await me.seat() === -1) return "Start as a passenger";
const driver = await car.driver();
if (!driver) return "Seat an NPC driver first";
const route = await journey.plan([[50,0,4], { at: [50,70,4], radiusM: 12 }]);
const trip = await journey.drive(driver, car, route.stops, { passenger: me });
await check("I arrived via both stops", trip.arrived && trip.reached === 2);
return trip;
```

- Pass **1–16** world XYZ points in metres or place names. The optional plan step
  resolves **every** name before dispatch, rejects ambiguous names and overlapping
  consecutive zones, and returns reusable `.stops`. XYZ works offline. A named point
  may be a building's centre, not an accessible road. Check `.places` and `.warnings`.
- Default 3D radius: 15 m (1–200). A leg must start **outside** and end with an
  observed sample inside. Via points are pass-through. The final stop requires
  speed ≤2 km/h across 750 ms of samples. Set `settleMs: 0` for a pass, or
  `{ at, radiusM, settleMs }` on any stop (0–30000 ms). Exiting, faster travel or
  a sample gap over twice `everyMs` plus 100 ms restarts that interval.
- Driving uses the existing NPC task (`speedKmh: 45`, range 5–180; `style: "calm"`
  or another `ped.drive` style). No seat setup, spawning or teleport is requested.
  Only known car models qualify. For a human driver use
  `await journey.watch(me, car, stops)`. An optional `passenger` must stay in the
  same seat. Each sample checks seat occupants, existence, health status, position,
  speed and heading together. No sampled driver change is accepted.
- `everyMs` defaults to 250 (100–1000). `stallMs` defaults to 15000 (1000–600000,
  or 0 to disable): fewer than 2 m of displacement outside the zone. Red lights
  can trigger this. `timeoutMs` is one wall-clock budget after preflight, default
  60000 (500–600000), not per stop. In-flight game calls can overrun it, notably
  the initial speed test and retry (up to 12 seconds). Give the script's
  `timeout_s` at least 15 additional seconds. A new task won't start within
  15 seconds of the script deadline.
- Inspect `arrived`, not just script success. Each leg includes the start, last
  sample, nearest distance, sampled travel (sum of chords in metres), maximum
  absolute heading change **from that leg's start** (degrees), and settled time.
  The drive task's `moving` flag is context only. `verified` concerns sampled
  arrivals and occupants, not continuous movement, path quality, the cause of
  motion, parking, visuals or subsequent behaviour. A brief crossing between
  samples may be missed. Fast teleports or interruptions between samples may
  escape detection.
- Invalid plans or unsupported setups throw before driving. A missed leg stops
  the sequence: inspect `reason`, `reached` and the last leg before trying again.
  `partial` means some stops passed or evidence is incomplete. On failure after
  dispatch the command requests a task clear only for the same NPC still at the
  wheel. `stopTask: "dispatched"` **does not verify a stop**. A failed dispatch,
  disconnect or script cancellation can leave a task running. Do not mix other
  task or seat changes into a drive. No restoration of previous tasks, driver
  settings or position. Success leaves the last drive task alone.

## Reproduce

`node tools/check/check-journey.mjs` runs offline with synthetic samples and a test bridge
for the real language entry point. On Windows, with the simulator and facts built,
run `node tools/check/verify.mjs --sim --only journey:` for two legs, a passenger, a turn
and simultaneous independent observation. Neither is live-game evidence.

### Small live control (not run)

Offline Story Mode only. Use a disposable save and a car you control. Start
stationary on a flat, clear, straight road, with an NPC at the wheel, yourself
in a passenger seat and at least 80 m of clear roadway ahead. This **replaces
the NPC's task and moves the car**. Run in MCP `run` with `timeout_s: 60`:

```js
const car = await me.vehicle();
if (!car || await me.seat() === -1 || await car.speed() > 1) return "Start parked as a passenger";
const npc = await car.driver();
if (!npc || await npc.isPlayer()) return "An NPC must be driving";
const [x,y,z] = await car.pos(), h = (await car.heading()) * Math.PI / 180;
const stops = [[x - 60*Math.sin(h), y + 60*Math.cos(h), z]];
const opts = { passenger: me, radiusM: 15, everyMs: 200, settleMs: 800, stallMs: 0 };
const control = await journey.watch(npc, car, stops, { ...opts, timeoutMs: 1200 });
if (control.arrived || control.reason !== "timeout" || control.legs[0].sampledM > 1)
  return { control, skipped: "Need a stationary negative control" };
const trip = await journey.drive(npc, car, stops, { ...opts, speedKmh: 30, timeoutMs: 30000 });
return { control, trip, driverAfter: (await car.driver())?.handle, seatAfter: await me.seat() };
```

Report the build, car, complete result and any game warnings. Expect a stationary
negative timeout, then one reached stop, last distance ≤15 m, speed ≤2 km/h,
settled time ≥800 ms, matching driver handle and passenger seat. If the task
moves but misses, keep the miss and its nearest distance. Do not label it a pass.
