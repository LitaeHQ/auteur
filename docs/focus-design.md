# Planning an authored rack focus

Use `focus.plan` when the framing is set but you want to reveal information by
shifting attention between depth layers. For example, start with the engraved plaque
sharp and the exhibit soft, then reverse them without changing the camera.
[Static set marks](set-layout.md) and [reverse screen staging](screen-stage.md)
can supply the geometry. [Coverage](coverage.md) still checks composition separately.
A well-focused role in this model may be out of frame, blocked, or illegible.

```js
const layout = setLayout.plan({
  anchors: {stage:{pos:[0,0,0]}},
  assets: {
    plaque:{label:"mock exhibition plaque",source:"placeholder",
      box:{min:[-.35,-.02,0],max:[.35,.02,.4]}},
    bird:{label:"mock glass bird",source:"placeholder",
      box:{min:[-.45,-.2,0],max:[.45,.2,.9]}},
  },
  props: {
    plate:{asset:"plaque",anchor:"stage",offset:[-.5,2,0],yawDeg:10},
    exhibit:{asset:"bird",anchor:"stage",offset:[.7,7,0],yawDeg:24},
  }
});
const p = focus.plan({
  durationS: 5,
  camera: {pos:[0,0,1.6],target:[0,1,1.6]},
  lens: {focalMm:55,fNumbers:[8,2.8],minM:1,maxM:15,maxPullPerS:.22,startM:2},
  subjects: {plate:layout.marks.plate.box,exhibit:layout.marks.exhibit.box},
  beats: [
    {id:"read",fromS:0,toS:1,goals:{plate:{maxBlurUm:24},exhibit:{minBlurUm:150}}},
    {id:"reveal",fromS:3,toS:5,goals:{plate:{minBlurUm:150},exhibit:{maxBlurUm:24}}},
  ],
});
return p.state==="planned" ? {p,samples:focus.sample(p,[0,2,5])} : p;
```

This authored case picks f/2.8. The f/8 candidate cannot start on the pinned setting
and meet the first beat's soft/sharp contract. The two seconds between holds allow
the pull but impose no sharpness or softness by default. To protect a role during an
otherwise free gap, add a beat covering that interval with its own limit. Beats can
touch; both constraints then apply at the shared boundary.

## Inputs and result

- A shot lasts 0.05–120 seconds. Up to eight named beats are ordered and disjoint
  (minimum 0.02 seconds), with up to eight named subjects. One fixed camera axis is
  defined by `pos` and `target`; no FOV or sensor size is inferred.
- Put a posed box `{min,max,frame:{pos,rot}}` straight into `subjects`.
  Its extents are already scaled and its rotation uses Auteur's X/Y/Z degree
  convention. The tool finds its near and far support along the optical axis. To
  use measured or authored depth directly, pass `{depthM:[near,far]}`. For a
  moving subject, use `{beatDepths:{beatID:[near,far]}}` with a conservative
  envelope over the **entire** beat, not two samples presented as a swept bound.
  The tool cannot establish that the real subject remained inside it. A missing
  active envelope or a depth outside the model's forward domain is unresolved.
- Each goal imposes `maxBlurUm`, `minBlurUm`, or both, over the complete
  declared depth range. Units are modeled sensor-plane micrometres, not display
  pixels. The values in the example are creative choices, not a game's presets.
- There is one focal length and one constant f-number for the shot. Supply one to
  eight distinct f-number alternatives in preferred order; the first fully feasible
  one wins. `minM` and `maxM` bound focus distance. `startM` and
  `endM` pin specific settings only if supplied. `maxPullPerS` limits
  the change in `1/(focus_distance_m - focal_length_m)` per second. Zero locks
  focus even during gaps. The generated distance in metres is **not** linearly
  interpolated. No lens preference, acceleration, or optimum exposure is inferred.

A `planned` result gives a compact reciprocal-focus key curve, not executable
camera commands. `blocked` returns no keys; each aperture identifies the first
optical conflict or unreachable beat. `impossibleAlone` lists isolated role
conflicts; an empty list points to incompatible roles. For an unreachable setting,
`requiredS` is the shortest modeled transfer from the reachable ranges after
everything before it; compare to `availableS`. With a zero rate that time is
undefined. Try more transition room, a different modeled aperture, or an explicitly
relaxed obligation rather than dropping a failed phase. `unresolved` means the
authored optics cannot be evaluated.

`focus.sample(p,[...times])` consumes the original result within the same
invocation; serialized/edited keys are not solver inputs. It returns up to eight
frames and 32 combined role rows. Each row says which beat it belongs to,
its depth source, the near/far depth, and the modeled min/max circle. A gap
returns focus but no arbitrary role blur. Keep more detailed samples in smaller
calls. MCP display numbers are rounded; don't reconstruct the exact solver
from printed key values.

## Why this differs from endpoint sampling

In the ideal model, signed defocus is increasing in depth and linear in the
reciprocal setting. A sharpness limit is an allowed interval; a whole-role
softness floor can leave **two disconnected** intervals. The solver propagates
reachable intervals through all beats and constructs one continuous, piecewise
linear witness. While softness is required, the witness must stay on the same
side of the forbidden band. Both endpoints appearing soft is not enough: a pull
from near to far can go through a visibly sharp middle plane in the model.

No renderer was contacted, no set was built, and `runtimeFocus` and
`visualConfirmed` are always null. This does not establish a game control,
game lens behavior, focus breathing, obstruction, bokeh, legibility, exposure,
or the actual look. If a separate runtime path becomes available, establish lens
support first and use fresh, independently checked frames with named regions
over both holds and the transition. A measured change at one endpoint or a
successful command is not proof of the selective-focus result.
