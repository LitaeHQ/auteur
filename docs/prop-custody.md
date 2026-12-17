# Verify custody of a moving exhibit prop across an authored cast

**Offline authored placement and choreography.** Two actors can reach the
same prop and still disagree about its rigid pose, have no genuine
co-hold before a transfer, or leave the old hand on its socket.
PropCustody audits those distinctions on already accepted
[EnsembleCue](ensemble-cue.md) joint frames. It does not choose actor
timing, solve arms, move the prop, operate a camera, or measure game
contact, fastening, actual support or between-frame motion.

~~~js
// 'scene' is the original accepted EnsembleCue plan, with each hand in
// its actor's witnessJoints. 'quaternion' values below are XYZW.
const p=propCustody.audit(scene,{
  name:"Museum plaque",
  sockets:{
    near:{position:[-.10,0,0]},
    far:{position:[.10,0,0],quatXYZW:[0,0,1,0]},
    pedestal:{position:[0,0,-.17]}
  },
  claims:{
    giving:{actor:"courier",joint:"grip",socket:"near"},
    receiving:{actor:"conservator",joint:"grip",socket:"far"},
    stand:{mount:{position:[0,.5,1.03]},socket:"pedestal"}
  },
  markers:{crown:[0,0,.17],left:[-.17,0,-.16],right:[.17,0,-.16]},
  phases:[
    {id:"approach",fromFrame:0,endFrame:4,primary:"giving",holders:["giving"]},
    {id:"cohold",fromFrame:4,endFrame:6,primary:"giving",holders:["giving","receiving"]},
    {id:"receiver",fromFrame:6,endFrame:8,primary:"receiving",holders:["receiving"]},
    {id:"dock",fromFrame:8,endFrame:10,primary:"receiving",holders:["receiving","stand"]},
    {id:"display",fromFrame:10,endFrame:12,primary:"stand",holders:["stand"]}
  ],
  withdrawals:[
    {id:"courier_clear",claim:"giving",fromFrame:9,endFrame:12,minM:.4},
    {id:"conservator_clear",claim:"receiving",fromFrame:11,endFrame:12,minM:.4}
  ],
  witnesses:[{id:"crown_path",marker:"crown",
    keys:[[0,[0,0,1.37]],[4,[0,.5,1.37]],[11,[0,.5,1.37]]],maxM:.005}]
});
const transfer=propCustody.frame(p,6);
if(p.state!=="custody-checked")return {reason:p.reason,diagnostic:transfer,p};
const track=propCustody.handoff(p,{fromFrame:6});
return {transfer,track};
~~~

## Supply provenance and geometry

- Each claimed actor frame is read from the accepted ensemble,
  including its authored clip frame and stable pose digest. A hand claim's
  optional `local:{position,quatXYZW}` calibrates the witnessed bone to
  the *hand's* socket axes (identity by default). A mount claim instead
  gives a fixed authored world position and optional orientation.
  Every prop socket is a distinct pose in *prop-local* axes, in metres
  and XYZW rotation. A simultaneous co-hold requires different physical
  socket locations; naming the same grip twice supplies no independent
  second agreement.
- A claim independently reconstructs the whole rigid prop as its
  world socket transform multiplied by the inverse of the matching local
  prop socket. At each sampled frame the primary reconstruction stands
  on its own. Every other active grip or mount must agree in translation,
  orientation and transformed marker positions. Three or more noncollinear
  prop markers guard against a visually plausible but inverted hold.
  Nothing averages disagreeing holds. Additional marker witnesses can
  supply a separately authored world path with its own acceptance
  tolerance, not a copy of the extrapolated holder output.
- Consecutive exact half-open phases must cover the entire selected
  range without gaps or overlaps. A change of primary must be preceded by
  a declared number of consecutive frames where both old and new **agree**.
  An unwitnessed switch is rejected even if the primary transforms
  happen to be continuous. The resulting track checks consecutive
  sampled translation and rotation rate; exported quaternion signs
  stay representation-continuous. None of this establishes what happens
  between samples.
- Every actor release inside the declared range needs a withdrawal
  window before its next acquisition. The exact hand point must stay
  far enough from its corresponding solved prop socket throughout that
  window. A disappearing actor gives missing evidence, not clearance.
  A mount is an authored reference pose, not verified support or an
  assertion about mass, grip strength, mechanics or structural stability.

## Inspect and deliver

Use `propCustody.frame` to inspect independent claim residuals, active
primary, source pose receipts, changed-frame motion, release distance and
separate marker comparisons. Failed results keep exact reasons, e.g.
`independent-holder-pose-disagrees` or
`authority-switch-without-shared-witness`. Use `propCustody.review` for
a fixed-view Playblast sheet with authored box roles `{offset?,min,max,colour?}`
and optional `claim` to depict an available hand anchor instead of a
prop part. Negative previews explicitly require `reviewFailed:true`.
Preview pixels are only synthetic; they do not prove a hand touched
anything, the exhibit looked good, or a shot is ready.

`propCustody.handoff` returns the exact verified modeled track with
authority, holder names and frame digests, paged `nextFrame` on longer
takes. It is unavailable after any missing or contradicted condition.

The exhibit fixture follows two independently reviewed actors: it carries
a plaque half a metre, verifies both dual holds, hands it from courier
to receiver at frame 6 and to the fixed exhibit mount at frame 10.
Both hands have verified authored withdrawal. A reversed grip fails by
180 degrees, a pose-continuous transfer without shared witness fails,
and a translated mount, missing release, near hand or independent crown
path contradiction fails for its own reason. An independent matrix
oracle also checks 101 held-out rigid poses with translated and rotated
sockets. Run `node --test tools/tests/prop-custody.test.mjs` for both real
disconnected MCP outcomes and actual scoped proxy PNG attachments.
