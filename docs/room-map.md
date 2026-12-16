
# Find the rooms and usable openings in a fictional set

When a virtual stage arrives as a collection of wall boxes, a named
mark is not enough to tell whether it lies in the same compartment,
or which opening a moving proxy can fit through. `roomMap` builds
the closed scenic topology from supplied orthogonal footprints, then
rehearses a route with selected fictional openings available. It
does not scan a game, open anything, or infer real-world access.

In this example the shorter opening is too low for the taller
scenery proxy. The plan opens only the taller slot and takes the
proxy around the wall between the two marks.

```js
const s={
  floor:{min:[-4,-3],max:[4,3]},
  walls:{divider:{min:[-.1,-3],max:[.1,3],along:"y"}},
  portals:{
    short:{wall:"divider",span:[-1.6,-.6],heightM:1.6},
    tall:{wall:"divider",span:[.6,1.8],heightM:2.4}
  },
  marks:{apron:[-3,0],backstage:[3,0]}
};
const q={
  from:"apron",to:"backstage",
  envelope:{widthM:.6,lengthM:.45,heightM:1.9},
  offer:["short","tall"]
};
const m=roomMap.plan(s);
const p=roomMap.route(s,q);
if(p.state!=="planned")return p;
const a=roomMap.check(s,q,JSON.parse(JSON.stringify(p.draft)));
return {roomCount:m.rooms.length,doors:p.additional,
  traversed:a.portals.map(x=>x.door),check:a.state,path:p.path};
```

All marks, sizes and walls in the example are invented. The route
says nothing about available rooms or routes in a running world.

## Describe the set at one level

- Provide a rectangular `floor:{min:[x,y],max:[x,y]}` and up to
  18 named `walls:{id:{min,max,along?}}` in local stage-right
  and stage-forward metres. A solid scenic piece can simply be a
  rectangular footprint with no opening axis. Walls may meet or
  overlap. All walls block the modeled floor envelope unless its
  complete path fits through an opened slot.
- Up to twelve named `portals` declare `{wall,span:[lo,hi],heightM}`.
  The parent wall needs `along:"x"` or `"y"`, and the span is
  along that coordinate. The opening cuts right across its thickness.
  Height defaults to 2.2 m. Distinct slots in the same wall cannot
  overlap or touch. A slot never cuts a second overlapping wall or
  an undeclared section elsewhere.
- Optional `marks` are named XY points. A mark may be mapped to a
  connected room, solid footprint or outside. Optional
  `anchor:{pos:[x,y,z],yawDeg}` maps the stage into world space
  for returned world path points. Rotation is global for the
  whole drawing, not different wall orientations. No uneven floor,
  stairs, arbitrary yawed partitions or dynamic actors are inferred.
- `roomMap.plan` treats all portals as closed for the compartment
  map. It partitions the floor at each wall edge and joins free
  cells only across positive-length shared edges. A corner touch
  does not connect two rooms. For each declared portal it maps
  the longitudinal spans that connect two rooms, return to the
  same room, approach the modeled boundary, or are masked by
  another box. A valid-looking nominal width can be partly blocked.
  Reported rooms and areas describe this supplied drawing only.

## Check the entire moving envelope

`roomMap.route` accepts named or explicit XY endpoints and a supplied
`envelope:{widthM,lengthM,heightM,padM?}`. Width is along stage X,
length along Y, and heading stays fixed. Padding (default .05 m)
goes on both horizontal sides and above. Doors must fit the padded
height; width is enforced by expanding the occupied wall pieces
around the moving footprint and insetting the floor boundary.
An additional 10⁻⁵ m geometric guard keeps an exact tangent from
being treated as open. Unlisted obstacles and physical body shape
are not inferred. No turning strategy is modeled.

Use `open` for the always-open fictitious slots, and `offer` for
a disjoint set of at most eight candidate openings in preference order.
The planner tries the fewest additional openings first. It uses
a positive-area free-cell graph and shortens the returned path
with direct segments whenever those remain clear. That is not
a globally shortest travel path. `portals` lists where the route
goes through a supplied open slot, not what a live prop actually did.

- **`planned`** means strengthened geometry checks validated the
  whole path. `minimalCertified:false` means an earlier scenario
  was unresolved, not that the chosen path is unresolved.
- **`blocked`** means no route under the offered model.
  **`inconclusive`** means a bound such as `maxScenarios` (default
  64, range 1–128) prevented a conclusion.
- **`roomMap.check`** replays `{open,path}` independently. It
  accepts only offered or always-open slots, keeps the required
  always-open set and checks the exact endpoints and every continuous
  leg. A moved piece can invalidate a previously certified detour.
  It does not claim that a manually edited route opens the fewest
  slots or supplies camera, movement or hardware commands.

There is no physical access, building-compliance, actual headroom,
mesh collision, navmesh, runtime identity, movement, or rendered
evidence. Run `node --test tools/tests/room-map.test.mjs` for
partly masked doors, edge-only connectivity, headroom, exact route
replay, and public disconnected MCP.
