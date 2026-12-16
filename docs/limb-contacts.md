# Authoring virtual foot and hand contacts

Use `limb.plan` to decide whether a **drawn** body path can keep a foot on a
step, keep a hand on a railing, or follow a movable stage mark. This is a geometric
contact design for independent two-link limbs, not an animation feature. It can say
that a pair of authored contacts needs a lower body track, or that otherwise valid
endpoints hide an elbow flip or knee overfold. It cannot say that the actor in the game
can enact it.

Use stage geometry from [setLayout](set-layout.md) and obtain explicit marks for the
contact points. Use [motion scores](motion-score.md) only to supply coordinate tracks
you understand; copying sampled poses does not establish that the real actor or prop
moved along your piecewise-linear interpolation. A measured world-space position
and its surface association are separate facts.

```js
const set = setLayout.plan({
  anchors:{floor:{pos:[0,0,0]}},
  assets:{
    step:{label:"mock step",source:"placeholder",box:{min:[-.28,-.13,0],max:[.28,.13,.38]}},
    rail:{label:"mock rail",source:"placeholder",box:{min:[-.1,-.04,0],max:[.1,.04,1.34]}},
  },
  props:{
    step:{asset:"step",anchor:"floor",offset:[-.2,.11,0]},
    rail:{asset:"rail",anchor:"floor",offset:[.44,.55,0]},
  },
});
const top = k => {
  const x = set.marks[k];                 // these two drawn boxes are upright
  return [x.pos[0],x.pos[1],x.pos[2]+x.box.max[2]];
};
const p = limb.plan({
  durationS:2,
  bodyTracks:[
    {id:"tall",keys:[[0,[-.12,0,1.45]],[2,[.23,0,1.45]]]},
    {id:"lowered",keys:[[0,[-.12,0,1.05]],[2,[.23,0,1.05]]]},
  ],
  limbs:{
    boot:{lengthsM:[.48,.45],offset:[-.14,0,-.08],pole:[0,1,0],
      holds:[{id:"step",fromS:0,toS:2,target:top("step")}]},
    reach:{lengthsM:[.36,.34],offset:[.24,0,.26],pole:[1,0,0],
      holds:[{id:"rail",fromS:0,toS:2,target:top("rail")}]},
  },
});
return p.state==="planned" ? {p,frames:limb.pose(p,[0,1,2]).frames} : p;
```

The taller candidate cannot reach the step with the authored boot segments.
The lower candidate keeps both virtual tips on their respective marks through
the body shift. The placeholder drawings do not confirm a load-bearing
step, real fixed grip, or readable posing.

## Define the design

- A shot is 0.05–120 seconds. Provide one to six named body tracks in preference
  order, each with 2–12 increasing `[time_s,[x,y,z]]` keys covering the whole shot.
  The first track that satisfies every limb is selected; compatible later
  candidates are listed but not preferred.
- Each of up to four virtual limbs has two positive lengths (0.02–5 m each),
  an explicit constant world `offset` from body mark to hip/shoulder/root, and
  an authored nonzero world `pole` direction. The pole chooses which side
  the knee or elbow bends towards. It does not rotate when the body path
  changes direction. Use a separate authored take if body orientation changes
  enough to invalidate that stable direction and root offset.
- `flexDeg:[min,max]` measures from straight (0°) toward fully folded (180°);
  defaults to [5,155] and stays inside [0.25,179.75]. These are supplied bounds,
  not character anatomy or actuator restrictions. `minPoleAngleDeg` is
  minimum acute angle from the target axis to the pole axis (parallel and
  antiparallel are both singular). Default 8°, supported range 1°–89°.
- Each limb has one to six ordered disjoint holds of at least 0.02 seconds.
  A `target:[x,y,z]` is fixed in world coordinates. A moving target is
  `target:{keys:[[time,pos],...]}` with 2–8 increasing keys covering
  that hold. Touching same-limb holds must share their exact boundary point.
  An intervening gap permits another authored motion plan; this tool does
  not create a trajectory through it.

## Interpret the result

`limb.plan` merges body and target knots and solves reach and pole-angle
extrema *inside* each linear segment, not only at selected times. Distances
map to virtual flex through the two segment lengths. A blocked candidate
reports one `counterexample` with role, hold, time, tested bound and actual
value (metres for reach, degrees for pole angle). It is not necessarily the
first instant a limit is crossed. Try changing the body path or mark,
length/angle limits if you authored them incorrectly, or the pole if the
branch can be oriented differently. Do not remove a contact just because it
blocks a preferred track.

`limb.pose` reads up to eight times on the original successful plan in the
same invocation. For each active virtual limb it reconstructs the exact
body-root, middle joint and target marker. During gaps it reports no pose for
that limb. A sampled pose is a presentation of the model, not verification
of a real take. Public numbers are rounded by MCP; maintain the authored
input and regenerate this design instead of reverse-engineering the printed
points.

Output has `runtimeContact:null` and `visualConfirmed:null`. It says
nothing about actual skeleton geometry, joint transforms, ground or grip
orientation, attachment, balance, reach in the running game, inter-limb
collisions, skin, foot sliding, animation blending or joint speeds.
Independent observations with identities and time are still needed to
check a real movement; footage may show an unconvincing pose despite exact
contact in the drawing.
