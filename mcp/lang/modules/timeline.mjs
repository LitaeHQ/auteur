import { randomUUID } from 'node:crypto';
import { buildCalls, readCalls } from '../../natives.mjs';
import { noLostOptions } from '../given.mjs';
import { onlyNumbers } from '../onoff.mjs';
import { boxSubject } from './spatial.mjs';

// What timeline status() and the end state (the answer of stop(), and status() after the end) hold, field by field.
// One text, used by the timeline entry and by timeline.status, so they cannot drift apart.
const STATUS_FIELDS =
  'Fields: id; playback "starting"|"playing"|"paused"|"completed"|"stopped"|"failed"; seconds (playhead) and duration; loop, cycles; ' +
  'ok (false when any problem below, or failed); problems: one sentence per thing that did not happen as asked (a track that stopped having its effect, ended early, a blocked view, an entity not put back); ' +
  'endedBy "completed"|"stop"|"failed"|"client disconnected"|"addon unloaded" once ended; error (the failure, if any); ' +
  'frames (sampled frames), skipped (frames left out to stay inside the frame budget), meanUs, peakUs (addon time per frame); ' +
  'clock: { nowMs, requestedMs, playingMs (when second 0 played), endedMs, cameraReleasedMs } on the monotonic clock of capture frames\' clockMs, so a frame shows timeline second (clockMs - playingMs) / 1000; ' +
  'cues[]: { count, at (the playhead of the frame it fired in: the first one at or after its time), clockMs, frame (the game\'s own frame number), pending, failed, result, error? }; ' +
  'hold, holding (a completed shot still holding the camera on its last pose until stop); ' +
  'camera: fresh camera readback while playing or holding (rendering, pos, rot, fov, camId, mode); ' +
  'tracks[]: { name, kind, at (playhead of its last write), last ("pending"|"dispatched"|"computed"|"failed"|"restore dispatched"|"restore failed"), failed, error?, endedAtS?, writes, values (the channels it last wrote: x y z pitch roll yaw tx ty tz fov value), fovClamped, ' +
  'effect: { measured, method, toleranceM, samples, worstM, worstAtS, finalM, finalAtS, meanM, held (true: within toleranceM the whole time), lostAtS (first second it stopped having its effect, null if never), offForS, offSpans [[fromS, toS]], notRenderingSamples (camera: frames the script camera was not on screen) }, ' +
  'cuts? (camera with cut keys, one entry per cut passed): { at, sentAtS, afterMs (how long after its time the new pose was sent: less than stepMs, the length of that one frame), stepMs, before, after (the rendered camera read in the last frame before the cut and the first after it), jumpM, offM (after against where the key asked for), frames (1: it jumped between two frames that follow each other) } ' +
  'or { measured: false, why } for tracks with no readback (attachment, native, value); the camera is read back as the RENDERED camera (GET_FINAL_RENDERED_CAM_COORD) one frame after each pose, an entity as GET_ENTITY_COORDS and, with rot, GET_ENTITY_ROTATION (worstDeg, toleranceDeg); ' +
  'view (with watchView): { checks, blocked, everyFrames, spans [{ fromS, toS, kind, by?, pos }] }; restoredM (after the end, entity tracks: how far from its start position the entity now is) }; ' +
  'cues[]: { count (times fired), at (playhead second it last fired), pending (an operation cue still running), failed, error?, result (what its calls or operation returned) }. ' +
  'The answer\'s state is "verified" when every measurable track held, "partial" (with the problems as warnings) when not.';

const PRESET_COMMON =
  'Common options: probe: true checks the path against the world first (handle.pathCheck), avoid: "lift" | "widen" | true (tries both) moves the path clear of what it meets, keeping the attempt that meets least (passing through something counts above a blocked view), margin: metres of room the path asks for (0.3 with avoid, else 0), ' +
  'watchView: true probes the camera\'s line to the target while it plays, hold: true keeps the last pose after the end until stop(), ' +
  'sheet: n (or { frames, columns, width }) films a contact sheet of the shot, waits for the end, stops and returns it in handle.sheet with every frame\'s timeline second and the end state in handle.final, ' +
  'restoreScene: true takes game.snapshot() first and stop() puts it back. Returns the timeline handle (status(), pause(), resume(), seek(), stop(), ...), with handle.shot saying what was built.';

export const api = [
  {
    name: 'timeline',
    sig: 'await timeline.start({ duration, tracks, inputs?, params?, cues?, loop?, hold?, sheet?: true | object, restoreScene?: true })',
    returns: 'handle { id, initial (the first status, read back), pathCheck?, sheet?, final?, status(), pause(), resume(), seek(seconds), loop(bool), setParams(obj), stop(), timeAt(clockMs) }',
    tags: ['camera', 'sequence', 'motion', 'cue', 'timeline', 'animation', 'flyby', 'orbit', 'pan', 'dolly', 'camera move', 'camera path', 'cinematic', 'cutscene', 'keyframe', 'scripted', 'choreography', 'seconds', 'timed', 'follow', 'spin', 'animate'],
    summary:
      'Runs one bounded timed sequence inside the addon frame loop (no pipe round trips per frame; skips frames rather than exceeding frame budget). For the common camera shots use the presets: cam.orbit, cam.push, cam.flyover, cam.establish. ' +
      'Units: seconds in (0, 3600], world metres, rotations [pitch, roll, yaw] in degrees (order 2; yaw 0 = +Y north, positive counter-clockwise toward -X west; pitch + up; roll + counter-clockwise). ' +
      'Limits: 1 active sequence, <= 16 tracks (distinct names), <= 128 keyframes per track with strictly increasing "at" times, <= 32 cues. ' +
      'Keys: { at, pos?, offset?, rot?, target?, fov?, roll?, value?, ease?: "linear"|"smooth"|"in"|"out", cut?: bool }. cut:true jumps without blending; spline:true uses Catmull-Rom smooth positions. ' +
      'Track kinds: ' +
      '(1) camera: needs pos; accepts target [x,y,z] or rot (not both), fov (10-130 deg), roll (deg), follow:entity (+ optional followBone) making pos a world-metre offset, aim:entity (+ optional bone) making target a world-metre offset; probe/avoid/watchView as in the presets; ' +
      '(2) entity: needs entity and pos and/or rot (degrees, [pitch, roll, heading] as entity.turn takes them, read back every frame); freeze the entity first, or its own weight works against it; ' +
      '(3) attachment: needs already-attached entity, to:parent, restore:{ offset, rot } in parent space (+X right, +Y forward, +Z up; rot degrees [pitch,roll,yaw]), optional bone/flags/rotOrder, keys with offset and/or rot; ' +
      '(4) native: generic scalar native call:["SET_ENTITY_ALPHA", obj, "$value", false] or ["_SET_OBJECT_SCALE", obj, "$value"], numeric restore, value keys in native units; ' +
      '(5) value: computed scalar readable by later tracks as trackName.value. ' +
      'Cues: { at?, when?: cond.*, calls: [[NAME, ...args]] } (1-8 ordinary calls) or { at?, when?, op, args } (registered non-async op), firing once per loop including crossed times on seek; cue effects persist. ' +
      'start answers once the sequence plays and its first writes were read back a frame later ("verified"); stop answers two frames later with the end state (restoration read back). ' +
      'Completion releases the camera to the game\'s own camera at once (hold: true keeps the last pose until stop()); stop, completion or client disconnect dispatch restoration of animated tracks. ' +
      'Every frame the camera track reads back the RENDERED camera and an entity track its entity: a track that stops having its effect (the game took the camera, physics moved the entity) shows in status().problems and tracks[].effect, and the answer is "partial", not "verified". ' +
      'Seeing it: capture.sheet/clip take their first frame 1-3 s after a script\'s FIRST capture call (later calls start at once), so a sheet started together with a timeline can show frames after its end (the game\'s camera, not the shot). Use sheet: n here (it warms the capture first and labels each frame with its timeline second) or map frame clockMs with handle.timeAt(clockMs). ' +
      STATUS_FIELDS,
    example:
      'const shot = await timeline.start({ duration: 3, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, spline: true, keys: [{ at: 0, pos: [0, -6, 2], fov: 50 }, { at: 3, pos: [3, -3, 1.5], fov: 45, ease: "smooth" }] }], cues: [{ at: 1, calls: [["GET_CLOCK_HOURS"]] }] }); try { await sleep(1500); const st = await shot.status(); return { playback: st.playback, held: st.tracks[0].effect.held, worstM: st.tracks[0].effect.worstM, cueFired: st.cues[0].count, problems: st.problems }; } finally { await shot.stop(); }',
  },
  {
    name: 'timeline.status',
    sig: 'await timeline.status(handle) (the same as handle.status()); await handle.stop() returns the end state',
    returns: 'the status object below, with .state "verified" | "partial"',
    tags: ['timeline status', 'cue fired', 'cue count', 'did the camera move', 'readback', 'effect', 'problems', 'end state', 'completed', 'track error'],
    summary: 'What a running or ended timeline reports, every field. A cue fired when cues[i].count > 0 (there is no "fired" field). ' + STATUS_FIELDS,
    example:
      'const h = await timeline.start({ duration: 2, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, keys: [{ at: 0, pos: [0, -5, 2] }, { at: 2, pos: [5, 0, 2] }] }], cues: [{ at: 1, calls: [["GET_GAME_TIMER"]] }] }); await sleep(2300); const end = await h.stop(); return { endedBy: end.endedBy, ok: end.ok, problems: end.problems, effect: end.tracks[0].effect, cueFired: end.cues[0].count > 0, playingMs: end.clock.playingMs };',
  },
  {
    name: 'timeline.probe',
    sig: 'await timeline.probe({ duration, tracks, inputs?, params? }, { perSecond?: 4, margin?: 0, path?: false })',
    returns: '{ clear, hits: [{ kind: "path" | "near" | "view", fromS, toS, what: "map" | "vehicle" | "object" | "ped", by?, pos }], samples, stepS, segments, views, rays, frames, relativeTo, path? }',
    tags: ['camera path', 'collision', 'clip through', 'occlusion', 'obstacle', 'camera blocked', 'line of sight', 'raycast path', 'probe'],
    summary:
      'Checks a timeline\'s camera track against the world before it plays: samples it perSecond times a second (at least 8, at most 120 segments) with its follow/aim entities where they stand now, and casts a line probe between consecutive samples (kind "path": the camera would pass through it) and from each sample to the aim point (kind "view": something stands between the camera and the target). Probes are spread over frames within the frame budget; nothing runs per frame while playing. ' +
      'margin (metres) also asks for room beside, above and below the path (kind "near": it passes, but closer than that; level ground under a low camera does not count). ' +
      'Hits over consecutive samples merge into one span fromS..toS (seconds of the timeline); by is the entity id when it is one. A follow camera\'s path moves with its entity: the check holds for where it stands now. ' +
      'The same check runs from a camera track with probe: true (handle.pathCheck), and avoid: "lift" | "widen" | true moves the keys near each hit up 1 m (or out 25% from the target) and checks again, up to 4 times per way, with margin 0.3 m unless the track gives its own margin, keeping the attempt that meets least (pathCheck.used, adjustments, stillBlocked when none is clear).',
    example:
      'const keys = [0, 1, 2, 3, 4].map(i => ({ at: i, pos: [6 * Math.sin(i * 1.57), -6 * Math.cos(i * 1.57), 1.5] })); return await timeline.probe({ duration: 4, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, spline: true, keys }] });',
  },
  {
    name: 'cam.trace',
    sig: 'await cam.trace({ seconds = 10, watch?: ped, read?: [[native, ...args]], slowMs = 0 } = {}) -> { trace, rows(), stop() }  |  await cam.traced(id, { stop = false } = {})  |  await cam.clearance(points, { radius = 1, ignore?: entity } = {})',
    returns: 'rows() and stop() (and cam.traced(id)): { trace, running, slowMs (0 once its script is over), missed (frames of the game that have no row), rows: [{ frame, clockMs, gameMs, pos, rot, fov, script, ownOnScreen, own, timeline, s, sentFrame, sent, head?, foot?, size?, read? }] }; clearance: { clear, crossed: [{ from, to, by, pos }], leastM, leastAt, leastBy, room: [metres | null], unanswered }',
    tags: ['camera', 'trace', 'frame by frame', 'every frame', 'cut', 'jump', 'glide', 'camera back', 'released', 'clearance', 'room', 'size in frame', 'dolly zoom', 'measure'],
    summary:
      'Records the camera in every frame of the game for so many seconds (at most 120) while a shot plays: pos, rot [pitch, roll, yaw] and fov are the final rendered camera as the game reads it back, which in a row is the picture of the frame before; frame is the game\'s own frame number and clockMs the clock of capture frames. script: the script camera is on screen; ownOnScreen: the game\'s own is; own: where the game\'s own camera stands meanwhile. timeline, s, sentFrame, sent: the timeline playing then, its second, and the camera position it last sent and in which frame. ' +
      'watch: a person, whose head and feet are read in the same frame and give size, their height as a share of the picture (0..1). read: up to 16 natives called in every frame, their answers in read (raw cells when another client reads the trace), to see in which frame a cue had its effect. slowMs: every frame waits that long meanwhile (0..100), to see how a shot holds on a slow computer (50: under 20 frames a second); it ends with the script. A trace runs on when the script or the client that started it is gone; cam.traced(id) reads it from anywhere (the last four are kept), and with stop: true ends it first. ' +
      'cam.clearance casts rays along a list of positions (or the rows of a trace, at most 400) and 14 out from each: crossed lists the steps that go through something, room is the distance to the nearest thing at each point (null: nothing within radius, which is in metres, 0.05 to 10). ignore: one entity the rays pass through, for a camera that rides on it or starts inside it (the car it is mounted on); everything else still counts.',
    example:
      'const p = await me.pos(), t = await cam.trace({ seconds: 4 }); const h = await timeline.start({ duration: 2, tracks: [{ name: "cam", kind: "camera", aim: me, keys: [{ at: 0, pos: [p[0] + 5, p[1], p[2] + 1] }, { at: 1, pos: [p[0], p[1] + 5, p[2] + 1], cut: true }] }] }); await sleep(2300); await h.stop(); const { rows, missed } = await t.stop(); return { frames: rows.length, missed, back: rows.at(-1).ownOnScreen, room: (await cam.clearance(rows.filter(r => r.script).slice(0, 40))).leastM };',
  },
  {
    name: 'cam.orbit',
    sig: 'await cam.orbit(target = me, { seconds = 10, radius = 6, height = 2, degrees = 360, direction = "ccw" | "cw", startDeg?, bone?, lookHeight = 0, fov = 50, bob = 0, follow = true, ...common })',
    returns: 'timeline handle (status(), stop(), ...) with shot { kind: "orbit", keys, startDeg, ... }, pathCheck?, sheet?, final?',
    tags: ['camera flyby around me', 'flyby', 'fly around', 'orbit', 'circle around', 'around me', 'spin around', '360', 'turntable', 'revolve', 'camera circle', 'slow orbit', 'cinematic', 'camera preset', 'show me'],
    summary:
      'One call for a camera circling a target (an entity, a ped bone with bone: "head", or [x, y, z]): radius metres out, height metres above it, degrees round (360 a full turn, 90 a quarter) in seconds, direction "ccw" (counter-clockwise seen from above) or "cw", looking at the target (+ lookHeight metres). ' +
      'startDeg is the angle round the target where it starts, 0 = north of it, + counter-clockwise; default: behind an entity (its heading + 180), south of a point. bob: metres of gentle up-and-down. follow: the circle moves with a moving entity. ' +
      'Builds a spline camera track of about 24 keys a turn and plays it as timeline.start does. ' + PRESET_COMMON,
    example: 'const h = await cam.orbit(me, { seconds: 4, radius: 7, height: 2.2, degrees: 180, probe: true }); try { await sleep(2000); const st = await h.status(); return { problems: st.problems, held: st.tracks[0].effect.held, pathClear: h.pathCheck.clear }; } finally { await h.stop(); }',
  },
  {
    name: 'cam.push',
    sig: 'await cam.push(target = me, { seconds = 4, from = 8, to = 2.5, direction = "in" | "out", height = 1, angleDeg = 0, bone?, lookHeight = 0, fov = 45, ease = "smooth", ...common })',
    returns: 'timeline handle with shot { kind: "push", ... }',
    tags: ['push in', 'pull out', 'dolly in', 'dolly out', 'zoom in on', 'move closer', 'reveal', 'camera push', 'track in', 'camera preset'],
    summary:
      'One call for a straight camera move toward (direction "in") or away from ("out") a target, from metres to metres away along one line, height metres above it, angleDeg round it (0 = in front of an entity, looking back at it; + counter-clockwise), looking at it (or its bone) the whole time, eased. Follows a moving entity. ' + PRESET_COMMON,
    example: 'const h = await cam.push(me, { seconds: 3, from: 9, to: 2.5, bone: "head" }); try { await sleep(3200); return (await h.status()).tracks[0].effect; } finally { await h.stop(); }',
  },
  {
    name: 'cam.flyover',
    sig: 'await cam.flyover(from, to, { lookAt = me, seconds = 8, height = 0, arc = 0, fov = 55, ease = "smooth", ...common })',
    returns: 'timeline handle with shot { kind: "flyover", from, to, ... }',
    tags: ['fly over', 'flyover', 'fly past', 'fly by', 'camera between two points', 'aerial pass', 'drone shot', 'crane shot', 'camera preset'],
    summary:
      'One call for a camera travelling from one point to another (each [x, y, z], an entity or a place name, read once at the start; height metres added to both, arc metres of extra height at the middle) while looking at a third thing (an entity, followed as it moves, or a point). ' + PRESET_COMMON,
    example: 'const p = await me.pos(); const h = await cam.flyover([p[0] - 20, p[1] - 10, p[2] + 12], [p[0] + 20, p[1] - 10, p[2] + 12], { lookAt: me, seconds: 5, arc: 4 }); try { await sleep(2500); return (await h.status()).problems; } finally { await h.stop(); }',
  },
  {
    name: 'cam.establish',
    sig: 'await cam.establish(region, { seconds = 6, fov = 60, elevationDeg = 20, angleDeg?, sky = 0, drift = 8, distance?, ...common })',
    returns: 'timeline handle with shot { kind: "establish", center, radius, distanceM, ... }',
    tags: ['establishing shot', 'wide shot', 'overview', 'show the area', 'frame a region', 'whole scene', 'skyline', 'sky', 'storm', 'explosions in the sky', 'aerial view', 'landscape', 'camera preset'],
    summary:
      'One call for a static wide shot of a REGION rather than of the player: region is { center, radius } (metres), an entity or point (radius 30), or a list of points/entities (their bounds). The camera stands far enough back to fit the region in fov, elevationDeg above it, from angleDeg round it (0 = north of it, + counter-clockwise; default: from the player\'s side), and looks at its centre raised by sky metres (raise it to see what happens above: explosions, weather, the sky). drift: degrees it slowly arcs over the shot (0: locked off). ' + PRESET_COMMON,
    example: 'const p = await me.pos(); const h = await cam.establish({ center: p, radius: 60 }, { seconds: 5, sky: 25 }); try { await sleep(2500); return { shot: h.shot, problems: (await h.status()).problems }; } finally { await h.stop(); }',
  },
  {
    name: 'cam.inspect',
    sig: 'await cam.inspect(subject, { angles = [0,90,180,270], elevationDeg = 15, fov = 45, aspect = 16/9, margin = 0.1, planOnly = false, pictures = false } = {})',
    returns: '{ state: "planned" | "verified" | "partial", subjects: [{ name, handle, scale, scaleSource, seenFrom?, bestAngleDeg?, bestCoverage? }], views: [{ angleDeg, pos, target, fov, distanceM, clearance, camera?, members?, picture?, pictureConfirmed? }], omitted, problems, released }',
    tags: ['camera', 'assembly', 'group', 'inspect', 'coverage', 'multi-angle', 'framing', 'occlusion', 'shot list', 'storyboard', 'clearance', 'turntable'],
    changes: 'temporarily cuts between camera poses and releases its lease (planOnly: reads only)',
    required: ['state', 'subjects', 'views', 'problems', 'released'],
    summary:
      'Inspect a stationary entity, array of entities, Group or prefab Assembly (up to 64 subjects). Fits all model-box corners at each of 1-8 angles (degrees from world north, + counter-clockwise; elevation above horizontal, vertical fov in degrees; margin is a fraction of each edge). Positions are world metres. ' +
      'planOnly returns poses and probes without touching the camera. Hard cuts, not a continuous path: checks 3 short lines through each pose and the central sightline up to the nearest box depth. Skips blocked or unknown clearance. Samples, not proof of empty space. ' +
      'Otherwise refuses a busy camera, reads each pose back, checks each member via spatial.inShot and releases in finally. pictures attaches one fresh still per confirmed pose. seenFrom lists angles with the entire model box inside the margin, on screen and a clear centre probe; bestAngleDeg picks the largest of those screen rectangles. ' +
      'Verified requires every angle to show at least one member and every included member to be seen at least once. This measures projections, not visible pixels. Anchors and known hidden parts are omitted. For a scaled prop, give { entity: prop, scale } alone or in the array. Assembly scale comes from its collision probe when possible. A requested but unconfirmed assembly scale also keeps the unscaled bounds in the camera fit. Scaled views are estimates (partial); inspect the pictures.',
    example: 'const r = await cam.inspect(me, { angles: [45, 135, 225, 315], pictures: true }); return { subjects: r.subjects, problems: r.problems }',
  },
  {
    name: 'controller',
    sig: 'await controller.start({ duration, inputs?, params?, tracks, cues?, loop? })',
    returns: 'timeline handle with async status(), pause(), resume(), seek(seconds), loop(bool), setParams(obj), stop()',
    tags: ['expression', 'controller', 'camera', 'frame', 'chase', 'spin', 'every frame', 'follow', 'orbit', 'behind', 'per frame', 'compute'],
    summary:
      'Per-frame computed behaviour running inside the addon with zero pipe round trips (same bounded scheduler, handle and status as timeline, see timeline.status). ' +
      'Put channels directly on a track (pos, offset, rot, target, fov, roll, value) for continuous control, or use expression strings inside any keyframe component. ' +
      'Bounds per expression: <= 256 chars, <= 256 bytecode ops, 64-slot operand stack, strictly forward branches (always terminates). ' +
      'inputs: { alias: entity } exposes alias.x/y/z (metres), alias.heading (degrees, 0 = +Y north, + counter-clockwise), alias.speed (m/s), alias.speedKmh, alias.fx/fy (unit forward XY), alias.rx/ry (unit right XY), alias.alive (0 or 1). ' +
      'params: { name: number } exposes name / params.name and can be updated live with handle.setParams({ name: val }). ' +
      'Earlier tracks are readable as trackName.x/y/z/pitch/roll/yaw/fov/value (or bare trackName for .value). ' +
      'Built-ins: t, dt (seconds), frame, progress (0..1), pi, tau, deg2rad, rad2deg; ops + - * / % ^ < <= > >= == != ?:; ' +
      'funcs sin/cos/tan/asin/acos (radians), sind/cosd (degrees), atan2(y,x), abs, sqrt, floor, ceil, round, wrap360, wrap180, deg, rad, sign, exp, log, min, max, mod, pow, clamp(x,lo,hi), lerp(a,b,u), smoothstep(e0,e1,x). ' +
      'Division by zero gives 0; non-finite values or vanished entities end only the affected track with a reason. Example: attachment rot:[0, 0, "90*t"] spins at 90 deg/s.',
    example:
      'const chase = await controller.start({ duration: 5, inputs: { car: me }, params: { dist: 6, height: 2 }, tracks: [{ name: "wave", kind: "value", value: "sin(t)" }, { name: "cam", kind: "camera", pos: ["car.x - dist*car.fx", "car.y - dist*car.fy", "car.z + height"], aim: me, fov: "50 + 2*wave.value" }] }); try { await sleep(500); return await chase.status(); } finally { await chase.stop(); }',
  },
  {
    name: 'cam',
    sig: 'cam.acquire({ owner }?) | cam.lookAt(target, opts?) | cam.closeup(ped, "face"|"body", opts?) | cam.set(opts) | cam.frame(target) | cam.status() | cam.release() | cam.orbit | cam.push | cam.flyover | cam.establish | cam.inspect',
    returns: 'envelope with .value (fresh native readback)',
    tags: ['camera', 'focus', 'shot', 'framing', 'view', 'angle', 'look at', 'fov', 'zoom', 'on screen', 'occluded'],
    summary:
      'Persistent leased script camera modified in place (same camId across moves; never moves the player; destroys every created camera on release, disconnect, or shutdown). For multiple angles and per-part coverage use cam.inspect. Moving shots: cam.orbit, cam.push, cam.flyover, cam.establish (timeline presets). ' +
      'Creating a camera waits across frames for IS_CAM_RENDERING. Check rendering, waitedFrames, reused and ownedCamCount. Status reads pos, rot, fov and roll from natives. If poseRead is false, unavailable fields are null. ' +
      'target accepts an entity, [x, y, z] (world metres), or { entity, bone?: "head"|"neck"|"chest"|"pelvis"|id, offset?: [x,y,z] }. ' +
      'cam.lookAt(target, opts): pos:[x,y,z] places the camera in absolute world metres and overrides distance (default 3.5 m, clamped 0.3-200 m), height (default 0.6 m above target), and angleDeg (default 0 = in front of target heading or +Y north for a point, positive counter-clockwise / to the left). Entity lookZOffset defaults to 0.4 m; fov defaults to 50 deg (clamped 10-130 deg); roll in degrees. ' +
      'cam.set({ pos?, target?, rot?, fov?, roll?, frame? }) updates the live camera in place: rot is [pitch, roll, yaw] degrees (order 2, yaw 0 = +Y north toward -X west); give target or rot, not both. ' +
      'cam.frame(target) projects the target and bounding corners to screen (0..1 from top-left) and runs world.raycast when available: reports onScreen, center, positionLabel, approximate frameCoverage, bounds, occlusionChecked, occluded (null if unchecked), occlusionNote. Always release in finally.',
    example:
      'try { await cam.lookAt(me, { distance: 4, height: 0.8, angleDeg: 30 }); await cam.set({ fov: 45, roll: 5 }); return await cam.frame(me); } finally { await cam.release(); }',
  },
];

const RAD = Math.PI / 180;
// A row of camera.trace as the addon sends it (camera_trace.cpp, rowJson), by name.
const ROW = ['frame', 'clockMs', 'gameMs', 'pos', 'rot', 'fov', 'script', 'ownOnScreen', 'own', 'timeline', 's', 'sentFrame', 'sent', 'head', 'foot', 'read'];
const r3 = n => Math.round(n * 1000) / 1000;
const num = (v, name, lo, hi) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw Error(`${name} must be a number from ${lo} to ${hi} (got ${JSON.stringify(v)})`);
  return v;
};

export function install({ Entity, Group, GtaError, handleOf, req, point, op, E, me, sleep, globals, s: session }) {
  const ref = async x => (x instanceof Entity ? handleOf(x) : x);
  const target = async x => (x instanceof Entity ? ref(x) : x?.entity ? { ...x, entity: await ref(x.entity) } : point(x));
  const wire = async x => {
    if (x instanceof Entity) return ref(x);
    if (Array.isArray(x)) return Promise.all(x.map(wire));
    if (x && typeof x === 'object') {
      return Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => [k, await wire(v)])));
    }
    return x;
  };
  const key = k => {
    const { at = 0, ease, cut, pos, offset, rot, target: tgt, fov, roll, value } = k;
    const out = { at, ease, cut, fov, value };
    for (const [v, fields] of [
      [pos ?? offset, ['x', 'y', 'z']],
      [rot, ['pitch', 'roll', 'yaw']],
      [tgt, ['tx', 'ty', 'tz']],
    ]) {
      if (v === undefined) continue;
      if (!Array.isArray(v) || v.length !== 3) throw Error(fields[0] + ' needs a three-component vector');
      fields.forEach((f, i) => { out[f] = v[i]; });
    }
    if (roll !== undefined) out.roll = roll;
    return out;
  };
  const compileCalls = list => buildCalls(E.natives, list.map(([name, ...args]) => ({ name, args }))).steps;
  const track = async t => {
    const { keys = [t], kind, name, spline, entity, follow, aim, bone, followBone, to, restore, call, watchView } = t;
    const out = await wire({ kind, name, spline, entity, follow, aim, bone, followBone, to, watchView, keys: keys.map(key) });
    if (kind === 'attachment') {
      if (!restore?.offset || !restore?.rot) throw Error('attachment needs restore:{offset,rot} in parent space');
      Object.assign(out, { offset: restore.offset, rotDeg: restore.rot, flags: t.flags, rotOrder: t.rotOrder });
    }
    if (kind === 'native') {
      if (!Number.isFinite(restore) || !Array.isArray(call) || call.filter(a => a === '$value').length !== 1) {
        throw Error('native needs a call with one "$value" and a numeric restore');
      }
      const watchEntities = [];
      for (const a of call) {
        if (a instanceof Entity) watchEntities.push(await ref(a));
      }
      const args = await wire(call);
      const arg = args.indexOf('$value');
      const encode = v => compileCalls([args.map((a, i) => (i === arg ? v : a))]);
      const steps = encode(0);
      const alt = encode(1);
      const slot = steps[0].args.findIndex((a, i) => JSON.stringify(a) !== JSON.stringify(alt[0].args[i]));
      if (slot < 0 || steps.length !== 1) throw Error('use an explicit entity handle and a numeric argument');
      Object.assign(out, { steps, slot, restore, integer: typeof steps[0].args[slot] === 'number', watchEntities });
    }
    return out;
  };
  const bodyOf = async ({ duration, tracks = [], inputs = {}, params, loop = false, hold = false, cues = [] }) => ({
    duration,
    loop,
    hold,
    inputs: await wire(inputs),
    ...(params ? { params } : {}),
    tracks: await Promise.all(tracks.map(track)),
    cues: await Promise.all(
      cues.map(async ({ at, when, calls, op: cueOp, args }) => ({
        at,
        when,
        op: cueOp,
        args: await wire(args),
        steps: calls ? compileCalls(await wire(calls)) : undefined,
      }))
    ),
  });

  // ---- the path check, and moving a path clear of what it meets ----
  const sameEnt = (a, b) => a instanceof Entity && b instanceof Entity && a.handle === b.handle;
  const adjustTrack = async (t, hits, how, stepS) => {
    if (!Array.isArray(t.keys) || t.keys.length < 2) return { changed: false, why: 'the track has no keys to move' };
    const keys = t.keys.map(k => ({ ...k }));
    const posOf = k => k.pos ?? k.offset;
    const field = k => (k.pos !== undefined ? 'pos' : 'offset');
    const near = new Set();
    for (const h of hits) {
      const from = h.fromS - stepS, to = h.toS + stepS;
      let lo = keys.findLastIndex(k => k.at <= from), hi = keys.findIndex(k => k.at >= to);
      if (lo < 0) lo = 0;
      if (hi < 0) hi = keys.length - 1;
      for (let i = lo; i <= hi; i++) near.add(i);
    }
    let center = null;
    if (how === 'widen') {
      if (t.follow && (!t.aim || sameEnt(t.follow, t.aim))) center = [0, 0];
      else if (!t.follow && t.aim instanceof Entity) center = (await t.aim.pos()).slice(0, 2);
      else if (!t.follow && keys.every(k => Array.isArray(k.target) && typeof k.target[0] === 'number')) center = null;
      else return { changed: false, why: 'widen needs the camera to follow and aim at one entity, aim at an entity, or have point targets' };
    }
    let moved = 0, skipped = 0;
    for (const i of near) {
      const k = keys[i];
      const p = posOf(k);
      if (!Array.isArray(p) || p.some(v => typeof v !== 'number')) { skipped++; continue; }
      const q = [...p];
      if (how === 'lift') q[2] += 1;
      else {
        const c = center || k.target;
        q[0] = c[0] + (q[0] - c[0]) * 1.25;
        q[1] = c[1] + (q[1] - c[1]) * 1.25;
      }
      k[field(k)] = q;
      moved++;
    }
    return { changed: moved > 0, track: { ...t, keys }, moved, skipped, why: moved ? '' : 'the keys near the hits are expressions, which are not moved' };
  };
  // How bad a probe answer is: any passage through something counts far more than seconds of blocked view.
  const badness = r => r.hits.reduce((n, h) => n + (h.kind === 'path' ? 1000 : h.kind === 'near' ? 100 : 1 + (h.toS - h.fromS) / (r.stepS || 0.25)), 0);
  const checkPath = async (opts, tracks) => {
    const i = tracks.findIndex(t => t.kind === 'camera');
    const cam = tracks[i];
    const how = cam.avoid === true ? 'auto' : cam.avoid;
    if (how && how !== 'lift' && how !== 'widen' && how !== 'auto') throw Error('avoid must be "lift", "widen" or true (tries both)');
    const margin = cam.margin ?? (how ? 0.3 : 0);
    const probe = async trs => op('timeline.probe', { ...(await bodyOf({ ...opts, tracks: trs })), margin });
    const first = await probe(tracks);
    let rays = first.rays;
    let best = { tracks, res: first, how: null, steps: [] };
    const why = [];
    for (const way of how === 'auto' ? ['lift', 'widen'] : how ? [how] : []) {
      let cur = tracks, last = first;
      const steps = [];
      for (let n = 0; !last.clear && n < 4; n++) {
        const a = await adjustTrack(cur[i], last.hits, way, last.stepS || 0.25);
        if (!a.changed) { why.push(`${way}: ${a.why}`); break; }
        cur = cur.map((t, k) => (k === i ? a.track : t));
        steps.push(`${way === 'lift' ? 'lifted 1 m' : 'widened 25%'}: ${a.moved} key(s)${a.skipped ? `, ${a.skipped} expression key(s) left` : ''}`);
        last = await probe(cur);
        rays += last.rays;
        if (badness(last) < badness(best.res)) best = { tracks: cur, res: last, how: way, steps: [...steps] };
      }
      if (best.res.clear) break;
    }
    const last = best.res;
    const summary = {
      clear: last.clear,
      hits: last.hits,
      ...(how ? {
        avoid: how, firstHits: first.hits, used: best.how || 'none (no attempt was better than the path as given)', adjustments: best.steps,
        ...(last.clear ? {} : { stillBlocked: why.length ? why.join('; ') : 'the best attempt still meets something (hits): the shot plays with it' }),
      } : {}),
      samples: last.samples, stepS: last.stepS, marginM: margin, rays, relativeTo: last.relativeTo,
    };
    if (best.how === 'lift') {
      const z = k => { const p = k.pos ?? k.offset; return Array.isArray(p) && typeof p[2] === 'number' ? p[2] : 0; };
      summary.maxLiftM = r3(Math.max(...best.tracks[i].keys.map((k, j) => z(k) - z(tracks[i].keys[j]))));
    }
    return { tracks: best.tracks, summary };
  };

  // ---- filming a shot: warm the capture, then a sheet spread over what is left of it ----
  const capture = () => {
    const c = globals.capture;
    if (!c || typeof c.sheet !== 'function') throw Error('sheet needs capture.sheet (the capture module and its helper)');
    return c;
  };
  const timeAt = (st, clockMs) => {
    const c = st && st.clock;
    if (!c || c.playingMs == null) return { timelineS: null, where: 'before it played' };
    const t = (clockMs - c.playingMs) / 1000;
    if (t < 0) return { timelineS: r3(t), where: 'before it played' };
    if (c.endedMs != null && clockMs > c.endedMs) return { timelineS: r3(t), where: st.holding || st.hold ? 'after the end (camera held on the last pose)' : 'after the end (the game\'s own camera)' };
    return { timelineS: r3(Math.min(t, st.duration)), where: 'during' };
  };
  const film = async (h, duration, opt) => {
    const o = typeof opt === 'number' ? { frames: opt } : { ...opt };
    const n = Math.max(2, Math.min(64, o.frames | 0 || 8));
    // The newest picture of the window can be a quarter of a second old: a first frame taken at once would still show what was there before.
    // How old it is depends on the computer (half a second was seen), so its own clock is asked, not a wait trusted.
    let st = await h.status();
    for (const until = Date.now() + 3000; ['starting', 'playing'].includes(st.playback) && Date.now() < until; st = await h.status()) {
      if (!((st.seconds || 0) > 0)) { await sleep(20); continue; }
      const now = (await capture().sheet({ frames: 1, everyMs: 0, width: 320, attach: false })).frames?.[0];
      if (!now || timeAt(st, now.clockMs).where !== 'before it played') break;
      await sleep(20);
    }
    st = await h.status();
    const left = Math.max(0.2, duration - (st.seconds || 0));
    const everyMs = Math.max(30, Math.floor((left * 1000 - 120) / (n - 1)));
    const sh = await capture().sheet({ frames: n, everyMs, ...(o.columns ? { columns: o.columns } : {}), ...(o.width ? { width: o.width } : {}) });
    const later = await h.status();
    const frames = (sh.frames || []).map(f => ({ i: f.i, clockMs: f.clockMs, ...timeAt(later, f.clockMs), repeated: f.repeated }));
    const outside = frames.filter(f => f.where !== 'during').length;
    return { path: sh.path, attached: sh.attached, everyMs, frames, stats: sh.stats, ...(outside ? { note: `${outside} frame(s) fell outside the shot` } : {}) };
  };
  const waitEnd = async (h, duration) => {
    const until = Date.now() + duration * 1000 + 4000;
    for (;;) {
      const st = await h.status();
      if (!['playing', 'starting', 'paused'].includes(st.playback) || Date.now() > until) return st;
      await sleep(Math.min(250, Math.max(20, (st.duration - st.seconds) * 1000 + 30)));
    }
  };

  // The mark of the script that is running. The addon ties to it what the script starts, so the word that a script is over
  // reaches also what it was just starting. The word is arranged here before anything is asked for, not after the answer:
  // a script stopped in between would leave a timeline that nobody can stop, and the player's camera with it.
  const script = () => (session.mark ??= randomUUID());
  const start = async (opts = {}) => {
    // A script that returns with its timeline playing meant it to go on; one that dies did not.
    if (!session.timelineEnds) { const mark = script(); session.timelineEnds = true; (session.onFail ??= []).push(() => E.bridge.request('timeline.over', { script: mark }, { timeout: 4000 })); }
    const { sheet, restoreScene } = opts;
    let tracks = opts.tracks || [];
    let pathCheck;
    const cam = tracks.find(t => t.kind === 'camera');
    if (cam && (cam.probe || cam.avoid)) {
      const r = await checkPath(opts, tracks);
      tracks = r.tracks;
      pathCheck = r.summary;
    }
    if (sheet) await capture().sheet({ frames: 1, everyMs: 0, width: 320, attach: false });
    const snapshot = restoreScene ? await globals.game.snapshot() : null;
    let initial;
    try {
      initial = await op('timeline.start', { ...(await bodyOf({ ...opts, tracks })), script: script() });
    } catch (e) {
      if (snapshot) await globals.game.restore(snapshot).catch(() => {});
      throw e;
    }
    const id = initial.id;
    const run = (action, extra = {}) => op('timeline.control', { timelineId: id, action, ...extra });
    let restored = null;
    const h = {
      id,
      initial,
      ...(pathCheck ? { pathCheck } : {}),
      status: () => run('status'),
      pause: () => run('pause'),
      resume: () => run('resume'),
      seek: seconds => run('seek', { seconds }),
      loop: (enabled = true) => run('loop', { enabled }),
      setParams: nextParams => run('params', { params: nextParams }),
      stop: async () => {
        const end = await run('stop');
        if (snapshot && !restored) restored = await globals.game.restore(snapshot);
        return snapshot ? { ...end, sceneRestored: restored } : end;
      },
      // A capture frame's clockMs as a second of this timeline (and whether it was before, during or after it).
      timeAt: async clockMs => timeAt(await run('status'), clockMs),
    };
    if (sheet) {
      try {
        h.sheet = await film(h, opts.duration, sheet);
        await waitEnd(h, opts.duration);
      } finally {
        h.final = await h.stop();
      }
    }
    return h;
  };

  // ---- presets: one call builds the keys and plays them ----
  const passOn = o => {
    const { probe, avoid, margin, watchView, hold, sheet, restoreScene, cues, inputs, params } = o;
    return { trackOpts: { probe, avoid, margin, watchView }, startOpts: { hold, sheet, restoreScene, cues, inputs, params } };
  };
  const play = async (shot, seconds, camTrack, o) => {
    const { trackOpts, startOpts } = passOn(o);
    const h = await start({ duration: seconds, ...startOpts, tracks: [{ name: shot.kind, kind: 'camera', ...camTrack, ...trackOpts }] });
    h.shot = shot;
    return h;
  };
  const splitArgs = (t, o) => (t && !(t instanceof Entity) && !Array.isArray(t) && typeof t === 'object' && !('entity' in t) && o === undefined ? [me, t] : [t, o || {}]);
  const aimAt = async (t, bone, lookHeight) => {
    if (t instanceof Entity) return { ent: t, center: await t.pos(), heading: await t.heading(), track: { aim: t, ...(bone ? { bone } : {}) }, look: [0, 0, lookHeight] };
    const c = await point(t);
    return { ent: null, center: c, heading: null, track: {}, look: [c[0], c[1], c[2] + lookHeight] };
  };

  const orbit = async (t = me, o) => {
    [t, o] = splitArgs(t, o);
    const { seconds = 10, radius = 6, height = 2, degrees = 360, direction = 'ccw', bone, lookHeight = 0, fov = 50, bob = 0, follow = true, keysPerTurn = 24 } = o;
    num(seconds, 'seconds', 0.1, 3600); num(radius, 'radius', 0.5, 500); num(degrees, 'degrees', -3600, 3600); num(height, 'height', -50, 500);
    if (!degrees) throw Error('degrees must not be 0');
    if (direction !== 'ccw' && direction !== 'cw') throw Error('direction must be "ccw" or "cw"');
    const a = await aimAt(t, bone, lookHeight);
    const startDeg = o.startDeg ?? (a.heading != null ? a.heading + 180 : 180);
    const sign = direction === 'cw' ? -1 : 1;
    const n = Math.min(127, Math.max(4, Math.ceil(keysPerTurn * Math.abs(degrees) / 360)));
    const rel = a.ent && follow;
    const keys = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, ang = (startDeg + sign * Math.abs(degrees) * u) * RAD;
      const off = [-radius * Math.sin(ang), radius * Math.cos(ang), height + bob * Math.sin(2 * Math.PI * u)];
      const pos = rel ? off : [a.center[0] + off[0], a.center[1] + off[1], a.center[2] + off[2]];
      const k = { at: i === n ? seconds : r3(seconds * u), pos: pos.map(r3), fov };
      if (!a.ent || lookHeight) k.target = a.look;
      keys.push(k);
    }
    const track = { spline: true, keys, ...(rel ? { follow: a.ent } : {}), ...a.track };
    return play({ kind: 'orbit', seconds, radius, height, degrees: Math.abs(degrees), direction, startDeg: r3(((startDeg % 360) + 360) % 360), endDeg: r3((((startDeg + sign * Math.abs(degrees)) % 360) + 360) % 360), keys: keys.length, follow: !!rel }, seconds, track, o);
  };

  const push = async (t = me, o) => {
    [t, o] = splitArgs(t, o);
    const { seconds = 4, from = 8, to = 2.5, direction = 'in', height = 1, angleDeg = 0, bone, lookHeight = 0, fov = 45, ease = 'smooth', follow = true } = o;
    num(seconds, 'seconds', 0.1, 3600); num(from, 'from', 0.3, 2000); num(to, 'to', 0.3, 2000);
    if (direction !== 'in' && direction !== 'out') throw Error('direction must be "in" or "out"');
    const [d0, d1] = direction === 'in' ? [Math.max(from, to), Math.min(from, to)] : [Math.min(from, to), Math.max(from, to)];
    const a = await aimAt(t, bone, lookHeight);
    const ang = ((a.heading ?? 0) + angleDeg) * RAD;
    const dir = [-Math.sin(ang), Math.cos(ang)];
    const rel = a.ent && follow;
    const at = d => {
      const off = [dir[0] * d, dir[1] * d, height];
      return (rel ? off : [a.center[0] + off[0], a.center[1] + off[1], a.center[2] + off[2]]).map(r3);
    };
    const look = rel ? (lookHeight ? { target: a.look } : {}) : { target: a.look };
    const keys = [{ at: 0, pos: at(d0), fov, ...look }, { at: seconds, pos: at(d1), fov, ease, ...look }];
    return play({ kind: 'push', seconds, direction, fromM: d0, toM: d1, angleDeg, follow: !!rel }, seconds, { keys, ...(rel ? { follow: a.ent } : {}), ...a.track }, o);
  };

  const flyover = async (from, to, o = {}) => {
    noLostOptions(o, ['lookAt'], 'cam.flyover', GtaError);
    const { lookAt = me, seconds = 8, height = 0, arc = 0, fov = 55, ease = 'smooth', bone, lookHeight = 0 } = o;
    num(seconds, 'seconds', 0.1, 3600);
    const p0 = await point(from), p1 = await point(to);
    const a = await aimAt(lookAt, bone, lookHeight);
    const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2 + arc];
    const look = a.ent ? (lookHeight ? { target: a.look } : {}) : { target: a.look };
    const keys = [
      { at: 0, pos: [p0[0], p0[1], p0[2] + height].map(r3), fov, ...look },
      { at: seconds / 2, pos: [mid[0], mid[1], mid[2] + height].map(r3), fov, ...look },
      { at: seconds, pos: [p1[0], p1[1], p1[2] + height].map(r3), fov, ease, ...look },
    ];
    if (ease !== 'linear') {
      keys[1].ease = ease === 'smooth' ? 'in' : ease;
      keys[2].ease = ease === 'smooth' ? 'out' : ease;
    }
    return play({ kind: 'flyover', seconds, from: keys[0].pos, to: keys[2].pos, arc, lookAt: a.ent ? 'entity' : a.look }, seconds, { spline: true, keys, ...a.track }, o);
  };

  const establish = async (region, o = {}) => {
    const { seconds = 6, fov = 60, elevationDeg = 20, sky = 0, drift = 8, distance } = o;
    num(seconds, 'seconds', 0.1, 3600); num(fov, 'fov', 10, 130); num(elevationDeg, 'elevationDeg', -10, 89);
    let center, radius;
    if (Array.isArray(region) && region.length && typeof region[0] !== 'number') {
      const pts = await Promise.all(region.map(p => point(p)));
      center = [0, 1, 2].map(i => pts.reduce((s, p) => s + p[i], 0) / pts.length);
      radius = Math.max(5, ...pts.map(p => Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]))) + 5;
    } else if (region && !(region instanceof Entity) && !Array.isArray(region) && typeof region === 'object' && region.center !== undefined) {
      center = await point(region.center);
      radius = num(region.radius ?? 30, 'radius', 1, 5000);
    } else {
      center = await point(region);
      radius = 30;
    }
    const d = distance ?? radius / Math.sin((fov / 2) * RAD) * 1.05;
    let angleDeg = o.angleDeg;
    if (angleDeg === undefined) {
      const p = await me.pos();
      const dx = p[0] - center[0], dy = p[1] - center[1];
      angleDeg = Math.hypot(dx, dy) > 1 ? Math.atan2(-dx, dy) / RAD : 180;
    }
    const at = deg => {
      const ang = deg * RAD, el = elevationDeg * RAD;
      return [center[0] - Math.sin(ang) * d * Math.cos(el), center[1] + Math.cos(ang) * d * Math.cos(el), center[2] + d * Math.sin(el)].map(r3);
    };
    const look = [center[0], center[1], center[2] + sky].map(r3);
    const keys = [{ at: 0, pos: at(angleDeg - drift / 2), target: look, fov }, { at: seconds, pos: at(angleDeg + drift / 2), target: look, fov, ease: 'smooth' }];
    return play({ kind: 'establish', seconds, center: center.map(r3), radius: r3(radius), distanceM: r3(d), angleDeg: r3(angleDeg), elevationDeg, aimAt: look }, seconds, { keys }, o);
  };

  // ---- inspect a stationary build, one cut at a time ----
  // For a corner (x, y, z) in camera axes about the target, depth at distance d is d+y.
  // Solve the side and top frustum inequalities for d. The nearest corner need not be the widest.
  const fitView = (corners, target, angleDeg, elevationDeg, fov, aspect, margin) => {
    const { axesFromRotation, toLocal, toWorld } = globals.spatial;
    const frame = { pos: target, ...axesFromRotation([-elevationDeg, 0, angleDeg + 180]) };
    const slope = Math.tan(fov * RAD / 2) * (1 - 2 * margin);
    let distanceM = 0, nearest = Infinity;
    for (const p of corners) {
      const [x, y, z] = toLocal(frame, p);
      nearest = Math.min(nearest, y);
      distanceM = Math.max(distanceM, Math.max(0.5, Math.abs(x) / (slope * aspect), Math.abs(z) / slope) - y);
    }
    distanceM = Math.ceil(distanceM * 1000) / 1000 + 0.01;
    num(distanceM, 'cam.inspect distanceM (reduce the group size or increase fov)', 0.5, 2999);
    const pos = toWorld(frame, [0, -distanceM, 0]);
    const approach = toWorld(frame, [0, nearest - 0.1, 0]);
    return { angleDeg, pos, target, fov, distanceM: r3(distanceM), approach };
  };
  const clearanceAt = async ({ pos, approach }) => {
    // Stop before the subject. A ray all the way to an assembly's centre would hit its own parts.
    const probes = ['x', 'y', 'z'].map((axis, i) => {
      const offset = d => pos.map((v, k) => k === i ? v + d : v);
      return [axis, offset(-0.2), offset(0.2)];
    });
    probes.push(['approach', pos, approach]);
    for (const [line, from, to] of probes) {
      const r = await globals.world.raycast(from, to);
      if (r.hit === true) return { clear: false, line, pos: r.pos, by: r.entity?.handle ?? 'world' };
      if (r.hit !== false || r.collisionLoaded !== true) return { clear: null, line, reason: 'collision or probe result unavailable' };
    }
    return { clear: true };
  };
  let inspection = 0;
  const inspect = async (subject, opts = {}) => {
    if (!opts || typeof opts !== 'object' || Array.isArray(opts)) throw Error('cam.inspect expects an options object');
    const { angles = [0, 90, 180, 270], elevationDeg = 15, fov = 45, aspect = 16 / 9, margin = 0.1, planOnly = false, pictures = false } = opts;
    const unknown = Object.keys(opts).filter(k => !['angles', 'elevationDeg', 'fov', 'aspect', 'margin', 'planOnly', 'pictures'].includes(k));
    if (unknown.length) throw Error('cam.inspect: unknown option ' + unknown.join(', '));
    if (typeof planOnly !== 'boolean' || typeof pictures !== 'boolean' || (planOnly && pictures)) throw Error('cam.inspect: planOnly and pictures are booleans; pick at most one');
    num(elevationDeg, 'elevationDeg', -89, 89); num(fov, 'fov', 10, 130);
    num(aspect, 'aspect', 0.25, 4); num(margin, 'margin', 0, 0.45);
    if (!Array.isArray(angles) || !angles.length || angles.length > 8) throw Error('cam.inspect: give 1 to 8 angles');
    const degrees = Array.from(angles, a => ((num(a, 'angle', -3600, 3600) % 360) + 360) % 360);
    if (new Set(degrees).size !== angles.length) throw Error('cam.inspect: give distinct angles (0 and 360 are the same view)');
    const subjects = [], entities = [], omitted = [], problems = [];
    const add = (value, part) => {
      const { entity: e, scale: supplied } = boxSubject(value);
      if (!(e instanceof Entity) || !e.handle) throw Error('cam.inspect needs an entity, entity array, Group or Assembly');
      const name = part?.name ?? e.label ?? e.handle;
      const scale = part?.settings?.scale;
      const measured = scale?.read > 0 && scale.read < 21 && Number.isFinite(scale.read);
      const factor = supplied ?? (measured ? scale.read : scale?.asked) ?? 1;
      const scaleSource = supplied !== undefined ? 'supplied' : measured ? 'collision probe' : scale ? 'requested' : 'model';
      if (factor !== 1 || (scale && scale.confirmed !== true))
        problems.push(name + ': scaled part; framing uses a ' + scaleSource + ' scale estimate, not the visible mesh');
      subjects.push({ name, handle: e.handle, scale: factor, scaleSource });
      entities.push(scaleSource === 'model' ? e : boxSubject({ entity: e, scale: factor }));
    };
    if (subject?.parts && typeof subject.inspect === 'function') {
      const { partsRead } = await subject.inspect();
      for (const p of partsRead) {
        if (!p.exists || subject.parts[p.name]?.handle !== p.handle) {
          omitted.push({ name: p.name, reason: 'missing or replaced' });
          problems.push(p.name + ': missing or replaced assembly member');
        } else if (p.kind === 'anchor' || p.settings?.visible?.read === false || p.settings?.alpha?.read === 0) {
          omitted.push({ name: p.name, reason: 'anchor or hidden' });
        } else add(subject.parts[p.name], p);
      }
    } else {
      const list = subject instanceof Entity || subject?.entity instanceof Entity ? [subject] : Group && subject instanceof Group ? subject.members : subject;
      if (!Array.isArray(list) || list.length > 64) throw Error('cam.inspect expects an entity, entity array, Group or Assembly (up to 64 members)');
      for (const e of list) add(e);
    }
    if (!entities.length || entities.length > 64) throw Error('cam.inspect needs 1 to 64 non-hidden subjects');
    const corners = [];
    for (const [i, input] of entities.entries()) {
      const { entity, scale } = boxSubject(input);
      const b = await globals.spatial.box(entity);
      if (scale !== undefined && b.kind && b.kind !== 'object') throw Error('cam.inspect: scale is supported only on props');
      // When the assembly's write could not be measured it may not have applied.
      // Fit both possibilities, including an off-centre pivot; otherwise frame only the scaled box.
      if (scale === undefined || scale === 1 || subjects[i].scaleSource === 'requested') corners.push(...b.corners);
      if (scale !== undefined && scale !== 1)
        for (const p of b.corners) corners.push(p.map((v, k) => b.pivot[k] + (v - b.pivot[k]) * scale));
    }
    const target = [0, 1, 2].map(k => {
      const c = corners.map(p => p[k]);
      return (Math.min(...c) + Math.max(...c)) / 2;
    });
    const views = degrees.map(a => fitView(corners, target, a, elevationDeg, fov, aspect, margin));
    for (const v of views) {
      v.clearance = await clearanceAt(v);
      if (!v.clearance.clear) problems.push(v.angleDeg + ' deg: ' + (v.clearance.clear === false ? 'blocked' : 'unknown clearance') + ' on ' + v.clearance.line);
    }
    const result = { subjects, views, omitted, problems, released: false };
    if (planOnly) return { state: 'planned', ...result };
    for (const s of subjects) Object.assign(s, { seenFrom: [], bestAngleDeg: null, bestCoverage: null });
    const usable = views.filter(v => v.clearance.clear === true);
    if (!usable.length) return { state: 'partial', ...result };

    // A lookAt alone can reuse a pre-existing lease on this connection. Reserve a distinct owner first.
    const owner = 'cam.inspect:' + ++inspection;
    const before = await op('camera.status', {});
    if (before.leaseHeld || before.ownedCamCount || before.rendering) throw Error('cam.inspect: camera in use; stop or release it first');
    try {
      // Even if the acquire reply is lost, the lease may have been granted. Check ownership in finally.
      const lease = await op('camera.acquire', { owner });
      if (!lease.acquired || lease.leaseOwner !== owner) throw Error('cam.inspect: camera lease not confirmed');
      let lastClock = 0;
      for (const v of usable) {
        const { angleDeg, pos, target } = v;
        const c = await op('camera.lookAt', { owner, pos, target, fov, roll: 0, frame: false });
        v.camera = { camId: c.camId, rendering: c.rendering, state: c.state, pos: c.pos, fov: c.fov };
        if (c.state !== 'verified' || !c.rendering || c.leaseOwner !== owner || !Number.isInteger(c.camId) || c.camId < 0) {
          problems.push(angleDeg + ' deg: camera pose not confirmed');
          continue;
        }
        const rows = await globals.spatial.inShot(entities, { camera: c.camId });
        const view = rows.camera;
        if (!view?.rendering || view.camera !== c.camId || rows.length !== subjects.length ||
            !Array.isArray(view.pos) || !(Math.hypot(...pos.map((x, i) => x - view.pos[i])) < 0.05)) {
          problems.push(angleDeg + ' deg: camera lost, moved, or incomplete readback');
          continue;
        }
        v.members = rows.map((r, i) => {
          const s = subjects[i], box = r.screenBox;
          // Older inShot has no coverageConfidence. In either version require eight actual projections.
          const framed = !!(r.onScreen && r.centreOnScreen && !r.cameraWarning && !r.cameraInside && !r.partial &&
            r.cornersVisible === 1 && (!r.coverageConfidence || r.coverageConfidence === 'projected') &&
            box && Math.min(box[0], box[1], 1 - box[2], 1 - box[3]) >= margin - 0.001 && r.coverage > 0);
          const seen = framed && r.occluded === false;
          if (seen) {
            s.seenFrom.push(angleDeg);
            if (s.bestCoverage == null || r.coverage > s.bestCoverage) { s.bestCoverage = r.coverage; s.bestAngleDeg = angleDeg; }
          }
          return { name: s.name, handle: s.handle, seen, framed, scale: s.scale, scaleSource: s.scaleSource, occluded: r.occluded ?? null, by: r.occludedBy,
            coverage: r.coverage, screenBox: box, coverageConfidence: r.coverageConfidence, silhouetteCoverage: r.silhouetteCoverage };
        });
        if (!v.members.some(m => m.seen)) problems.push(angleDeg + ' deg: no member fully framed with a clear centre probe');
        if (pictures) {
          v.picture = await globals.shot({ fresh: true, maxWidth: 960 });
          const clock = v.picture.frame?.clockMs;
          v.pictureConfirmed = v.picture.via === 'helper' && !v.picture.freshNote && !v.picture.window?.minimized &&
            Number.isFinite(clock) && clock > lastClock;
          if (!v.pictureConfirmed) problems.push(angleDeg + ' deg: fresh picture not confirmed');
          if (Number.isFinite(clock)) lastClock = Math.max(lastClock, clock);
        }
      }
    } finally {
      // release() is connection-wide: do not tear down a replacement if the lease was taken away mid-shot.
      const current = await op('camera.status', {});
      if (current.leaseHeld && current.leaseOwner === owner) {
        const end = await op('camera.release', {});
        result.released = end.released === true && end.rendering === false && end.ownedCamCount === 0;
      }
      if (!result.released) problems.push('camera release not confirmed; check cam.status()');
    }
    for (const s of subjects) if (!s.seenFrom.length) problems.push(s.name + ': no clear, fully framed view');
    return { state: problems.length ? 'partial' : 'verified', ...result };
  };

  // ---- what the camera did, frame by frame ----
  // The person's height in the picture (0..1 of its height), from the pose of that frame and their head and feet in it.
  const sizeIn = r => {
    if (!r.head || !r.foot || !r.pos) return null;
    const { axesFromRotation, toLocal } = globals.spatial, frame = { pos: r.pos, ...axesFromRotation(r.rot) };
    const [a, b] = [r.head, r.foot].map(p => { const [, y, z] = toLocal(frame, p); return y > 0.05 ? z / y : NaN; });
    const share = Math.abs(a - b) / (2 * Math.tan((r.fov * RAD) / 2));
    return Number.isFinite(share) ? Math.round(share * 1e4) / 1e4 : null;
  };
  const traced = async (id, { stop = false } = {}, plan = null) => {
    if (typeof id !== 'string') throw Error('cam.traced takes the id of a trace (cam.trace(...) answers it)');
    if (stop) await op('camera.trace', { action: 'stop', trace: id });
    const rows = []; let r;
    do {
      r = await op('camera.trace', { action: 'read', trace: id, from: rows.length });
      for (const a of r.table) { const o = Object.fromEntries(ROW.map((k, i) => [k, a[i]])); if (o.head) o.size = sizeIn(o); if (plan && Array.isArray(o.read)) o.read = readCalls(plan, o.read.map(x => ({ ok: true, result: x }))).map(x => x.result); rows.push(o); }
    } while (r.table.length === 600);
    // Two rows whose frame numbers are not neighbours: the addon had no time in the frames between.
    const missed = rows.slice(1).reduce((n, x, i) => n + Math.max(0, x.frame - rows[i].frame - 1), 0);
    return { trace: id, running: r.running, slowMs: r.slowMs, ...(r.endedBy ? { endedBy: r.endedBy } : {}), ...(r.readError ? { readError: r.readError } : {}), missed, rows };
  };
  const trace = async ({ seconds = 10, watch, read = [], slowMs = 0 } = {}) => {
    num(seconds, 'seconds', 0.05, 120); num(slowMs, 'slowMs', 0, 100);
    if (!Array.isArray(read) || read.length > 16 || !read.every(Array.isArray)) throw Error('read is at most 16 native calls: [["GET_ENTITY_ALPHA", ped]]');
    // A slowed game ends with the script that asked for it, however that ends; the trace itself goes on, and
    // makes room for another when four are running.
    if (!session.slowEnds) { const mark = script(); session.slowEnds = true; (session.onEnd ??= []).push(() => E.bridge.request('camera.trace', { action: 'fullspeed', script: mark }, { timeout: 4000 })); }
    const calls = read.length ? buildCalls(E.natives, (await wire(read)).map(([name, ...args]) => ({ name, args }))) : null;
    const r = await op('camera.trace', { action: 'start', seconds, script: script(), ...(slowMs ? { slowMs } : {}), ...(watch ? { watch: await ref(watch) } : {}), ...(calls ? { steps: calls.steps } : {}) });
    return { trace: r.trace, seconds, rows: () => traced(r.trace, {}, calls?.plan), stop: () => traced(r.trace, { stop: true }, calls?.plan) };
  };
  const clearance = async (points, { radius = 1, ignore } = {}) => {
    const list = Array.isArray(points) ? points : points?.rows;
    if (!Array.isArray(list)) throw Error('cam.clearance takes positions, or what cam.traced answered');
    const pos = list.map(p => (Array.isArray(p) ? p : p.pos)).filter(Boolean);
    return op('camera.clearance', { points: pos, radius, ...(ignore ? { ignore: await ref(ignore) } : {}) }, { timeout: 30000 });
  };

  const cam = {
    trace, traced, clearance,
    lookAt: async (x, opts = {}) => (onlyNumbers(opts, ['distance', 'height', 'angleDeg', 'fov', 'roll', 'lookZOffset'], 'cam.lookAt', GtaError), await req('camera.lookAt', { ...opts, ...(opts.angleDeg !== undefined && x instanceof Entity ? { angleDeg: opts.angleDeg + ((await x.front?.({ look: false }))?.turnDeg ?? 0) } : {}), target: await target(x) })),
    set: async opts => (onlyNumbers(opts, ['fov', 'roll'], 'cam.set', GtaError), await req('camera.set', opts.target == null ? opts : { ...opts, target: await target(opts.target) })),
    frame: async x => req('camera.frame', { target: await target(x) }),
    orbit, push, flyover, establish, inspect,
  };
  const probe = async (body, { perSecond, margin, path } = {}) => op('timeline.probe', { ...(await bodyOf(body)), ...(perSecond ? { perSecond } : {}), ...(margin ? { margin } : {}), ...(path ? { path } : {}) });
  const status = async h => op('timeline.control', { timelineId: h && typeof h === 'object' ? h.id : h, action: 'status' });
  return { into: { cam }, globals: { timeline: { start, probe, status }, controller: { start } } };
}

export const checks = [
  {
    name: 'cam.inspect reads a north-facing view and releases the camera',
    in: ['sim'],
    changes: true,
    // The simulator projects due north at 50 degrees, regardless of scripted rotation or fov.
    code: `
      const r = await cam.inspect(me, { angles: [180], elevationDeg: 0, fov: 50 });
      const after = (await cam.status()).value;
      log(r.subjects, r.problems);
      return r.state === 'verified' && r.subjects[0].bestAngleDeg === 180 && r.released && !after.leaseHeld && after.ownedCamCount === 0;`,
  },
  {
    name: 'timeline spline, cuts, cues and clock',
    in: ['sim'],
    changes: true,
    code: `
      const h = await timeline.start({
        duration: 5,
        tracks: [{
          name: 'shot',
          kind: 'camera',
          spline: true,
          keys: [
            { pos: [0, 0, 10], target: [0, 4, 10], fov: 50 },
            { at: 2, pos: [4, 0, 10], target: [4, 4, 10], fov: 70, ease: 'smooth' },
            { at: 3, pos: [20, 0, 10], cut: true }
          ]
        }],
        cues: [{ at: 0.5, calls: [['GET_CLOCK_HOURS']] }]
      });
      try {
        await sleep(120);
        const moving = await h.status();
        await h.pause();
        await h.seek(1);
        await sleep(60);
        const a = await h.status();
        await h.seek(2.5);
        await sleep(50);
        const b = await h.status();
        await h.seek(3);
        await sleep(50);
        const c = await h.status();
        log(moving.seconds, moving.camera.pos, a.camera.pos, b.camera.pos, c.camera.pos, a.cues[0].count);
        return moving.seconds > 0 && moving.camera.pos[0] > 0 &&
          Math.abs(a.camera.pos[0] - 2) < 0.01 && Math.abs(a.camera.fov - 60) < 0.1 &&
          a.cues[0].count === 1 && Math.abs(b.camera.pos[0] - 4) < 0.01 &&
          Math.abs(c.camera.pos[0] - 20) < 0.01 && c.cues[0].count === 1;
      } finally { await h.stop(); }`,
  },
  {
    name: 'timeline start and stop are read back; effect held; clock fields',
    in: ['sim'],
    changes: true,
    code: `
      const h = await timeline.start({ duration: 0.6, tracks: [{ name: 'cam', kind: 'camera', follow: me, aim: me, keys: [{ at: 0, pos: [0, -5, 2] }, { at: 0.6, pos: [5, 0, 2] }] }] });
      const i = h.initial;
      await sleep(800);
      const done = await timeline.status(h);
      const end = await h.stop();
      const e = done.tracks[0].effect;
      log({ start: i.state, playback: done.playback, e, problems: done.problems, end: [end.state, end.endedBy], clock: done.clock });
      return i.state === 'verified' && i.playback === 'playing' && i.tracks[0].effect.samples >= 1 &&
        done.playback === 'completed' && done.ok === true && done.state === 'verified' &&
        e.measured && e.held && e.worstM < 0.05 && e.lostAtS === null &&
        typeof done.clock.playingMs === 'number' && done.clock.endedMs > done.clock.playingMs &&
        typeof done.clock.cameraReleasedMs === 'number' && done.endedBy === 'completed' &&
        end.state === 'verified' && end.playback === 'completed';`,
  },
  {
    name: 'timeline says when a camera track stops having its effect',
    in: ['sim'],
    changes: true,
    code: `
      const h = await timeline.start({ duration: 2, tracks: [{ name: 'cam', kind: 'camera', follow: me, aim: me, spline: true, keys: [{ at: 0, pos: [0, -6, 2] }, { at: 1, pos: [6, 0, 2] }, { at: 2, pos: [0, 6, 2] }] }] });
      try {
        await sleep(500);
        const before = await h.status();
        // What the game does when it takes the screen back: the script camera stops rendering, the writes go on.
        await native.call('RENDER_SCRIPT_CAMS', [false, false, 0, true, false, 0]);
        await sleep(400);
        const mid = await h.status();
        // To its end, not for a fixed time: the clock of a computer too busy for its frames falls behind.
        let end = await h.status();
        for (let i = 0; i < 80 && end.playback === 'playing'; i++) { await sleep(100); end = await h.status(); }
        const e = end.tracks[0].effect;
        log({ before: before.tracks[0].effect.held, mid: mid.problems, e, playback: end.playback, state: end.state });
        return before.tracks[0].effect.held === true && before.state === 'verified' &&
          mid.ok === false && mid.state === 'partial' && mid.problems.length > 0 &&
          end.playback === 'completed' && end.ok === false && end.state === 'partial' &&
          e.held === false && e.lostAtS > 0.3 && e.lostAtS < 1.2 && e.offForS > 0.8 && e.notRenderingSamples > 3 &&
          /not rendering|was not where/.test(end.problems.join(' '));
      } finally { await h.stop(); }`,
  },
  {
    name: 'cam.orbit builds a full turn and the presets put the camera where asked',
    in: ['sim'],
    changes: true,
    code: `
      const p = await me.pos();
      const heading = await me.heading();
      const ang = (x, y) => (Math.atan2(-(x - p[0]), y - p[1]) * 180 / Math.PI + 360) % 360;
      const dAng = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
      const at = async (h, t) => { await h.pause(); await h.seek(t); await sleep(40); return (await h.status()).camera.pos; };
      const results = {};
      let h = await cam.orbit(me, { seconds: 4, radius: 5, height: 2, degrees: 360 });
      try {
        const s0 = await at(h, 0), s1 = await at(h, 1), s2 = await at(h, 2), s4 = await at(h, 4);
        results.orbit = { keys: h.shot.keys, s0, s1, s2, s4, start: h.shot.startDeg };
        const r = q => Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!(h.shot.keys >= 24 && [s0, s1, s2, s4].every(q => Math.abs(r(q) - 5) < 0.1 && Math.abs(q[2] - p[2] - 2) < 0.05))) return log('orbit radius', results) && false;
        if (!(dAng(ang(s0[0], s0[1]), (heading + 180) % 360) < 1 && dAng(ang(s1[0], s1[1]), (heading + 270) % 360) < 2 &&
              dAng(ang(s2[0], s2[1]), heading % 360) < 2 && dAng(ang(s4[0], s4[1]), (heading + 180) % 360) < 1)) return log('orbit angles', results) && false;
      } finally { await h.stop(); }
      h = await cam.orbit(me, { seconds: 2, radius: 4, height: 1, degrees: 90, direction: 'cw', startDeg: 0 });
      try {
        const e = await at(h, 2);
        results.cw = e;
        if (dAng(ang(e[0], e[1]), 270) > 1) return log('cw', results) && false;
      } finally { await h.stop(); }
      h = await cam.push(me, { seconds: 2, from: 8, to: 3, height: 1.5, angleDeg: 0 });
      try {
        const a = await at(h, 0), b = await at(h, 2);
        const d = q => Math.hypot(q[0] - p[0], q[1] - p[1]);
        results.push = [a, b];
        if (!(Math.abs(d(a) - 8) < 0.05 && Math.abs(d(b) - 3) < 0.05 && dAng(ang(a[0], a[1]), heading) < 1)) return log('push', results) && false;
      } finally { await h.stop(); }
      h = await cam.flyover([p[0] - 10, p[1], p[2] + 5], [p[0] + 10, p[1], p[2] + 5], { lookAt: me, seconds: 2, arc: 3 });
      try {
        const a = await at(h, 0), m = await at(h, 1), b = await at(h, 2);
        results.flyover = [a, m, b];
        if (!(Math.abs(a[0] - p[0] + 10) < 0.05 && Math.abs(b[0] - p[0] - 10) < 0.05 && Math.abs(m[2] - p[2] - 8) < 0.1)) return log('flyover', results) && false;
      } finally { await h.stop(); }
      h = await cam.establish({ center: p, radius: 40 }, { seconds: 2, fov: 60, elevationDeg: 20, sky: 20, angleDeg: 90, drift: 0 });
      try {
        const a = await at(h, 1);
        const st = await h.status();
        results.establish = { a, shot: h.shot, rot: st.camera.rot };
        const dist = Math.hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]);
        if (!(Math.abs(dist - 84) < 1 && a[0] < p[0] - 70 && Math.abs(a[1] - p[1]) < 0.5 && a[2] > p[2] + 25)) return log('establish', results) && false;
      } finally { await h.stop(); }
      log(results);
      return true;`,
  },
  {
    name: 'timeline.probe finds a vehicle on the camera path and avoid lifts it clear',
    in: ['sim'],
    changes: true,
    code: `
      const p = await me.pos();
      const car = await spawn.vehicle('emerus', { at: [p[0], p[1] - 5, p[2]], inside: false, keepPrevious: true });
      try {
        const keys = [{ at: 0, pos: [-6, -5, 0.2] }, { at: 2, pos: [6, -5, 0.2] }];
        const pr = await timeline.probe({ duration: 2, tracks: [{ name: 'cam', kind: 'camera', follow: me, aim: me, keys }] });
        const h = await cam.orbit(me, { seconds: 2, radius: 5, height: 0.2, degrees: 360, startDeg: 90, avoid: 'lift' });
        let st;
        try { await sleep(200); st = await h.status(); } finally { await h.stop(); }
        log({ probe: pr.hits, pc: h.pathCheck });
        return pr.clear === false && pr.hits.some(x => x.kind === 'path' && x.what === 'vehicle' && x.fromS < 1.1 && x.toS > 0.9) &&
          h.pathCheck.firstHits.some(x => x.what === 'vehicle') && h.pathCheck.clear === true && h.pathCheck.adjustments.length >= 1 &&
          st.playback === 'playing';
      } finally { await car.delete(); }`,
  },
  {
    name: 'controller follows an entity, reads earlier tracks and measures frame cost',
    in: ['sim'],
    changes: true,
    code: `
      const p = await me.pos();
      const prop = await spawn.model('mint_am_junction_box', { at: [p[0] + 5, p[1], p[2]] });
      let h;
      try {
        h = await controller.start({
          duration: 10,
          inputs: { car: me },
          params: { dist: 6, height: 2 },
          tracks: [
            { kind: 'value', name: 'wave', value: 'sin(t) + car.speed * 0' },
            { kind: 'camera', name: 'chase', pos: ['car.x - dist*car.fx', 'car.y - dist*car.fy', 'car.z + height'], aim: me, fov: '50 + wave.value' },
            { kind: 'entity', name: 'propMove', entity: prop, pos: ['car.x + 5', 'car.y', 'car.z + 0.5*wave.value'], rot: [0, 0, '90*t'] },
            { kind: 'native', name: 'fade', call: ['SET_ENTITY_ALPHA', prop, '$value', false], value: '180 + 40*wave.value', restore: 255 }
          ],
          cues: [{ when: cond.near(me, p, 1), op: 'runtime.stats' }]
        });
        await sleep(800);
        const a = await h.status();
        await h.setParams({ dist: 8 });
        await sleep(120);
        const b = await h.status();
        log({ meanUs: Number(a.meanUs.toFixed(2)), peakUs: Number(a.peakUs.toFixed(2)), frames: a.frames, skipped: a.skipped, effects: a.tracks.map(t => [t.name, t.effect.measured, t.effect.held]) });
        const [x, y, z] = a.camera.pos;
        const [bx, by] = b.camera.pos;
        return a.frames > 2 && a.camera.rendering &&
          Math.abs(Math.hypot(x - p[0], y - p[1]) - 6) < 0.02 &&
          Math.abs(Math.hypot(bx - p[0], by - p[1]) - 8) < 0.02 &&
          Math.abs(z - p[2] - 2) < 0.02 &&
          Math.abs(a.camera.fov - 50 - Math.sin(a.seconds)) < 0.05 &&
          a.cues[0].count === 1 && a.meanUs < 500 &&
          a.tracks[1].effect.held === true && a.tracks[2].effect.held === true && a.tracks[3].effect.measured === false;
      } finally { if (h) await h.stop(); await prop.delete(); }`,
  },
  {
    name: 'timeline restores entity, rotation and native channels, loops then ends',
    in: ['sim'],
    changes: true,
    code: `
      const box = await spawn.model('mint_am_junction_box');
      let h;
      try {
        await box.setHeading(30);
        const [x, y, z] = await box.pos();
        const h0 = await box.heading();
        h = await timeline.start({
          duration: 0.25,
          loop: true,
          tracks: [
            { name: 'move', kind: 'entity', entity: box, pos: [x + 3, y, z], rot: [0, 0, 120] },
            { name: 'alpha', kind: 'native', call: ['SET_ENTITY_ALPHA', box, '$value', false], value: 125, restore: 255 },
            { name: 'scale', kind: 'native', call: ['_SET_OBJECT_SCALE', box, '$value'], value: 2.0, restore: 1.0 }
          ]
        });
        await sleep(450);
        const a = await h.status();
        const moved = await box.pos();
        const midHeading = await box.heading();
        const alpha = await box.$.GET_ENTITY_ALPHA();
        await h.loop(false);
        await sleep(400);
        const b = await h.status();
        const back = await box.pos();
        const backHeading = await box.heading();
        log(a.cycles, alpha, midHeading, backHeading, b.playback, b.tracks[0].restoredM, { meanUs: Number(b.meanUs.toFixed(2)), peakUs: Number(b.peakUs.toFixed(2)), frames: b.frames });
        return a.cycles >= 1 && Math.abs(moved[0] - x - 3) < 0.05 && Math.abs(midHeading - 120) < 1 &&
          alpha === 125 && b.playback === 'completed' &&
          Math.abs(back[0] - x) < 0.05 && Math.abs(backHeading - h0) < 1 &&
          b.tracks[0].restoredM < 0.05 &&
          await box.$.GET_ENTITY_ALPHA() === 255;
      } finally { if (h) await h.stop(); await box.delete(); }`,
  },
  {
    name: 'timeline bounds and vanished entity ends track cleanly',
    in: ['sim'],
    changes: true,
    code: `
      let rejected = false;
      try {
        await controller.start({ duration: 2, tracks: [{ kind: 'value', name: 'bad', value: '1+'.repeat(150) + '1' }] });
      } catch (e) { rejected = /256|exceeds|stack|too deeply/.test(e.message); }
      const box = await spawn.model('mint_am_junction_box');
      let h;
      try {
        const [x, y, z] = await box.pos();
        h = await controller.start({
          duration: 5,
          tracks: [
            { name: 'clock', kind: 'value', value: 't' },
            { name: 'vanish', kind: 'entity', entity: box, pos: [x, y, String(z) + ' + 0.1*t'] }
          ]
        });
        await sleep(100);
        await box.delete();
        await sleep(120);
        const s1 = await h.status();
        const tVanish1 = s1.tracks.find(t => t.name === 'vanish');
        const tClock1 = s1.tracks.find(t => t.name === 'clock');
        await sleep(120);
        const s2 = await h.status();
        const tVanish2 = s2.tracks.find(t => t.name === 'vanish');
        const tClock2 = s2.tracks.find(t => t.name === 'clock');
        log({ rejected, vanishFailed: tVanish1.failed, err: tVanish1.error, writes: [tVanish1.writes, tVanish2.writes], clockWrites: [tClock1.writes, tClock2.writes], problems: s2.problems });
        return rejected && tVanish1.failed === true && /disappeared/.test(tVanish1.error || '') &&
          tVanish2.writes === tVanish1.writes && tClock2.writes > tClock1.writes && s2.playback === 'playing' &&
          s2.ok === false && s2.problems.some(p => /vanish: stopped at/.test(p));
      } finally { if (h) await h.stop(); await box.delete().catch(() => {}); }`,
  },
  {
    // Every frame is judged by itself: the rendered camera of a trace row against where the path is at the playhead of the same
    // row. (Asked from outside, a position and a playhead one frame apart read as an error that grows with the frame's length.)
    name: 'camera smooth travel and native readback',
    in: ['game'],
    changes: true,
    code: `
      const [x, y, z] = await me.pos(), t = await cam.trace({ seconds: 30 });
      const h = await timeline.start({ duration: 4, tracks: [{ name: 'dolly', kind: 'camera', aim: me, keys: [{ pos: [x - 3, y - 6, z + 2] }, { at: 4, pos: [x + 3, y - 6, z + 2] }] }] });
      let end;
      try { for (let i = 0; i < 100 && (await h.status()).playback === 'playing'; i++) await sleep(100); } finally { end = await h.stop(); }
      const { rows, missed } = await t.stop(), shown = rows.filter(r => r.script && r.sent && r.s > 0);
      const off = (r, late = 0) => Math.hypot(r.pos[0] - (x - 3 + 1.5 * Math.min(4, r.s + late)), r.pos[1] - (y - 6), r.pos[2] - (z + 2));
      const worst = Math.max(...shown.map(r => off(r))), control = Math.min(...shown.filter(r => r.s < 3.8).map(r => off(r, 0.1))), back = shown.slice(1).filter((r, i) => r.pos[0] < shown[i].pos[0] - 0.001).length;
      const e = end.tracks[0].effect;
      log({ frames: shown.length, missed, worstErrorM: +worst.toFixed(4), tenthOfASecondOffM: +control.toFixed(3), back, skipped: end.skipped, meanUs: +end.meanUs.toFixed(1), effect: [e.held, e.worstM] });
      await expect('the camera was read in at least 40 frames of the four seconds', shown.length >= 40);
      await expect('in every one of them it was within 2 cm of the path at that moment, and never went back', worst < 0.02 && back === 0);
      await expect('control: against the path a tenth of a second later every frame is off by over 10 cm', control > 0.1);
      await expect('the timeline says the same', h.initial.state === 'verified' && e.held && e.worstM < 0.02);
      return true;`,
  },
  {
    // Settles whether a full 10 s preset orbit is read back as held all the way round, and that a sheet filmed with
    // it has every frame inside the shot (the trial's "freeze" was frames taken after the end).
    name: 'cam.orbit full 10 s turn, filmed',
    in: ['game'],
    changes: true,
    image: true,
    code: `
      const h = await cam.orbit(me, { seconds: 10, radius: 7, height: 2.2, sheet: 10, probe: true });
      const e = h.final.tracks[0].effect;
      log({ pathCheck: h.pathCheck, effect: e, frames: h.sheet.frames.map(f => [f.timelineS, f.where]), problems: h.final.problems });
      return h.initial.state === 'verified' && e.held && e.worstM < 0.35 && h.sheet.frames.every(f => f.where === 'during') &&
        h.final.endedBy === 'completed';`,
  },
  ...['sim', 'game'].map(where => ({
    name: 'attachment re-offset and jitter ' + where,
    in: [where],
    changes: true,
    code: `
      const car = await spawn.vehicle('emerus', { inside: false, keepPrevious: true });
      let box, h;
      try {
        await car.setHeading(0);
        const [x, y, z] = await car.pos();
        box = await spawn.model('mint_am_junction_box', { at: [x + 4, y, z] });
        await box.attachTo(car, { offset: [0, 0, 2] });
        // Time and place are read in one frame: asked for one after the other, a busy computer adds its own delay to the error.
        const t = await cam.trace({ seconds: 12, read: [['GET_ENTITY_COORDS', box, false], ['GET_ENTITY_COORDS', car, false]] });
        h = await controller.start({
          duration: 6,
          tracks: [{
            name: 'spinner',
            kind: 'attachment',
            entity: box,
            to: car,
            restore: { offset: [0, 0, 2], rot: [0, 0, 0] },
            offset: ['sin(t)', 0, 2],
            rot: [0, 0, '90*t']
          }]
        });
        for (let i = 0; i < 18; i++) {
          await sleep(95);
          if ((await h.status()).error || !(await box.attachments()).value.attached) return false;
        }
        const a = await h.stop(), rows = (await t.stop()).rows.filter(x => x.timeline && x.s > 0.1 && Array.isArray(x.read)), off = late => Math.max(...rows.map(x => Math.abs(x.read[0][0] - x.read[1][0] - Math.sin(x.s + late))));
        const worst = off(0), control = off(0.5);  // against the place half a second later it must be off
        await sleep(80);
        const restored = Math.abs((await box.pos())[0] - (await car.pos())[0]);
        log({ worstErrorM: Number(worst.toFixed(3)), halfASecondOffM: Number(control.toFixed(3)), rows: rows.length, restored: Number(restored.toFixed(3)), skipped: a.skipped, frames: a.frames, meanUs: Number(a.meanUs.toFixed(1)) });
        return rows.length > 5 && worst < 0.2 && control > 0.3 && restored < 0.1 && a.frames > 5;
      } finally { if (h) await h.stop(); if (box) await box.delete(); await car.delete(); }`,
  })),
  {
    name: 'rolled camera tracks a moving subject and reports missing FOV readback',
    in: ['sim'],
    changes: true,
    code: `
      const box = await spawn.model('mint_am_junction_box');
      try {
        const [x,y,z] = await box.pos();
        const a = (await cam.lookAt(box, { pos: [x,y-4,z], roll: 12, lookZOffset: 0 })).value;
        await native.call('SET_ENTITY_COORDS_NO_OFFSET', [box,[x+4,y,z],false,false,false,-1]);
        await sleep(100);
        const b = (await cam.status()).value;
        await native.call('SET_CAM_FOV', [a.camId,0]);
        const bad = await cam.status();
        log(a.rot,b.rot,b.target,bad.state,bad.value.fov);
        return b.poseRead && b.camId === a.camId && Math.abs(b.target[0]-x-4)<0.05 &&
          Math.abs(b.rot[2]+45)<0.5 && b.roll===12 && bad.state==='partial' &&
          !bad.value.poseRead && bad.value.fov===null;
      } finally { await cam.release(); await box.delete(); }`,
  },
  {
    name: 'timeline camera persists, settles, frames and releases',
    in: ['sim'],
    changes: true,
    code: `
      try {
        const a = (await cam.lookAt([0, 5, 10], { pos: [0, 0, 10] })).value;
        const b = (await cam.set({ pos: [1, 0, 10], rot: [0, 0, 0], fov: 48 })).value;
        const c = (await cam.set({ roll: 12 })).value;
        const front = (await cam.frame([1, 4, 10])).value;
        const back = (await cam.frame([1, -4, 10])).value;
        const d = (await cam.lookAt({ entity: me, bone: 'head' }, { roll: 0 })).value;
        if (!(a.rendering && a.waitedFrames >= 1 && b.reused && b.camId === a.camId &&
            b.pos[0] === 1 && b.fov === 48 && c.roll === 12 &&
            front.onScreen && !back.onScreen && front.occlusionChecked !== undefined &&
            d.framing.frameCoverage > 0 && d.ownedCamCount === 1)) return false;
      } finally { await cam.release(); }
      const after = (await cam.status()).value;
      return after.ownedCamCount === 0 && after.rendering === false;`,
  },
];
