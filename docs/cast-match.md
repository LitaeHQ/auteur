# Find a cast, not just the nearest actor

Use `castMatch.suggest` to match a bounded authored cast to a
[world survey](world-survey.md). The closest person to the driver mark
may be the courier. Checking roles one by one also lets one actor fill
two roles. This method checks the whole assignment, including which car
has a corroborated driver and which people can independently meet their
marks. It never binds, spawns, moves, enrols, or grants control of an
entity. Ambient actors aren't eligible by default.

This synthetic setup describes the geometry and known model of a
car through three explicit roles:

```js
const spec = {
  roles:{
    driver:{kind:"ped",near:[-3,2,1],radiusM:3},
    taxi:{kind:"vehicle",near:[-3,2,1],radiusM:3,models:["0xF"]},
    courier:{kind:"ped",near:[-2,1,1],radiusM:3},
  },
  relations:[
    {kind:"driver",roles:["driver","taxi"]},
    {kind:"distance",roles:["taxi","courier"],rangeM:[.5,4]},
  ],
};
const proposal = castMatch.suggest(savedSurvey, spec);
return proposal;
```

Use a complete survey **object** in that same script or saved as JSON.
A printed, truncated list of neighbours is not a survey. These calls
consume supplied surveys without any new addon request. Acquire
`world.survey` separately only when you want a read-only world snapshot.

## Describe the roles and shared scene

- Name 1–6 roles, each with a `kind` (`ped`, `vehicle`, `object`),
  intended world pivot `near` and `radiusM` (.05–60 m). The strongest
  role-specific guards are exact catalogue model hashes (`models`, up
  to eight) and exact `ledgerId`. Hashes are the survey's uppercase
  hexadecimal form, e.g. `"0xF"`, not display labels.
- `owners` defaults to `["auteur"]`. You can explicitly explore `user`
  or `ambient` rows, but those labels carry no permission. By default a
  qualifying row needs a ledger ID (`requiresLedger:true`); peds also
  need a reported alive flag (`aliveOnly:true`). Missing readbacks
  remain unknown. The player and any additionally flagged player row
  are excluded even when their position, owner or model matches.
  Optional `heading:{deg,tolDeg}` constrains the sampled yaw, not gaze.
- Add up to ten pair constraints. `distance` tests the 3D pivot gap
  within `rangeM:[lo,hi]`. `offset` compares the second role's world
  pivot in the first role's heading frame with `offsetM:[right,forward,up]`,
  within `tolM`. `driver` requires `roles:[ped,vehicle]` and agrees
  only when **both** the ped and vehicle rows point to each other, with
  no conflicting driver report. It doesn't trust a supplied `links`
  summary. A missing driver field is not evidence that the driver's seat
  or any other seat is empty.
- Cost is the sum of mark error divided by each radius, plus one quarter
  of each optional yaw error divided by its tolerance. `tieGap` defaults
  to .1 on this normalized scale (0–2). The solver reports which roles
  vary across complete assignments near the best total, not just the
  second-nearest candidate for an isolated mark. The finite search visits
  at most `visitBudget` partial choices (90,000 default; up to 200,000).

## Interpret a proposal and recheck it independently

- **`candidate`:** unique within the tie margin over the supplied
  snapshot. Each role zone was inside the reported complete local query.
  This means unique among the reported loaded entities and requirements,
  not unique in the real world.
- **`ambiguous`:** multiple definite whole-cast assignments are within
  `tieGap`. The top alternatives for each role describe their *joint*
  assignment costs. No single cast is proposed.
- **`provisional`:** a unique checked shortlist proposal exists, but
  role coverage is incomplete or missing facts could make another cast
  competitive. Do not copy it into a live script as a binding.
- **`inconclusive` or `blocked`:** no definite complete cast. The
  former leaves open missing facts or scope; the latter means no fit
  inside the reported complete query and supplied constraints. A
  **`budget`** result has no proposed cast; narrow marks or constraints
  rather than trusting a partial search.

Keep the original candidate/provisional proposal. When the shot depends
on it, independently gather a second read-only survey covering the same
role zones, then compare:

```js
const p = castMatch.suggest(before, spec);
if (p.state !== "candidate" && p.state !== "provisional") return p;
return castMatch.review(p, after, {maxAgeMs:3000});
```

`review` requires a strictly later receipt timestamp, same reported
session/build/runtime, and unchanged handle, ledger ID, kind and exact
model. It checks the original roles and pair facts again and tests
whether the second shortlist supports the same unique complete cast.
It never silently substitutes a new higher-ranked row. An omitted or
unobserved entity is not deletion. A reported changed identity or failed
constraint is a counterexample; unknown facts and changed ranking keep the
proposal unconfirmed. Ambient handle-only rows can be previewed, never
reviewed as consistent.

A **`consistent`** result is agreement between two supplied reports,
not independently authenticated runtime identity, ownership, permission,
visibility, movement, path clearance or verification of what happened
between checks. Before authorized manipulation, use the appropriate
tools to read the current entity from the addon and independently check
permission and cleanup.

`node --test tools/tests/cast-match.test.mjs` covers ambiguous and partial
casts, driver disagreements, heading/offset, stable review and the real
MCP entry point with zero game traffic. A synthetic Engine fixture also
passes two real language `world.survey` calls through a stubbed addon
and confirms no extra request. No Windows/game validation is implied.
