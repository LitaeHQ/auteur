// Some authored production briefs name a different evidence source than live
// scene direction. Match those concepts before generic words such as "image",
// "frames", "move" or "tracks" turn supplied material into a game operation.
// The rules are high precision, and do not infer inputs or run the commands.
const specs = [
  {
    topic: 'Select coverage from actual aligned native source angles', use: 'coverageDesk.plan',
    verify: ['coverageDesk.frame','coverageDesk.handoff'],
    all: [/\b(?:multi camera coverage|multicam coverage|native angle coverage|actual angle coverage|coverage desk)\b/,
      /\b(?:supplied|offline|original|native)\b/, /\b(?:cut\w*|witness\w*|picture cues?|angles?)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original consecutive pictures from named source angles, exact common output alignment/rate, per-picture authored role colors, allowed and held cut intervals, and separate actual cue witness photos.',
    proof: 'Search native edit options from fitting observations only. Check direction on actual pre/post samples and independently re-observe each frozen shot before issuing a fully linked original-frame edit.',
  },

  {
    topic:'Check that a retake stayed inside recipient-approved changes',use:'editionGuard.plan',verify:[],
    all:[/\b(?:retake|candidate|replacement|new edition|revised cut)\b/, /\b(?:baseline|previous|earlier|original edition|old cut|original cut)\b/,
      /\b(?:review (?:archives?|bags?|packages?)|review press|recipient)\b/,
      /\b(?:unchanged|untouched|outside|approved (?:ranges?|patches?|regions?)|neighbor\w*|neighbour\w*)\b/],
    need:'Two separately pinned accepted review archive SHA-256s and package keys, exact output clock/raster, permitted frame-pixel rectangles and per-channel PCM sample ranges.',
    proof:'Reopen both sources, compare unchanged decoded pixels/PCM and caption bytes, and reject dropped requested changes or unauthorized original frame ownership. No recut, optical/game claims or publishing.',
  },

  {
    topic:'Review the recovered cut at original delivery addresses',use:'cadenceReview.plan',verify:[],
    all:[/\b(?:pulldown|3[: ]2|recovered cadence|restored cadence)\b/, /\b(?:original (?:delivery )?(?:sample|frame) (?:addresses|clock|ranges?)|delivery sample (?:addresses|clock|ranges?)|before cadence recovery)\b/,
      /\b(?:review|witness|native cut|editable cut|native trim)\w*\b/],
    need:'Original Pulldown Desk recipe and independently expected proof file digest, explicit old delivery sample ranges, fixed-reference motion brief, and trusted exact PCM with sample origin.',
    proof:'Re-run original recovery and exact per-row ownership, preserve all original ranges without rounding, then verify actual native RGB, cut links and PCM independently. No game, optical, capture-sync or release claim.',
  },
  {
    topic: 'Checked native motion fill from a fixed-camera layer brief', use: 'motionFill.plan',
    verify: ['motionFill.frame','motionFill.handoff'],
    all: [/\b(?:motion fill|fill native gaps?|fixed camera interpolation)\b/, /\b(?:supplied|offline|original|withheld)\b/,
      /\b(?:opaque layers?|opaque masks?|fiducials?|independent(?: intermediate)? (?:pictures?|frames?))\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original fixed-camera stage/endpoint/witness images, named binary layer silhouettes/visible masks, actual separated fiducial marks and exact dense native clock.',
    proof: 'Raster each physically visible same-local-pixel observation and check independent withheld images; refuse visible double-hidden regions instead of recovering or inpainting them. Separate generated-unobserved frames from preserved originals.',
  },

  {
    topic: 'Guarded J or L native edit from supplied picture and PCM', use: 'splitEdit.plan',
    verify: ['splitEdit.inspect','splitEdit.handoff'],
    all: [/\b(?:j cut|l cut|j\/l edit|split edit)\b/, /\b(?:supplied|native|offline|original)\b/,
      /\b(?:pcm|stereo|room tone|sound seam|audio cue)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original consecutive fixed-rate picture and native 48 kHz stereo samples with explicit source origins, a fixed picture cut, authorized signed audio offsets and disjoint independent witnesses.',
    proof: 'Keep exact picture and 48 kHz source phase, select only on close-seam and fit-cue constraints, then verify the frozen independent room, protected PCM and picture signals before any editable native J/L handoff.',
  },

  {
    topic: 'Guarded native picture dissolve on independent supplied clips', use: 'dissolveDesk.plan',
    verify: ['dissolveDesk.frame','dissolveDesk.handoff'],
    all: [/\b(?:dissolve|picture crossfade)\b/, /\b(?:supplied|native|offline|original)\b/,
      /\b(?:overlap|ghost\w*|withheld|picture cues?|protected cue)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original consecutive same-rate native pictures, bounded authorized overlap choices, distinct fit and held-out strips, and kept picture cue intervals.',
    proof: 'Reject actual double-image contrast on fitting windows; fix the fit winner before independent cue checks. Deliver exact source/mix/source edit only for the checked selected overlap, with no audio, retime or game claim.',
  },

  {
    topic: 'Use native artwork on a moving supplied practical screen', use: 'screenPlayback.plan',
    verify: ['screenPlayback.frame','screenPlayback.handoff'],
    all: [/\b(?:moving practical screen|screen playback|moving display insert|timed screen insert)\b/,
      /\b(?:supplied|offline|original|native)\b/, /\b(?:bezel|foreground mask|artwork)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original consecutive native stills, independent physical corners and bezel marks, binary foreground masks, recognizable original screen/foreground labels and explicit art playback cues.',
    proof: 'Reobserve every screen, protect supplied foreground, prove exact cue-to-art bindings and actual decoded insert pixels before delivering any lossless native frames.',
  },

  {
    topic: 'Editable stage matchmove from supplied native marker stills', use: 'stageMatchmove.plan',
    verify: ['stageMatchmove.frame','stageMatchmove.handoff'],
    all: [/\b(?:matchmove|camera solve|fixed lens camera track|editable camera track)\b/,
      /\b(?:stage marks?|stage markers?|fiducials?|surveyed xyz|3d markers?)\b/, /\b(?:supplied|offline|provided|withheld|held out)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original contiguous native marker stills and exact rational clock, fixed ideal pinhole lens, distinct measured XYZ fit, ambiguity guard and independently withheld colors.',
    proof: 'Fit and freeze every native camera without held-out blobs. Verify actual independently observed pixel residuals and Float32 glTF track continuity before exporting camera animation and authored pins.',
  },

  {
    topic: 'Moving camera clean stage from supplied RGB-D', use: 'movingClean.build',
    verify: ['movingClean.trace', 'movingClean.deliver'],
    all: [/\b(?:moving clean (?:plate|stage)|clean (?:plate|background)|background restoration)\b/,
      /\b(?:rgb d|rgb depth|axial depth|depth plates?)\b/, /\b(?:supplied|offline|provided|withheld|held out)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Actual opaque source rasters, calibrated camera views, optical-axis depth, shared surface IDs, masks, separate baselines and textured unchanged controls.',
    proof: 'Independently reproject each view; withhold nearer or conflicting candidates. Trace a needed pixel and require the exact destination guard and full untouched seam before replacing any authorized pixels.',
  },

  {
    topic: 'Native cut from witnessed supplied footage', use: 'witnessedCut.plan', before: ['takeWitness.plan'], verify: [],
    all: [/\b(?:take witness|witnessed (?:motion|source|cut)|decoded witness)\b/, /\b(?:native|unresampled|exact frame)\b/,
      /\b(?:cut|trim|edit)\b/, /\b(?:pcm|wav|supplied audio|original movie|trusted audio)\b/],
    need: 'Original Take Witness input and expected receipt SHA, supplied PCM WAV hash and native movie trim. Keep every witnessed frame.',
    proof: 'Re-decode the source and verify the same frame owners and exact source PCM in a new editable review; reject retiming, physical cleanup claims or publishing authority.',
  },
  {
    topic: 'Supplied movie target and recovery witnesses', use: 'takeWitness.plan', verify: [],
    // These are all simultaneous constraints: provenance of existing bytes,
    // a stationary comparator, a target movement, and an intended clear/return
    // state. Merely mentioning a movie or an action does not qualify.
    all: [/\b(?:supplied|provided|saved|recorded|existing|original|offline|delivered|attached)\b/, /\b(?:clip|movie|footage|video|recording)\b/,
      /\b(?:fixed (?:references?|cards?|markers?|patch(?:es)?)|protected (?:controls?|references?)|control regions?|stationary (?:references?|markers?|background)|unchanged (?:background|reference|marker)|background (?:stay|remain)\w* (?:fixed|still|unchanged))\b/,
      /\b(?:mov\w*|motion|slide\w*|ris(?:e|es|ing)|shift\w*|lift\w*|translat\w*|travel\w*)\b/,
      /\b(?:recovery|restor\w*|empty bookends?|before and after|disappear\w*|vanish\w*|leav\w* (?:the )?(?:frame|view)|clear(?:s|ed|ing)? (?:the )?(?:frame|view|region)|(?:return|go|come)\w* (?:back|clear|to (?:the |its )?(?:start|first mark|empty (?:frame|view)))|(?:frame|view|region) (?:is|goes|becomes|ends up) (?:clear|empty))\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay|go (?:back )?into (?:the game|story mode)|load (?:the |my )?(?:game|save|story mode))\b/,
    need: 'Original local movie SHA and raster, visible target colour signature, protected fixed reference boxes and exact presentation-frame windows.',
    proof: 'Decode actual native-stamped samples independently; check target position, signed change, and absence before/after, with no identity, world cleanup, release or gameplay claim.',
  },
  {
    topic:'Identify viewing windows affected by an accepted retake',use:'editionImpact.plan',verify:[],
    all:[/\b(?:retake|candidate edition|revised cut|new edition)\b/, /\b(?:screening (?:windows?|copies|folders?|outputs?)|view only (?:windows?|copies|folders?))\b/,
      /\b(?:affected|impact|reuse|reusable|replacement|replace|unchanged|refresh)\w*\b/],
    need:'Pinned accepted Edition Guard retake receipt and exact original viewing windows, prior local screening folders and their separately expected receipts.',
    proof:'Replay the retake and each prior share, keep the same prior audio/caption permissions, and compare actual candidate decoded picture and exposed signed PCM. Mark only exact reusable bytes or replacement work. Do not copy, send or inherit approval.',
  },
  {
    topic:'Extract an output-only viewing window from a verified review',use:'screeningWindow.plan',verify:[],
    all:[/\b(?:review (?:archive|package|bag)|review press|recipient review|editorial review)\b/, /\b(?:view only|screening|output only|no source (?:takes|media|files)|without source (?:takes|media|files))\b/,
      /\b(?:excerpt|window|copy|extract|hand ?off|subset|clip|share)\w*\b/],
    need:'Independently pinned original archive SHA and package key, exact original global review clock and half-open selection; audio and captions opt in separately.',
    proof:'Reopen the original review and independently decode selected RGB. Keep editable assets/metadata out of the share folder; never leak cropped caption cues or off-grid sound. No external send, anonymization or approval.',
  },
  {
    topic:'Verify signed review attestations against the pinned recipient policy',use:'reviewSeal.plan',verify:[],
    all:[/\b(?:review (?:archive|package|bag)|review press|recipient review|editorial review)\b/, /\b(?:attest\w*|detached signatures?|ed25519)\b/,
      /\b(?:role\w*|quorum|pinned policy|recipient policy|veto)\b/],
    need:'Independently pinned archive SHA-256, native package key and policy digest, exact edition/case, one declared UTC evaluation instant and detached signed envelopes.',
    proof:'Reopen the actual review archive, validate detached signatures and current-as-declared role thresholds without hiding holds or replayed signatures. This does not sign, publish, or verify human identity.',
  },
  {
    topic:'Turn measured marker batches into editable rigid proxy poses',use:'bodySolve.plan',before:['bodySolve.schema'],verify:[],
    all:[/\b(?:supplied|provided|offline|local|existing|replay)\b/, /\b(?:rigid bod(?:y|ies)|rigid (?:rigs?|poses?|props?|constellation)|6 ?(?:dof|deg(?:ree)?s))\b/,
      /\b(?:markers?|constellations?|tracks?|translation|rotation|pose)\b/, /\b(?:export|editable|blender|turnover|handoff|recover|solve)\w*\b/],
    need:'Read bodySolve.schema(). Pin each exact Motion Witness input/receipt pair, the shared source clock and body-local marker coordinates with a disjoint out-of-plane witness.',
    proof:'Replay the original images before fitting rigid translation and proper rotation, test withheld marks after Float32 and refuse contradictory bodies. The Blender-ready parent and child anchors are sampled proxy geometry, not game or physics evidence.',
  },
  {
    topic:'Recover witnessed sampled marker motion from fixed supplied views',use:'motionWitness.plan',verify:[],
    all:[/\b(?:supplied|provided|offline|local|existing|native png)\b/, /\b(?:multiview|multi view|fixed (?:calibrated )?(?:cameras?|views?)|several (?:cameras?|views?)|two fit views)\b/,
      /\b(?:markers?|color signatures?|colour signatures?)\b/, /\b(?:3d|world track|world coordinates?|triangulat\w*|motion track)\b/,
      /\b(?:withheld|held out|independent (?:third )?(?:view|camera)|third (?:view|camera))\b/],
    need:'Pinned actual opaque native PNGs for preserved frame labels, fixed calibrated camera poses and FOV, distinct named color signatures and shared surveyed static controls.',
    proof:'Fit only the declared fit rays, validate exact Float32 output with independent held-out views, refuse incomplete or contradictory samples, and export STEP world marker channels without promoting synchrony, clearance or gameplay.',
  },
  {
    topic: 'Offline first take and review archive', use: 'firstTake.rehearse', before: ['firstTake.schema'],
    verify: ['firstTake.inspect', 'firstTake.options', 'firstTake.repair', 'firstTake.archivePlan'],
    all: [/\b(?:first take|offline (?:proxy |camera )?review|proxy (?:rehearsal|review|first take)|authored (?:scene|take)|supplied (?:scene|camera views?)|given candidate camera views?)\b/,
      /\b(?:occlu\w*|visible|visibility|hidden|framing|unobstructed|camera views?|offered views?|protected (?:control|reference|witness))\b/,
      /\b(?:review\w*|rehears\w*|repair\w*|correc\w*|diagnos\w*|archiv\w*|packag\w*|handoff|preserv\w*|before and after|keep|prove|verify|check\w*|reject\w*)\b/],
    need: 'Read firstTake.schema() for authored boxes, exact source/edit frames, target and separate control gates, and explicit permitted camera replacements.',
    proof: 'Diagnose the first failed proxy witness, compare allowed options, and ask firstTake.archivePlan for the sealed local draft command only after a sampled candidate passes. No game query, live approval or generic capture fallback.',
  },
  {
    topic:'Rectify real surveyed lens plates with an independently witnessed optical map',use:'lensTurnover.plan',before:['lensTurnover.schema'],verify:[],
    all:[/\b(?:supplied|provided|offline|local|existing|actual)\b/, /\b(?:lens|optical|radial)\b/,
      /\b(?:plates?|charts?|pngs?|photographs?)\b/, /\b(?:rectify|rectified|rectification|undistort|distortion|stmap|exr)\w*\b/],
    exclude: /\b(?:fish ?eye|anamorph\w*)\b/,
    need:'Read lensTurnover.schema() for exact actual PNG byte digests, known surveying/FOV/center, independent camera positions and held-back marks that cover all four image quadrants.',
    proof:'Fit only surveyed calibration plate mark centers, test an entirely withheld photo, then decode the rectified pixels and verify the corresponding physical marks. Deliver reciprocal float EXR with measured versus modeled radius, not camera capture or game proof.',
  },
  {
    topic: 'Fisheye extraction', use: 'fishLens.extract', before: ['fishLens.model'], verify: ['fishLens.preview'],
    all: [/\bfish\s*eye\b/, /\b(?:rectilinear|perspective crop|rectif\w*|dewarp\w*|unwrap\w*|extract\w*|flatten\w*)\b/],
    exclude: /\b(?:no |not an? |without (?:using )?(?:an? )?)fish\s*eye\b/,
    need: 'Original authored or calibrated fisheye, virtual rotation, output field of view and normalized output samples.',
    proof: 'Read supported sensor coordinates and explicit holes. This maps rays and can preview authored boxes; it does not dewarp real footage or move the game camera.',
  },
  {
    topic: 'Reusable set handoff from a supplied survey', use: 'setJourney.plan', before: ['setLocate.plan'], verify: ['setJourney.handoff', 'setJourney.check'],
    all: [/\b(?:authored|reusable|scenic|set motif|stage motif|scenery motif)\b/,
      /\b(?:set|scenery|stage|motif|layout)\b/, /\b(?:survey\w*|supplied scene rows|provided marks)\b/,
      /\b(?:handoff|hand off|restage|rebase|transfer\w*|mount\w*)\b/, /\b(?:aisle|portal\w*|door\w*|route\w*|passage|clearance)\b/],
    need: 'Original motif, unlabeled supplied survey rows with withheld roles, separate authored set, scene floor and openings, route envelope and explicit correction choices.',
    proof: 'Recompute unique registration, authored layout and full route, then replay the exact portable handoff. Runtime remains blocked; no surveyed object is a build target.',
  },
  {
    topic: 'Scenic cue scheduling', use: 'cueWeave.plan', before: ['setLayout.plan'], verify: ['cueWeave.check', 'cueWeave.at'],
    all: [/\b(?:scenic|scenery|stage flats?|set walls?|moving flats?|moving (?:set )?pieces?)\b/,
      /\b(?:stagger\w*|delays?|overlap\w*|collid\w*|collisions?|conflict\w*|interfer\w*|past (?:one another|each other))\b/,
      /\b(?:schedul\w*|tim\w*|cues?|starts?|slide\w*|stagger\w*|mov\w*)\b/],
    need: 'Authored set, supplied swept box envelopes, cue keys and candidate start times.',
    proof: 'Recheck the chosen draft including waits and final holds. This does not move scenery or verify actual collision, motors or interlocks.',
  },
  {
    topic: 'Controlled reflectance plates', use: 'photometricPlate.solve', verify: ['photometricPlate.probe'],
    all: [/\b(?:normals?|albedo|reflectance)\b/, /\b(?:photometric(?: stereo)?|directional|calibrated (?:lights?|lamps?)|known (?:lights?|lamps?))\b/,
      /\b(?:plates?|exposures?|images?|pictures?|renders?|lamps?|lights?|luminance|light powers?)\b/],
    need: 'Registered linear ambient, independent directional build and withheld plates, powers, and a known-normal control.',
    proof: 'Require valid controls and distinguish supported pixels from holes. No arbitrary screenshot geometry or live evidence is inferred.',
  },
  {
    topic: 'Timed camera chase through a moving authored set', use: 'chaseRoute.plan',
    verify: ['chaseRoute.edge', 'chaseRoute.check', 'chaseRoute.preview', 'chaseRoute.handoff'],
    all: [/\b(?:authored|supplied|proxy|offline|previs)\b/, /\b(?:camera chase|chase route|moving camera route|timed dolly|traveling camera|travelling camera)\b/,
      /\b(?:moving (?:set|screen|proxy|blocker|scenery|obstacle)|moving set pieces|translating (?:box|blocker)|motion gates)\b/,
      /\b(?:sight\w*|clearance|view\w*|framing|occlu\w*|block\w*)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Exact native gate frames and explicit allowed camera marks, authored moving bounds, named watched roles and sight points, lens and relative speed constraints.',
    proof: 'Continuous moving-box eye/ray and per-aspect framing checks; rerender every native frame. Use checked portable route and proxy preview, not world clearance or a real camera command.',
  },
  {
    topic: 'Virtual finger clearance', use: 'fingerWrap.plan', verify: ['fingerWrap.inspect'],
    all: [/\b(?:thumbs?|fingers?|digits?|fingertips?)\b/, /\b(?:cylind\w*|round handles?|round grips?|tube|round bars?)\b/,
      /\b(?:fit\w*|wrap\w*|clasp\w*|clearance|oppos\w*|grip\w*|touch\w*|joint\w*)\b/],
    need: 'Declared cylinder frame, planar digit segments, offered contact sectors and optional thumb opposition.',
    proof: 'Check the combined modeled capsule clearances and finite handle ends. Not game animation, wrist binding or physical grip.',
  },
  {
    topic: 'Crop-only eyeline finish at a fixed authored cut', use: 'cutAudition.finish', before: ['cutAudition.plan'],
    verify: ['cutAudition.compareFinish', 'cutAudition.handoff', 'cutAudition.preview'],
    all: [/\b(?:authored|supplied|offline|proxy|previs)\b/,
      /\b(?:look room|headroom|eye height|eyeline)\b/, /\b(?:cut|cut side|native cut|edit)\b/,
      /\b(?:local crop|crop shift|off.axis crop|crop.only|delivery crop|refram\w*)\b/,
      /\b(?:recover\w*|correct\w*|finish\w*|restor\w*|preserv\w*)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original Cut Audition with a camera-qualified option, exact cut side and format, and allowed native fade/hold and source crop displacement. Masters, casts and cue/cut clocks are frozen.',
    proof: 'Reaudit every affected integer proxy frame and continuous protected corner, and recheck all cut gates before handoff. Compare the same native event before/after, not unrelated shots or captured eyes.',
  },
  {
    topic: 'Editorial timecode alignment', use: 'timecodeIngest.plan', verify: ['timecodeIngest.framesAt', 'timecodeIngest.label'],
    all: [/\b(?:time\s*code|tmcd|smpte)\b/, /\b(?:movs?|quicktime|camera angles?|multicam\w*|angle tracks?|edit tracks?|editorial)\b/,
      /\b(?:align\w*|line up|lining up|stack\w*|ingest\w*|map\w*|sync\w*|intersect\w*|overlap\w*|gap\w*)\b/],
    exclude: /\b(?:ignore|without(?: using)?|do not use|never use) (?:the |embedded |any ){0,2}(?:time\s*code|tmcd|smpte)\b/,
    need: 'Exact rate, explicit day/address for each angle, source frame spans and desired timeline range.',
    proof: 'Check shared address span and real gaps. MCP plans supplied metadata only; the local ingest CLI checks MOV packets. Neither proves synchronized acquisition.',
  },
  {
    topic: 'Audition supplied camera edit alternatives', use: 'cutAudition.plan',
    verify: ['cutAudition.cut', 'cutAudition.preview', 'cutAudition.handoff'],
    all: [/\b(?:authored|supplied|offline|proxy|previs)\b/,
      /\b(?:camera schedules?|camera alternatives?|shot schedules?|alternate edits?|cut schedules?|editorial alternatives?)\b/,
      /\b(?:compar\w*|audition\w*|evaluat\w*|choose|contrast\w*)\b/,
      /\b(?:eyelines?|match on action|look room|cut continuity|screen direction)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Exact same authored Camera Editorial brief, allowed action side and native cut windows, local action/eye marks and alternate pinned camera schedules.',
    proof: 'Keep both modeled cut sides and adjacent native pair frames distinct. Require every delivery format and cut mark before emitting the existing draft handoff. No runtime or performance verdict.',
  },
  {
    topic: 'Camera editorial repair from an authored brief', use: 'cameraEditorial.repair',
    verify: ['cameraEditorial.compareRepair', 'cameraEditorial.preview', 'cameraEditorial.handoff'],
    all: [/\b(?:authored|supplied|offline|proxy|previs)\b/,
      /\b(?:camera edit|camera editorial|camera coverage|camera plan|shot list|camera slate)\b/,
      /\b(?:repair\w*|reshoot\w*|recut\w*|fix\w*|occlu\w*|blocked)\b/,
      /\b(?:allowed|approved|authori[sz]ed|permitted|candidate|alternat(?:e|ive))\b/,
      /\b(?:cut frames?|cut windows?|camera offsets?|lens changes?|camera variants?|alternate angles?)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Original Camera Editorial brief and explicit camera variants and/or alternate native cut frames. Keep the existing protected roles, marks, aspect checks and cue clock.',
    proof: 'Render same-frame original hypothesis versus corrected proxy and audit the new full edit; pass only the new verified model handoff downstream. No runtime or approval claim.',
  },
  {
    topic: 'Authored framing along a rail', use: 'framingFollow.plan', verify: ['framingFollow.audit', 'framingFollow.at'],
    all: [/\b(?:camera rail|camera track|authored rail|camera path)\b/, /\b(?:aim\w*|pan\w*|fram\w*|keep .{1,62} (?:inside|within))\b/,
      /\b(?:proxy boxes?|safe (?:frame|region|area|box)|aim presets?|pan speed|beat windows?)\b/],
    need: 'An authored eye rail, subject proxy bounds, aim presets, beats and permissible lens and pan limits.',
    proof: 'Audit the exact draft between knots and keep unresolved bounds explicit. Does not move the camera or prove occlusion, optical focus or visible appearance.',
  },
  {
    topic: 'Authored pelvis support', use: 'rootShift.plan', verify: ['rootShift.at', 'rootShift.track'],
    all: [/\b(?:pelvis|body root|root track|cent(?:er|re) of mass)\b/, /\b(?:foot|feet|soles?|footstep\w*)\b/,
      /\b(?:plant\w*|swing\w*|support phase\w*|weight shift\w*)\b/],
    need: 'Authored foot-tip tracks and plant phases, two-link legs and an explicit support lattice.',
    proof: 'Inspect modeled support margins and reachable spans. No force, physical balance, contacts or actual animation are inferred.',
  },
  {
    topic: 'Depth-ordered refraction proxy', use: 'refractionStage.preview', before: ['refractionStage.plan'], verify: ['refractionStage.trace'],
    all: [/\b(?:refrac\w*|snell|refractive index|total internal reflection)\b/,
      /\b(?:preview\w*|proxy|opaque boxes?|ray\w*|occlu\w*|matte|mask\w*)\b/],
    need: 'Original authored planar refraction model and supplied opaque near/far box geometry.',
    proof: 'Check matched-index control and depth ownership separately. Pixels are modeled optical rays, not game capture or a physical pane test.',
  },
  {
    topic: 'Diffuse lighting from radiance', use: 'diffuseRig.fit', verify: ['diffuseRig.check'],
    all: [/\b(?:radiance|angular environment|light probe|environment map)\b/, /\b(?:diffuse|lambertian)\b/,
      /\b(?:rig|lamps?|lights?|normal\w*|relight\w*)\b/],
    need: 'Linear angular radiance, supplied lamp directions, fit and withheld face normals, and explicit unavailable-sample bounds.',
    proof: 'Check withheld faces and unsupported angular coverage. Does not place or verify lights in-world.',
  },
  {
    topic: 'Match on action from independent marker plates', use: 'plateMatch.plan', verify: ['turnover.inspect'],
    all: [/\b(?:independent|supplied|separate|repeat takes?)\b/,
      /\b(?:camera plates?|rehearsal clips?|video plates?|fixed.view plates?)\b/,
      /\b(?:match on action|motion match|phase match|find (?:the )?cut)\b/, /\b(?:markers?|controls?|coplanar|rehearsal plane)\b/],
    exclude: /\b(?:in (?:story mode|the (?:running|live) game)|during gameplay)\b/,
    need: 'Both native rates and authorized trim windows, identified planar corner/withheld controls, measured moving markers. The local match-action-plates CLI can derive these from explicitly supplied clips.',
    proof: 'Separate ideal phase boundary from emitted source samples. Verify withheld fixed controls and projected/world motion; exact draft native trims and measured witnesses are not capture, 3D, global synchronization or release approval.',
  },
  {
    topic: 'Shared waveform clock fit', use: 'waveSync.fit', verify: ['waveSync.sample'],
    all: [/\b(?:audio|waveform|scratch (?:track|recording)|microphone|pcm|wav)\b/,
      /\b(?:drift\w*|align\w*|sync\w*|clock fit|sample offset)\b/,
      /\b(?:shared|separate take|scratch|matching|reference|waveform|pcm|wav)\b/],
    need: 'Known sample correspondences including fit and withheld windows, or local WAV files for separate CLI waveform measurement.',
    proof: 'Check estimated offset/rate and withheld residuals. MCP does not read audio; no performance, external clock or game-speed proof.',
  },
  {
    topic: 'Modeled grip orientation', use: 'graspFrame.plan', verify: ['graspFrame.at'],
    all: [/\b(?:wrists?|forearm\w*)\b/, /\b(?:grip\w*|palm|handle|held prop)\b/,
      /\b(?:twist\w*|swing\w*|facing|frame\w*|orient\w*|quaternions?)\b/],
    need: 'Authored wrist/elbow paths, prop pose keys and candidate local grip frames.',
    proof: 'Audit between-key position, swing and twist. This does not bind bones, articulate fingers or verify a live grip.',
  },
  {
    topic: 'Offline stage evidence closure', use: 'sceneDocket.start', before: ['sceneDocket.schema'],
    verify: ['sceneDocket.inspect','sceneDocket.advance','sceneDocket.handoff','sceneDocket.check'],
    all: [/\b(?:supplied|saved|offline|calibrated|displaced|witnessed)\b/,
      /\b(?:depth|terrain|floor)\b/, /\b(?:stage|staging|placement|layout|scenery)\b/,
      /\b(?:gaps?|follow.up|additional evidence|missing support|exploratory|uncertain)\b/],
    need: 'Original authored candidates, a fixed world grid, independently witnessed calibrated depth bundles and declared dated saved survey scope.',
    proof: 'Append supplied evidence only; keep unsupported or disputed floor unavailable and exploratory placements out of checked handoffs. No game calls, physical clearance or release.',
  },
  {
    topic: 'Staged first-look evidence handoff', use: 'firstLook.plan', before: ['firstLook.schema'],
    verify: ['firstLook.inspect','firstLook.follow','firstLook.handoff','firstLook.check'],
    all: [/\b(?:first look|initial look|first shot)\b/, /\b(?:offline|supplied|authored|docket|grounded)\b/,
      /\b(?:docket|staging evidence|placement evidence|grounded placement|saved survey)\b/,
      /\b(?:handoff|review|exploratory|evidence gaps?|occlu\w*|protected control)\b/],
    need: 'Original Scene Docket receipt, author-prioritized placement choices, frozen world-space camera choices and opaque scene proxies with a fixed control.',
    proof: 'Grounded/saved-scope and FirstTake pixel gates both must pass. Preserve baseline, offer targeted acquisition or authored review, and revoke outdated handoffs without a live call.',
  },
  {
    topic: 'Scoped First Look editorial relay', use: 'reviewRelay.start', before: ['reviewRelay.schema'],
    verify: ['reviewRelay.frame','reviewRelay.refresh','reviewRelay.handoff','reviewRelay.finishPlan'],
    all: [/\b(?:first look|review receipts?|proxy review)\b/, /\b(?:edit|editorial|timeline|native cuts?)\b/,
      /\b(?:refresh|revoke\w*|stale|freshness|affected clips?|keep unrelated|keep cut addresses)\b/],
    need: 'Original First Look receipts, fixed native source windows and authored cut order. Keep editorial placeholders separate from real picture and sound.',
    proof: 'Recheck only related clips and adjacent cuts after scope changes. Preserve unbound frame addresses and offer explicitly scoped healthy islands; no footage binding or promotion.',
  },
  {
    topic: 'Pixel-level caption proof on supplied SDR', use: 'captionDesk.plan', before: ['captionDesk.schema'],
    verify: ['captionDesk.inspect','captionDesk.render','captionDesk.handoff','captionDesk.check'],
    all: [/\b(?:captions?|subtitles?)\b/, /\b(?:supplied|provided|sdr|actual frames?|reference frames?)\b/,
      /\b(?:legib\w*|contrast|glyph\w*|text sits|protected pixels?)\b/,
      /\b(?:held out|withheld|proof|check\w*|test\w*|verify|audit\w*)\b/],
    need: 'Original authored SubtitleLayout, actual opaque SDR PNG samples, matching supplied glyph alpha masks, and explicit fitting, withheld and blank frames.',
    proof: 'Choose only from author-offered styles on fitting frames, then lock the choice and check supplied withheld samples. Actual composite PNG and exact local proof are not player or game approval.',
  },
  {
    topic: 'Witness a supplied proxy picture match back to native source', use: 'pictureMatchback.plan', before: ['pictureMatchback.schema'],
    verify: ['pictureMatchback.inspect','pictureMatchback.resolve','pictureMatchback.render','pictureMatchback.check'],
    all: [/\b(?:proxies|proxy|review stills?|review pictures?)\b/,
      /\b(?:match.?back|match\w*|source kinship|source identity)\b/,
      /\b(?:native frame\w*|original source\w*|candidate source\w*|original clips?)\b/,
      /\b(?:supplied|provided|withheld|pngs?|actual)\b/],
    need: 'Original opaque proxy/native PNGs, a shared native rate and finite offered source/crop/offsets. Separate fitting images, untouched held-out pictures and protected visual witnesses.',
    proof: 'Require a uniquely supported candidate with repeated signature discrimination. Freeze it before withheld replay and report only exact witnessed frame addresses. No filename guessing, continuous relink, actual edit or game state.',
  },
  {
    topic: 'Independently witnessed PBR swatch from an actual packed GLB', use: 'materialWitness.plan', before: ['materialWitness.schema'],
    verify: ['materialWitness.inspect','materialWitness.render','materialWitness.linearPage','materialWitness.check'],
    all: [/\b(?:material|pbr|swatch)\b/,
      /\b(?:glb|gltf|texture pack|packed textures?)\b/,
      /\b(?:brdf|normal map|orm|occlusion|roughness|metalness|material response|lighting response)\b/,
      /\b(?:supplied|provided|withheld|verify|audit|proof|check\w*|witness\w*)\b/],
    need: 'Original binary Texture Pack swatch, exact decoded channel witnesses, independent opaque RGB references from the agreed direct/ambient test kernel, and signed tangent-space lights.',
    proof: 'Read actual bound texture bytes, not a planned map label. Check direct response and indirect AO under explicit conditions. Clip-aware sRGB diagnostics and exact linear software radiance, not engine appearance or material installation.',
  },
  {
    topic: 'Local luminance oscillation in supplied consecutive frames', use: 'framePulse.plan', before: ['framePulse.schema'],
    verify: ['framePulse.inspect','framePulse.trace','framePulse.render','framePulse.check'],
    all: [/\b(?:flicker\w*|oscillat\w*|luminance alternation|puls\w*)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual frames?|source frames?)\b/,
      /\b(?:consecutive|native|same pixels|local regions?|author trigger|alternat\w*|in one second)\b/],
    exclude: /\b(?:wcag|broadcast compliance|photosensit\w*|seizure\w*|medical|safety certif\w*)\b/,
    need: 'Original consecutive opaque SDR PNG frames, exact native rational clock, promised frame range and fixed screen regions.',
    proof: 'Count opposing transitions on the same sampled pixels and emit static evidence. Missing samples cannot pass a below-threshold result; no accessibility, medical or display certification.',
  },
  {
    topic: 'Editable SVG contours with independently checked raster shape', use: 'contourProof.plan', before: ['contourProof.schema'],
    verify: ['contourProof.inspect','contourProof.render','contourProof.svgPage','contourProof.check'],
    all: [/\b(?:svg|editable paths?|vectori[sz]\w*|vector contours?)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual coverage)\b/,
      /\b(?:matte|mask\w*|silhouette\w*)\b/,
      /\b(?:holes?|contour\w*|raster\w*|bridge\w*|withheld|topology)\b/],
    need: 'Original untinted grayscale matte; native foreground/background constraints; allowed simplification; independently rendered coverage at multiple exact same-aperture scales.',
    proof: 'Preserve valid signed rings, native connectivity and protected samples. Freeze the contour before separate raster evidence. Transfer SVG only if the held-out topology, edge coverage and marks pass; no subject inference or game.',
  },
  {
    topic: 'Named Cryptomatte EXR from supplied visible coverage masks', use: 'matteLedger.plan', before: ['matteLedger.schema'],
    verify: ['matteLedger.inspect','matteLedger.pick','matteLedger.mask','matteLedger.check'],
    all: [/\b(?:cryptomatte|object ids?|named mattes?|id mattes?)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual coverage)\b/,
      /\b(?:coverage|rank\w*|masks?|overlap\w*|exr|matte proof)\b/],
    need: 'Original post-occlusion per-object grayscale coverage PNGs, exact native frames/names and separate pixel probes including overlaps and untouched background.',
    proof: 'Preserve every source coverage code and finite 32-bit ID, admit no overflow or truncation, and replay actual EXR ranks. Exact sealed offline export; no segmentation, beauty registration or live confirmation.',
  },
  {
    topic: 'Supplied texture atlas with explicit filtered mipmaps', use: 'filteredAtlas.plan', before: ['filteredAtlas.schema'],
    verify: ['filteredAtlas.inspect','filteredAtlas.sample','filteredAtlas.render','filteredAtlas.check'],
    all: [/\b(?:texture atlas|texture tiles|atlas tiles|sprite atlas)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual textures?)\b/,
      /\b(?:mips?|mipmap\w*|trilinear|gutter\w*|seams?|tile bleed)\b/],
    need: 'Original opaque sRGB texture tiles, maximum LOD, gutter width, ordered native layouts and separate authored sampler witnesses.',
    proof: 'Generate native tile mips and re-extrude each level’s gutter before sealing. Check real outputs against independent interior, edge and blended-LOD probes. Supply the actual mip chain; don’t infer installed engine behavior.',
  },
  {
    topic: 'Verified straight-alpha interchange from supplied renders', use: 'alphaDesk.plan', before: ['alphaDesk.schema'],
    verify: ['alphaDesk.inspect','alphaDesk.render','alphaDesk.handoff','alphaDesk.check'],
    all: [/\b(?:alpha|premult\w*|rgba)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual composites?)\b/,
      /\b(?:straight\w*|premult\w*|associate\w*|interchange|fringes?|halo\w*)\b/,
      /\b(?:backdrops?|composites?|withheld|proof|check\w*|validate|normalize)\b/],
    need: 'Original RGBA PNG frames, actual independent opaque backdrop/composite pairs, separate withheld layer/plates and textured zero-alpha controls.',
    proof: 'Resolve one candidate convention from fitting pixels only and check the rounded straight output on independent original pairs. No weakest-match fallback, alpha extraction, game state or editor compatibility claim.',
  },
  {
    topic: 'Native key art crop family from supplied plates', use: 'keyArt.plan', before: ['keyArt.schema'],
    verify: ['keyArt.inspect','keyArt.render','keyArt.handoff','keyArt.check'],
    all: [/\b(?:key art|cover art|press stills?|cover crops?|delivery stills?|promo stills?|thumbnail set)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual stills?|source stills?)\b/,
      /\b(?:portrait|landscape|square|multiple aspect|multi aspect|crop family)\b/,
      /\b(?:masks?|protected\w*|exclude\w*|safe zones?|held out|withheld|exact crops?)\b/],
    need: 'Original opaque SDR plates and exact named mask bytes; several native output aspects, safe zones, allowed crop origins and shared hero cells. Separate fitting and withheld images.',
    proof: 'Lock one whole-family composition from fitting pixels; every withheld profile retains declared protected coverage and zero excluded alpha. Attach exact unscaled crops only after the whole family passes. No inferred recognition or clearance.',
  },
  {
    topic: 'Grade dailies against actual held-out plates', use: 'gradeDailies.plan', before: ['gradeDailies.schema'],
    verify: ['gradeDailies.inspect','gradeDailies.render','gradeDailies.handoff','gradeDailies.check'],
    all: [/\b(?:grade|grading|colour match|color match|colour continuity|color continuity)\b/,
      /\b(?:sdr|provided plates?|supplied (?:plates?|stills?|pictures?)|reference plates?)\b/,
      /\b(?:held out|withheld|dailies|pixel proof|protected controls?)\b/],
    need: 'Exact opaque SDR plates, authored same-sized chart and reference rectangles, protected controls and separate textured held-out pairs.',
    proof: 'Lock the existing chart grade and cube before held-out testing. Quantized pixel residuals and unchanged controls decide the proof; do not infer a camera match, game state or final appearance.',
  },
  {
    topic: 'Rack focus from real supplied dailies', use: 'rackDailies.plan', before: ['rackDailies.schema'],
    verify: ['rackDailies.inspect','rackDailies.render','rackDailies.handoff','rackDailies.check'],
    all: [/\b(?:rack focus|focus pull|selective focus|focus rack|focus transfer)\b/,
      /\b(?:supplied|provided|sdr|pngs?|actual frames?|dailies)\b/,
      /\b(?:sharp\w*|soft\w*|near and far|contrast transfer|slanted edge|stationary controls?)\b/,
      /\b(?:proof|check\w*|test\w*|verify|audit\w*|confirmed?|evidence|dailies)\b/],
    need: 'Original opaque SDR PNG samples, exact native frame numbers/clock, three separately marked slanted details, and frozen near, transfer and far checks.',
    proof: 'Check the planned near-to-far detail change and unchanged stationary control. Attach exact unscaled source-pixel strips; block missing, reversed, repeated or confounded frames. No optical, between-frame or game confirmation.',
  },
];

// Preserve execution/negation scope in mixed prose. A sentence explicitly
// joining live actions cannot be reclassified as an offline-only request.
// The legacy classifier still handles such sentences, without any new alias.
const inseparableLive = /\b(?:and|while|before|after)\s+(?:(?:also|then|you|i|we)\s+){0,2}(?:spawn\w*|teleport\w*|driv\w*|film\w*|record\w*|launch\w*|open (?:the )?game|move (?:the )?camera)\b/i;
const explicitLive = /\b(?:in (?:the )?(?:running|live) game|in story mode|live in game|during gameplay)\b/i;
const liveRuntimeVerb = /\b(?:apply|make|grip\w*|hold\w*|spawn\w*|move\w*|animat\w*|record\w*|film\w*|recolou?r\w*|aim\w*|chang\w*|drive)\b/i;

export function productionClauses(goal) {
  if (typeof goal !== 'string' || goal.length > 700) return [];
  const parts = goal.split(/\s*(?:;|\b(?:and then|then)\b)\s*/i).filter(s => s.trim());
  if (!parts.length || parts.length > 8) return [];
  const match = text => {
    const q = text.toLowerCase().replace(/[-_–—]/g, ' ').replace(/\s+/g, ' ');
    const specsHere = inseparableLive.test(q) || explicitLive.test(q) && liveRuntimeVerb.test(q) ? [] :
      specs.filter(({ all, exclude }) => !exclude?.test(q) && all.every(n => n.test(q)));
    return { text, specs: specsHere };
  };
  const classified = [];
  for (let i=0;i<parts.length;i++) {
    const one=match(parts[i]), next=parts[i+1];
    // A declarative input clause often precedes the set-handoff request.
    // Bind only that narrow pair; never turn a separate live action into
    // an offline lead or merge other unrelated production intents.
    if (!one.specs.length && next && !match(next).specs.length &&
        /^\s*(?:(?:i|we) (?:have|already have|supplied|provided)|(?:with|given)\b)/i.test(one.text) &&
        /\b(?:survey\w*|provided marks|supplied scene rows)\b/i.test(one.text) &&
        !/\b(?:spawn\w*|teleport\w*|drive|film\w*|record\w*|launch\w*|live game|story mode|gameplay)\b/i.test(one.text+' '+next)) {
      const pair=match(one.text+'; '+next);
      if (pair.specs.length===1 && pair.specs[0].use==='setJourney.plan') {
        classified.push(pair);i++;continue;
      }
    }
    classified.push(one);
  }
  return classified.some(x => x.specs.length) ? classified : [];
}

// Explicitly reviewed no-effect profiles, not inferred from missing metadata.
// The named calls still need ordinary registry and argument validation.
export const productionProfiles = Object.freeze(Object.fromEntries(specs.map(({ use, need, proof }) =>
  [use, Object.freeze({ effect: 'offline', need, proof })])));
