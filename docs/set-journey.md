
# Reuse an authored set at an unfamiliar supplied location

A fresh agent should not have to guess which survey rows form the
set's datum, rebuild a known motif by hand, or export scenery that
blocks its own passage. `setJourney` composes the offline steps:
locate a known motif, place a **separate authored set** in its
frame, screen scenery and passage, try only offered corrections,
then bundle exact reusable outputs. It does not open a game or
turn an authored proof into a live one.

Try offline help in ordinary language:

> I have an authored set and supplied unlabeled survey marks; I need
> to restage the motif with a clear doorway route and an offline handoff.

## Rehearse one repair, then give another agent the exact draft

This invented room uses four small reference props in a corner. Their
survey rows become retained occupancy, not targets to build or edit.
An authored plinth looks fine in the preferred placement, but a padded
carrier cannot fit through the room opening until the allowed XY
correction moves the plinth north.

```js
const modelBox={min:[-.08,-.08,0],max:[.08,.08,.28]};
const reference={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{stone:{model:"ceramic",source:"model",box:modelBox}},
  props:{
    a:{asset:"stone",anchor:"deck",offset:[-3,-2,0]},
    b:{asset:"stone",anchor:"deck",offset:[-1.6,-2,0]},
    c:{asset:"stone",anchor:"deck",offset:[-3,-1,0]},
    seal:{asset:"stone",anchor:"deck",offset:[-1.55,-.9,.2]}
  }
};
const turn=72*Math.PI/180;
const survey={sample:"invented-arrival",rows:Object.entries(reference.props)
  .map(([id,q])=>{const [x,y,z]=q.offset;return {
    id:"sample-"+id,model:"ceramic",box:modelBox,scale:1,yawDeg:72,
    pos:[20+x*Math.cos(turn)-y*Math.sin(turn),
      30+x*Math.sin(turn)+y*Math.cos(turn),3+z]
  };})};
const layout={
  anchors:{floor:{pos:[0,0,0]}},
  assets:{stand:{model:"plinth",source:"model",box:{min:[-.2,-.55,0],max:[.2,.55,.8]}}},
  props:{stand:{asset:"stand",anchor:"floor",offset:[-.52,.85,0]}},
  clearanceM:.025
};
const brief={
  location:{reference,brief:{anchor:"deck",fit:["a","b","c"],witness:["seal"]},survey},
  author:{layout,anchor:"floor",name:"Doorway-display"},
  space:{
    floor:{min:[-4,-3],max:[4,3]},
    walls:{divider:{min:[-.1,-3],max:[.1,3],along:"y"}},
    portals:{pass:{wall:"divider",span:[.4,1.3]}},
    fixedKeepOut:{}
  },
  travel:{from:[-3,0],to:[3,0],envelope:{widthM:.5,lengthM:.5,heightM:1.75},
    offer:["pass"]},
  repairs:[{id:"north",moves:{stand:[0,1.05]}}]
};
const first=setJourney.plan({...brief,repairs:[]});
const p=setJourney.plan(brief);
if(p.state!=="planned")return p;
const h=setJourney.handoff(p);
const reviewed=setJourney.check(brief,JSON.parse(JSON.stringify(h)));
return {first:first.attempts[0].reason,repair:p.repair,
  replay:reviewed.state,opened:h.route.draft.open,
  prefab:h.exports.prefab.state,worldDatum:h.frame.pos,
  authored:h.scope.authoredRoles,runtime:h.evidence.runtime};
```

The example finds the invented datum at `[20,30,3]`, rejects the
preferred room route, accepts the northward correction and rechecks
the exact path through `pass`. Runtime remains blocked.

## Supply the inputs in four separate roles

1. **Location.** Give the known motif `reference`, its
   [setLocate](set-locate.md) `brief`, and one supplied `survey`.
   Every fitting role and independent withheld role must pass a
   unique correspondence. Supply at most twelve scoped rows. The
   workflow retains **every** supplied row as an occupancy box,
   including the fitted motif and unrelated rows. It never silently
   drops rows to fit a capacity or converts a row label to a handle.
   A second accepted copy, missing witness, or unproved search
   leaves no chosen destination.
2. **Authoring.** Supply the **new** `author.layout` and its own
   `anchor`. This anchor means the same datum as the located
   reference anchor, but its source XYZ/yaw can differ. At most
   twelve authored roles are supported. Only those roles enter the
   prefab and GLB; their support definitions and scales are kept.
   Optional `name`, `allowEstimates`, and `omitPlaceholders` are
   explicit prefab choices. Estimates may still make an editable
   proxy while the prefab is explicitly `blocked`.
3. **Space and travel.** Give `space.floor,walls,portals,marks` in
   **local coordinates of the matched datum**. Walls are declared
   orthogonal [roomMap](room-map.md) solids; at most eight room walls
   are supported. Pass `space.fixedKeepOut` for current world masks
   (use `{}` explicitly if none). Relative authored reserves carry
   over; old world-only authored reserves are listed and replaced.
   Room walls are reserved for all authored placements, including
   the portal strips. `wallBandM` (default [-.1,3] relative to
   the datum) controls that wall volume for placement only.
   `travel` is the [roomMap](room-map.md) route brief, including
   the upright fixed-heading envelope and open/offered slots.
   In the route check, only scenery overlapping the envelope's
   vertical band enters as obstacles. Its oriented boxes are
   enclosed in the common stage axes, a deliberately conservative
   approximation. Omitted, unsurveyed, or out-of-model geometry is
   not cleared. A combined room with more than 18 route footprints
   cannot receive this certificate.
4. **Allowed repairs.** Optionally offer up to eight named
   `repairs:{id,moves}` entries as an array. Each maps one to four
   top-level authored roles to bounded local XY translations.
   Supported descendants translate with their root, regardless of
   their individual authored anchors. After trying the unchanged
   placement first, the planner selects the first offered choice
   that passes new placement, route replay and proxy export.
   It never changes fixed scenery, invents a larger move, or claims
   to have physically carried the stack along that displacement.

The report separates `location`, `layout`, `route`, `proxy` and
`prefab`. A certificate is about the provided boxes and authored
routes. It does not prove a continuous scenery move to the corrected
place, actual support, actual floor height, route traversal, asset
availability, visual appearance, cleanup, permission or readiness
to launch. To plan the set's appearance or a first-take review,
consume the saved layout and route as supplied virtual inputs.

## Preserve and verify the portable package

`setJourney.handoff` requires the original successful result in one
invocation. It returns an `auteur.set-placement/1` package:
`briefSha256`, `sha256`, `frame`, selected `repair`, the scoped
`layout`, `route`, separate `exports.prefab` and
`exports.proxyScene`, and `scope`, `steps`, and `evidence`.
The frame records the world datum for the otherwise editable proxy
coordinates. Hashes detect exact data changes, not authentic identity.
The review recomputes unique location, the offered correction, all
placement and route checks, and both export shapes; editing and
rehashing the payload is not a way to bypass replay.

Use the local exporter for exact bytes rather than copying rounded
chat coordinates. Save the original JSON brief independently:

```sh
node tools/export/export-set-journey.mjs plan brief.json new-placement
node tools/export/export-set-journey.mjs check brief.json new-placement/placement.json
```

The first command writes a new directory containing exact
`placement.json`, editable box/camera-free `proxy.glb`, and a
hashing `manifest.json` only after successful replay. It refuses to
overwrite an existing directory. The second command replays the
specific handoff; it does not write or execute anything.

`node --test tools/tests/set-journey.test.mjs` covers an unfamiliar
rotated datum, withheld uniqueness, a route-driven correction,
retained unrelated occupancy, replay forgery controls, an actual
GLB and checksum manifest, and fresh public discovery and MCP
execution with no addon requests.
