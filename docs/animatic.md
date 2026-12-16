# Watch a proxy edit before filming it

`animatic.render` turns an authored [edit-time map](edit-time.md) into a
short animated PNG (APNG) of [playblast](proxy-playblast.md) boxes. It is
an actual edited **proxy**, not a filmed take. Combine two camera
sources, stretch the approach, or freeze on the reveal, then inspect
the rough cut instead of reading frame coordinates alone.

```js
const edit = editTime.plan({
  fps:24,
  sources:{wide:{fps:24,frames:25}, detail:{fps:24,frames:25}},
  segments:[
    {id:"hold",source:"wide",outputFrames:13,holdFrame:6},
    {id:"detail",source:"detail",outputFrames:11,join:"cut",
     pins:[{at:0,frame:0},{at:11,frame:11}]},
  ],
});
const parcel = (colour) => ({
  pos:[0,0,1.3],min:[-.45,-.35,-.35],max:[.45,.35,.35],colour,
});
const a = animatic.render(edit,{
  wide:{boxes:{parcel:parcel("#c4874d")},
    view:{pos:[0,-8,2],target:[0,0,1.3],fov:48}},
  detail:{boxes:{parcel:parcel("#ff607d")},
    view:{pos:[1,-4,1.8],target:[0,0,1.3],fov:40}},
},{fps:8,width:160,height:90});
return {animation:a.image, strip:a.stripImage, samples:a.samples};
```

The first source stays on its frame six. The second begins on output
frame 13 at a hard cut, even though frame 13 is between the usual
8 fps preview samples. The APNG stores separate frame durations for
those partial intervals. A viewer that only supports still PNG may show
only its first frame. The default second attachment is a normal PNG
strip for that case, prioritizing cut frames and their preceding
preview frames.

## Supply offline pose sources, not media

- Keep the original successful `editTime.plan` result in the same
  script. Its private segment records supply the edit clock, source
  frame rates and original cuts. `editTime.boundaries(edit)` exposes
  those immutable-by-copy records for review, not footage timestamps.
- For each referenced source, give `boxes` in the same shape as
  `playblast.sheet`, plus either a static `view` or
  `camera:{kind:"tracking"|"rigShot"|"procession",plan:originalPlan}`.
  Those providers supply pose forecasts, not actual views or camera
  authority. Use a separate source if the framing belongs to a different
  original take.
- Optionally animate the supplied boxes with
  `motion:originalMotionScorePlacement`. Every role in the score needs a
  supplied box. `motionOffsetS` offsets source time on that score only.
  Alternatively pass a `rig` spec and optional `rigColours`; its joint
  geometry is evaluated at the mapped source second. Do not mix `motion`
  and `rig` on one source. A source may have up to 12 box proxies total.
- The edit can use fractional source time where the original mapper has
  a valid bracket. If it returns `prior-only` at a trim/source cut edge,
  the animatic uses its earlier legal whole frame instead of borrowing
  the first position of a different shot. `samples` exposes
  `sourceFrame` and the separate `renderedFrame`. The latter determines
  the source-time caption, so a held viewport and caption really repeat.

## Choose a small excerpt

`fromFrame/toFrame` select a half-open range on the **edit** frame
grid. Limit each render to six seconds and 60 encoded samples, including
the extra segment boundaries. Set preview `fps` between 4–16 and
viewport dimensions from 96×64 to 240×135. Source moments must be inside
the first 600 seconds of the supplied proxy timeline and within any
shorter source model bounds. `strip:false` omits the fallback picture.

The encoded clock uses 50,000 ticks per second. It samples hard cuts
and hold boundaries exactly in the authored edit, with each transmitted
delay rounded to that grid (at most ten microseconds of boundary
rounding). It does not smooth motion between the preview frames or
stretch audio. The animated canvas includes a permanent **PROXY** banner
on every picture. It contains no meshes, textures, animation of actual
actors, sound or captured imagery. An attachment failure is reported
as `proxy_partial`; no clip is ever registered as live evidence.

`node --test tools/tests/animatic.test.mjs` independently decodes frame
payloads and timing, checks exact off-grid cuts, freeze repetition, trim
behavior and the real disconnected MCP image attachments.
