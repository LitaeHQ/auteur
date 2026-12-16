// Static-shot editor. Project boxes at authored or replayed poses; never drive
// the game or infer visibility from geometry. All input is caller-supplied.
import { axesFromRotation, obbCorners, toLocal } from './spatial.mjs';

const tags = ['coverage', 'director', 'storyboard', 'shot list', 'cut', 'screen direction', 'continuity', 'cue', 'camera'];
const example = 'const e = coverage.edit({duration:2, boxes:{lead:{min:[-0.3,-0.3,0],max:[0.3,0.3,2]}}, views:[{pos:[0,-5,1], target:[0,0,1], fov:45}], beats:[{at:0, roles:["lead"], poses:[{lead:{pos:[0,0,0],rotDeg:[0,0,0]}}]}]}); ';
const imageLimit = 12; // capture.observe shares the script's image budget
export const api = [{
  name: 'coverage.edit', sig: 'coverage.edit({boxes, views, beats, duration?, rehearsal?, axis?, aspect?, margin?, cutCost?, requireClear?})',
  returns: '{state:"planned"|"blocked", executed:false, beats, cuts, evidence?, blocked?, semanticVerdict:null}',
  required: ['state','executed','beats','cuts'], tags,
  summary: 'Offline shot list over static views. Use named spatial.box results, cam.inspect(...,{planOnly:true}).views, and 1..12 beats {at, roles?, poses?, view?, join?, resetAxis?, minHeight?, height?, maxOverlap?}. Seconds from 0; optional anim.rehearse adds cue actors and duration. poses: array of continuity.frames(...).map(f=>f.poses) snapshots in that beat, otherwise use box frames. Preserve side of axis:[roleA,roleB] unless explicitly reset. Choose views globally, penalizing cuts and unknown clearance. Geometry, not visibility. See docs/coverage.md.',
  example: example + 'return e',
}, {
  name: 'coverage.samplePlan', sig: 'coverage.samplePlan(edit, {maxImages = 12, cueWindowMs = 200} = {})', tags,
  returns: '{state:"planned"|"blocked", minImages, maxImages, cueWindowMs, passes:[{index,windows:[{beat,view,cueAt,fromMs,beforeMs}]}], reason?, semanticVerdict:null}',
  required: ['state','minImages','maxImages','passes'],
  summary: 'Offline. Turn the original edit into disjoint capture windows and partition them into separately auditioned takes. Each cue window also covers its beat; a beat without cues needs one picture. maxImages is 1..12 per pass. Window offsets are milliseconds after playingMs; cue pictures must also arrive by fromMs + cueWindowMs. One new uninterrupted take per pass, not one take stitched together. See docs/coverage.md.',
  example: example + 'return coverage.samplePlan(e,{maxImages:6})',
}, {
  name: 'coverage.audit', sig: 'coverage.audit(edit, {clock, observation, cueWindowMs = 200, pass?})', tags,
  returns: '{state:"sampled"|"pass_sampled"|"inconclusive", source:"provided", scope:"whole"|"pass", evidence, beats, frames, semanticVerdict:null}',
  required: ['state','source','beats','frames'],
  summary: 'Offline. Compare the original edit against supplied capture.observe reports and {playingMs,endedMs} on one host clock. One uninterrupted 1x take. For more than 12 required images, audit each original coverage.samplePlan pass independently. That yields pass_sampled for that subset, never whole-take sampled. Flag stale, mistimed or mismatched readings. No visual or clock continuity verdict.',
  example: example + 'return coverage.audit(e,{clock:{playingMs:1000,endedMs:3000},observation:{state:"partial",frames:[]}})',
}, {
  name: 'coverage.cutWindows', sig: 'coverage.cutWindows(edit, {windowMs = 250, beat?} = {})', tags,
  returns: '{state:"planned"|"no_cuts", source:"provided", cuts, windowMs, semanticVerdict:null}',
  required: ['state','source','cuts','windowMs'],
  summary: 'Offline. Get before/after request and image windows around planned view changes, as milliseconds from playingMs. Optional beat is the zero-based beat a cut enters, to rehearse one cut on a dense edit. Use the original edit in this script. Does not drive the camera or promise a capture.',
  example: example + 'return coverage.cutWindows(e)',
}, {
  name: 'coverage.auditCuts', sig: 'coverage.auditCuts(edit, {clock, observation, windowMs = 250, beat?})', tags,
  returns: '{state:"sampled"|"inconclusive"|"no_cuts", source:"provided", scope:"whole"|"beat", cuts, windowMs, frames, semanticVerdict:null}',
  required: ['state','source','cuts','frames','windowMs'],
  summary: 'Offline. Check reported camera poses and fresh helper pictures just before and after each planned cut, or just the cut entering one beat. A matching picture within a beat is not enough. Each side must distinguish the two views and have different encoded image digests. One uninterrupted 1x take and at most 12 images, not stitched retakes. No claim of cut continuity, timing precision, visibility or cue execution.',
  example: example + 'return coverage.auditCuts(e,{clock:{playingMs:1000,endedMs:3000},observation:{state:"partial",frames:[]}})',
}];

const deg = 180 / Math.PI;
const xyz = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(n => Number.isFinite(n) && Math.abs(n) <= 1e7);
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
const between = (v,lo,hi) => Number.isFinite(v) && v >= lo && v <= hi;
const round = v => +v.toFixed(5);
const diff = (a,b) => a.map((n,k) => n-b[k]);
const distance = (a,b) => Math.hypot(...diff(a,b));
const degreeChord = 2 * Math.sin(Math.PI/360);
const close = (a,b) => distance(a.pos,b.pos) <= 0.05 && Math.abs(a.fov-b.fov) <= 0.5 &&
  distance(a.forward,b.forward) <= degreeChord && distance(a.right,b.right) <= degreeChord;

// Shared by the camera-source repair graph and the independent final
// coverage compiler, so a nearly identical camera cannot fake a cut.
export function coverageTransitionIssue(previous,camera,{sameView,previousSide,side,join,resetAxis=false}){
  if(!resetAxis&&previousSide!==side)return 'axis reversal';
  if(join==='hold'&&!sameView)return 'hold required';
  if(join==='cut'&&(sameView||close(previous,camera)))return 'distinct cut required';
  return null;
}

function projection(camera, corners) {
  // A cut must contain the entire box, so use UNCLIPPED extremes.
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of corners) {
    const [x,y,z] = toLocal(camera,p);
    if (y < 0.05) return null;
    const u = 0.5 + x / (2 * y * camera.tx), v = 0.5 - z / (2 * y * camera.ty);
    left = Math.min(left,u); top = Math.min(top,v);
    right = Math.max(right,u); bottom = Math.max(bottom,v);
  }
  return { left, top, right, bottom, height:bottom-top, area:(right-left)*(bottom-top) };
}

function evaluate(camera, beat, margin, requireClear) {
  if (camera.clear === false) return { reject:'blocked clearance' };
  if (requireClear && camera.clear !== true) return { reject:'unknown clearance' };
  let side = null, edge = 1, smallest = 1, overlap = 0, error = 0;
  for (const [sample,{ cast, line }] of beat.samples.entries()) {
    if (line) {
      const [a,b] = line, [x,y] = diff(b,a), [u,v] = diff(camera.pos,a);
      const cross = x*v-y*u;
      if (Math.abs(cross) <= 0.05*Math.hypot(x,y)) return { reject:'ambiguous axis', sample };
      if (side && side !== Math.sign(cross)) return { reject:'axis flips within beat', sample };
      side = Math.sign(cross);
    }
    const seen = [];
    for (const { role,corners } of cast) {
      const r = projection(camera,corners);
      if (!r || r.area <= 0) return { reject:'behind or at lens', role, sample };
      edge = Math.min(edge,r.left,r.top,1-r.right,1-r.bottom);
      if (edge < margin) return { reject:'outside safe frame', role, sample };
      if (r.height < beat.minHeight) return { reject:'too small', role, sample };
      for (const p of seen) {
        const w = Math.max(0, Math.min(p.right,r.right)-Math.max(p.left,r.left));
        const h = Math.max(0, Math.min(p.bottom,r.bottom)-Math.max(p.top,r.top));
        overlap = Math.max(overlap,Math.min(1,w*h/Math.min(p.area,r.area)));
        if (overlap > beat.maxOverlap) return { reject:'screen overlap', role, other:p.role, sample };
      }
      seen.push({ ...r, role });
      smallest = Math.min(smallest,r.height);
      error += Math.abs(beat.height-r.height);
    }
  }
  return { side, edge:round(edge), minHeight:round(smallest), overlap:round(overlap),
    cost:error/(beat.roles.length*beat.samples.length) + overlap/4 };
}

// A cue already requires a picture inside its own beat. Only add an extra
// requirement for beats without cues. Windows never overlap, even at cuts.
function evidenceWindows(beats) {
  return beats.flatMap((b,beat) => (b.cues.length ? b.cues : [null]).map((cueAt,k) => ({
    beat, view:b.view, cueAt, fromMs:1000*(cueAt ?? b.at), beforeMs:1000*(b.cues[k+1] ?? b.end)
  })));
}

function inWindow(f, w, start, cueWindowMs) {
  const first = start+w.fromMs;
  return f.requestedMs >= first && f.clockMs < start+w.beforeMs &&
    (w.cueAt === null || f.clockMs <= first+cueWindowMs);
}

export function install({ GtaError }) {
  const plans = new WeakMap();
  const scopes = new WeakMap();
  function need(ok,why) { if (!ok) throw new GtaError('coverage: ' + why); }
  function options(o,keys) {
    need(object(o),'expected an object');
    for (const k of Object.keys(o)) need(keys.includes(k),'unknown key: ' + k);
  }
  const list = (a,min,max,name) => {
    need(Array.isArray(a) && between(a.length,min,max), name + ' needs ' + min + '..' + max + ' entries');
    return Array.from(a);
  };

  function edit(input) {
    options(input,['boxes','views','beats','duration','rehearsal','axis','aspect','margin','cutCost','requireClear']);
    const { boxes,views,beats,rehearsal, duration = rehearsal?.duration, axis, aspect = 16/9,
      margin = 0.05, cutCost = 0.15, requireClear = false } = input;
    need(between(duration,0.001,600) && between(aspect,0.25,4) && between(margin,0,0.45) &&
      between(cutCost,0,10) && typeof requireClear === 'boolean','check duration, aspect, margin, cutCost and requireClear');
    need(object(boxes),'give named boxes');
    const role = name => {
      need(typeof name === 'string' && /^[a-zA-Z][\w-]{0,31}$/.test(name) && !Object.hasOwn(Object.prototype,name) &&
        Object.hasOwn(boxes,name),'unknown or invalid role: ' + String(name));
      return name;
    };
    for (const name of list(Object.keys(boxes),1,12,'boxes')) {
      const b = boxes[role(name)];
      need(xyz(b?.min) && xyz(b.max) && b.min.every((x,k) => x < b.max[k]),name + ' needs local min/max');
    }
    if (axis !== undefined) need(new Set(list(axis,2,2,'axis').map(role)).size === 2,'give two distinct axis roles');
    const cameras = list(views,1,12,'views').map((v,index) => {
      need(xyz(v?.pos) && xyz(v.target) && between(v.fov,10,130),'view needs pos, target, fov');
      const [x,y,z] = diff(v.target,v.pos), d = Math.hypot(x,y);
      need(d > 1e-6 && (v.roll === undefined || v.roll === 0) && v.rot === undefined && v.rollDeg === undefined,
        'supply a nonvertical zero-roll look-at view');
      const clear = v.clearance?.clear ?? null;
      need((v.clearance === undefined || object(v.clearance) && Object.hasOwn(v.clearance,'clear')) &&
        (clear === null || typeof clear === 'boolean'),'invalid view clearance');
      const ty = Math.tan(v.fov/(2*deg));
      return { index, pos:[...v.pos], fov:v.fov, ty, tx:ty*aspect, clear,
        ...axesFromRotation([deg*Math.atan2(z,d),0,deg*Math.atan2(-x,y)]) };
    });
    let last = -1;
    const batches = [];
    if (rehearsal !== undefined) {
      need(rehearsal?.state === 'planned' && duration === rehearsal.duration,'use a matching anim.rehearse result');
      for (const b of list(rehearsal.batches,1,24,'rehearsal batches')) {
        need(between(b?.at,0,duration) && b.at > last && b.at < duration,'invalid cue order or time');
        const actors = [];
        for (const c of list(b.cues,1,24,'cues')) {
          need(c?.at === b.at && ['clip','scenario','checkClip','checkScenario','run','checkCamera'].includes(c.kind),'invalid rehearsal cue');
          if ((c.kind !== 'run' && c.kind !== 'checkCamera') || c.actor !== undefined) actors.push(role(c.actor));
        }
        batches.push({ at:b.at, actors });
        last = b.at;
      }
    }

    let total = 0;
    const schedule = list(beats,1,12,'beats').map((b,i) => {
      options(b,['at','roles','poses','view','join','resetAxis','minHeight','height','maxOverlap','eligibleViews']);
      const { at, roles = [], view, eligibleViews, join = 'free', resetAxis = false, minHeight = 0, height = 0.6, maxOverlap = 1 } = b;
      const end = i+1 === beats.length ? duration : beats[i+1]?.at;
      need(between(at,0,duration) && (i || at === 0) && between(end,at,duration) && end > at,'start at zero, strictly increasing beat times before duration');
      need((view === undefined || Number.isInteger(view) && between(view,0,cameras.length-1)) &&
        ['free','cut','hold'].includes(join) && (i || join === 'free') &&
        typeof resetAxis === 'boolean' && (!resetAxis || axis && i),'invalid view, join or axis reset');
      const eligibility=eligibleViews===undefined?null:list(eligibleViews,1,cameras.length,'eligibleViews');
      need(!eligibility||new Set(eligibility).size===eligibility.length&&eligibility.every(k=>Number.isInteger(k)&&between(k,0,cameras.length-1)),
        'eligibleViews must be distinct camera indexes');
      need([minHeight,height,maxOverlap].every(n => between(n,0,1)),'heights and maxOverlap must be fractions');
      const cues = batches.filter(t => t.at >= at && t.at < end);
      const names = [...new Set([...list(roles,0,6,'roles').map(role), ...cues.flatMap(t => t.actors)])];
      need(between(names.length,1,6),'each beat needs 1..6 roles including cue actors');
      const snapshots = b.poses === undefined ? [null] : list(b.poses,1,120,'poses');
      total += snapshots.length;
      need(total <= 120,'at most 120 snapshots per edit');
      const samples = snapshots.map(poses => {
        need(b.poses === undefined || object(poses),'expected poses by role');
        const frames = new Map();
        for (const name of new Set([...names,...(axis ?? [])])) {
          const p = poses ? poses[name] : boxes[name].frame;
          const rotation = poses ? p?.rotDeg : p?.rot;
          need((!poses || Object.hasOwn(poses,name)) && xyz(p?.pos) && xyz(rotation),'missing or invalid pose of ' + name);
          frames.set(name, { pos:p.pos, ...axesFromRotation(rotation) });
        }
        return { line:axis?.map(name => frames.get(name).pos),
          cast:names.map(role => ({ role,corners:obbCorners(frames.get(role),boxes[role].min,boxes[role].max) })) };
      });
      return { at,end,roles:names,cues:cues.map(t => t.at),samples,view,eligibility,join,resetAxis,minHeight,height,maxOverlap };
    });

    // Every future cost/constraint depends only on the last camera, whose
    // side is fixed by that beat's geometry. Keep its best complete prefix.
    const result = { state:'planned', executed:false, semanticVerdict:null, beats:[], cuts:[],
      limits:'Supplied box geometry only. Clearance may be stale or unknown. Check actual shots, motion between samples, occlusion and action separately.' };
    let paths = [{ score:0, shots:[] }];
    for (const [i,b] of schedule.entries()) {
      const next = [], failures = [];
      for (const camera of cameras) {
        const view = camera.index;
        if (b.view !== undefined && view !== b.view) continue;
        if (b.eligibility&&!b.eligibility.includes(view)){failures.push({view,reject:'candidate excluded by authored coverage gate'});continue;}
        const { cost, ...fit } = evaluate(camera,b,margin,requireClear);
        if (fit.reject) { failures.push({ view,...fit }); continue; }
        let best;
        const reasons = new Set();
        for (const p of paths) {
          const prev = p.shots.at(-1), cut = !!prev && prev.view !== view;
          const rejection=prev?coverageTransitionIssue(cameras[prev.view],camera,{
            sameView:!cut,previousSide:prev.side,side:fit.side,join:b.join,resetAxis:b.resetAxis}):null;
          if(rejection){reasons.add(rejection);continue;}
          const score = p.score + cost + (camera.clear === null ? 0.25 : 0) + (cut ? cutCost : 0);
          if (!best || score < best.score) best = { score, shots:[...p.shots, {
            at:b.at, end:b.end, view, cut, roles:b.roles, cues:b.cues, samples:b.samples.length, clearance:camera.clear, ...fit }] };
        }
        if (best) next.push(best);
        else failures.push({ view, reject:[...reasons].join(' / ') });
      }
      if (!next.length) return { ...result,state:'blocked',blocked:{ beat:i, at:b.at, roles:b.roles, failures } };
      paths = next;
    }
    result.beats = paths.sort((a,b) => a.score-b.score)[0].shots;
    result.cuts = result.beats.filter(b => b.cut).map(b => b.at);
    const windows = evidenceWindows(result.beats);
    result.evidence = { minImages:windows.length, maxImages:imageLimit, needsPasses:windows.length > imageLimit };
    plans.set(result, { aspect,duration,cameras,beats:structuredClone(result.beats),windows });
    return result;
  }

  function samplePlan(edit, input = {}) {
    options(input,['maxImages','cueWindowMs']);
    const plan = plans.get(edit);
    need(plan,'use the original planned edit in this script');
    const { maxImages = imageLimit, cueWindowMs = 200 } = input;
    need(Number.isInteger(maxImages) && between(maxImages,1,imageLimit),'maxImages needs an integer from 1 to 12');
    need(between(cueWindowMs,0,2000),'cueWindowMs needs 0..2000');
    const { windows } = plan;
    const result = { state:'planned',minImages:windows.length,maxImages,cueWindowMs,passes:[],semanticVerdict:null,
      limits:'Planning only. A window is not a capture guarantee. Each pass samples one separate take; do not combine clocks or claim one continuous result.' };
    if (cueWindowMs === 0 && windows.some(w => w.cueAt !== null))
      return { ...result,state:'blocked',reason:'a fresh picture cannot start and arrive within a zero-length cue window' };
    const total = Math.ceil(windows.length/maxImages);
    for (let index=0; index<total; index++) {
      const selected = windows.slice(index*maxImages,(index+1)*maxImages);
      const pass = { index,windows:structuredClone(selected) };
      scopes.set(pass,{ edit,index,total,maxImages,cueWindowMs,windows:selected });
      result.passes.push(pass);
    }
    return result;
  }

  function transitionWindows(plan, {windowMs = 250, beat}) {
    need(Number.isInteger(windowMs) && between(windowMs,20,2000),'windowMs needs an integer from 20 to 2000');
    need(beat === undefined || (Number.isInteger(beat) && plan.beats[beat]?.cut === true),
      'beat must be the zero-based beat a cut enters');
    const cuts = plan.beats.flatMap((next,i) => {
      if (!next.cut || beat !== undefined && i !== beat) return [];
      const prev = plan.beats[i-1], atMs = next.at*1000;
      return [{ beat:i, atMs, beforeView:prev.view, afterView:next.view,
        before:{fromMs:Math.max(prev.at*1000,atMs-windowMs), beforeMs:atMs},
        after:{fromMs:atMs, beforeMs:Math.min(next.end*1000,atMs+windowMs)},
        distinguishable:!close(plan.cameras[prev.view],plan.cameras[next.view]) }];
    });
    return {windowMs,scope:beat === undefined ? 'whole' : 'beat',cuts,source:'provided',semanticVerdict:null};
  }

  function cutWindows(edit, input={}) {
    options(input,['windowMs','beat']);
    const plan = plans.get(edit);
    need(plan,'use the original planned edit in this script');
    const out = transitionWindows(plan,input);
    return {...out,state:out.cuts.length ? 'planned' : 'no_cuts'};
  }

  function cutWitness(cut, plan, matchedFrames) {
    if (!cut.distinguishable) return {...cut,state:'indistinguishable-views',old:null,new:null};
    const candidates = (beat,window,other) => {
      const inWindow = matchedFrames.filter(f=>f.beat === beat &&
        f.requestMs >= window.fromMs && f.atMs < window.beforeMs);
      const missingDigest = inWindow.filter(f=>!f.digest).map(f=>f.image);
      const ambiguousPose = inWindow.filter(f=>close(plan.cameras[other],f.camera)).map(f=>f.image);
      return {usable:inWindow.filter(f=>f.digest && !ambiguousPose.includes(f.image)),missingDigest,ambiguousPose};
    };
    // Try closest-to-cut pairs first; if their supplied image bytes match,
    // a less close independent pair within the same windows is still useful.
    const {usable:old,...beforeExcluded} = candidates(cut.beat-1,cut.before,cut.afterView);
    old.reverse();
    const {usable:next,...afterExcluded} = candidates(cut.beat,cut.after,cut.beforeView);
    const copy = f => f ? {image:f.image,requestMs:round(f.requestMs),frameMs:round(f.atMs)} : null;
    for (const a of old) for (const b of next) if (a.digest !== b.digest)
      return {...cut,state:'sampled',old:copy(a),new:copy(b),frameGapMs:round(b.atMs-a.atMs)};
    return {...cut,state:old.length && next.length ? 'reused-picture' : 'missing-witness',
      old:copy(old[0]),new:copy(next[0]),excluded:{before:beforeExcluded,after:afterExcluded}};
  }

  // Reports can be copied, edited or invented. Compare them to the *original*
  // plan and keep their origin explicit, regardless of how well they match.
  function auditCore(edit, input, checkCuts) {
    options(input,checkCuts ? ['clock','observation','windowMs','beat'] : ['clock','observation','cueWindowMs','pass']);
    const plan = plans.get(edit);
    need(plan,'use the original planned edit in this script');
    const { clock,observation,pass } = input;
    const cutPlan = checkCuts ? transitionWindows(plan,input) : null;
    const scoped = scopes.get(pass);
    need(pass === undefined || scoped?.edit === edit,'use an original samplePlan pass for this edit');
    need(!scoped || input.cueWindowMs === undefined || input.cueWindowMs === scoped.cueWindowMs,'use the cueWindowMs set by this pass');
    const cueWindowMs = scoped?.cueWindowMs ?? input.cueWindowMs ?? 200;
    need(input.cueWindowMs === undefined || between(input.cueWindowMs,0,2000),'give cueWindowMs of 0..2000');
    const wanted = scoped?.windows ?? plan.windows, maxImages = scoped?.maxImages ?? imageLimit;
    const { playingMs:start, endedMs:end } = clock ?? {};
    need(between(start,0,1e12) && between(end,start,1e12) && end > start &&
      between(cueWindowMs,0,2000),'give playingMs, endedMs on one host clock and a cueWindowMs of 0..2000');
    const reports = Array.isArray(observation) ? list(observation,1,imageLimit,'observations') : [observation];
    const frames = [], matched = new Map(), cutFrames = [];
    let last, reference, complete = end-start >= plan.duration*1000;
    for (const r of reports) {
      const rows = list(r?.frames,0,4,'capture.observe frames');
      need(frames.length + rows.length <= maxImages,'at most ' + maxImages + ' images for this audit');
      if (r.state !== 'captured' || !rows.length || r.attached !== rows.length || r.requested !== rows.length || r.stopped)
        complete = false;
      for (const f of rows) {
        const { image,index,clockMs,requestedMs,receivedMs,sourceWidth:w,sourceHeight:h,window,camera:c } = f ?? {};
        const time = Number.isFinite(clockMs) ? clockMs-start : null;
        const i = Number.isFinite(clockMs) && clockMs < end
          ? plan.beats.findIndex(b => clockMs >= start+1000*b.at && clockMs < start+1000*b.end) : -1;
        const row = { image:Number.isSafeInteger(image) ? image : null, beat:i < 0 ? null : i, atMs:time === null ? null : round(time) };
        frames.push(row);

        const valid = r.via === 'helper' && Number.isSafeInteger(r.process?.pid) && r.process.pid > 0 &&
          [image,index,w,h].every(n => Number.isSafeInteger(n) && n > 0) &&
          f.fresh === true && !f.repeated && Array.isArray(f.issues) && !f.issues.length && !f.delta?.skipped &&
          f.crop === 'client' && window?.hwnd && window.minimized === false &&
          between(clockMs,0,1e12) && between(requestedMs,0,clockMs) && requestedMs < clockMs &&
          between(receivedMs,clockMs-0.1,1e12) && between(r.settings?.maxAgeMs,1,2000) &&
          between(f.ageMs,0,r.settings.maxAgeMs) && f.ageMs <= receivedMs-clockMs+0.2 &&
          clockMs-requestedMs <= r.settings.maxAgeMs &&
          receivedMs-clockMs <= r.settings.maxAgeMs;
        if (!valid) { row.issue = 'unreliable frame'; continue; }
        const identity = [r.process.pid,r.process.build,window.hwnd,w,h];
        reference ??= identity;
        if (identity.some((x,k) => x !== reference[k]) || Math.abs(w/h-plan.aspect) > 0.001) {
          row.issue = 'window, process or aspect changed'; continue;
        }
        if (last && (image <= last.image || index <= last.index || clockMs <= last.clockMs || requestedMs < last.receivedMs)) {
          row.issue = 'reused or unordered frame'; continue;
        }
        last = f;
        if (i < 0) { row.issue = 'outside take'; continue; }
        if (requestedMs < start+plan.beats[i].at*1000) { row.issue = 'request spans beat boundary'; continue; }
        if (c?.status !== 'verified' || c.rendering !== true || c.exists !== true ||
            !Number.isSafeInteger(c.camId) || c.camId < 0 || !xyz(c.pos) || !xyz(c.rot) || !between(c.fov,1,179)) {
          row.issue = 'scripted camera unknown'; continue;
        }
        const expected = plan.cameras[plan.beats[i].view], actual = { pos:c.pos, fov:c.fov, ...axesFromRotation(c.rot) };
        if (!close(expected,actual)) {
          row.issue = 'camera mismatch';
          const angle = axis => round(2*deg*Math.asin(Math.min(1,distance(expected[axis],actual[axis])/2)));
          row.error = { positionM:round(distance(expected.pos,c.pos)), forwardDeg:angle('forward'), rightDeg:angle('right'),
            fovDeg:round(Math.abs(expected.fov-c.fov)) };
          continue;
        }
        if (checkCuts) {
          const digest = typeof f.sha256 === 'string' && /^[\da-f]{64}$/i.test(f.sha256) ? f.sha256.toLowerCase() : null;
          cutFrames.push({beat:i,image,requestMs:requestedMs-start,atMs:clockMs-start,digest,camera:actual});
          continue;
        }
        const requirement = wanted.find(win => win.beat === i && inWindow(f,win,start,cueWindowMs));
        if (requirement && !matched.has(requirement)) matched.set(requirement,image);
        else if (!requirement && scoped) row.issue = 'outside this pass\'s evidence windows';
      }
    }
    if (checkCuts) {
      const cuts = cutPlan.cuts.map(c=>cutWitness(c,plan,cutFrames));
      const sampled = complete && frames.every(r=>!r.issue) && cuts.every(c=>c.state === 'sampled');
      return {...cutPlan, cuts, frames, complete,
        state:!cuts.length ? 'no_cuts' : sampled ? 'sampled' : 'inconclusive',
        continuity:'not_assessed',
        limits:'Supplied helper metadata only. Camera reads precede pixels. This does not time the actual cut, prove continuous coverage, execute cues or verify visible action.'};
    }
    const beats = plan.beats.flatMap((b,i) => {
      const target = wanted.filter(w => w.beat === i);
      if (!target.length) return [];
      const images = frames.filter(r => r.beat === i && !r.issue).map(r => r.image);
      const cues = target.filter(w => w.cueAt !== null).map(w => ({ at:w.cueAt,image:matched.get(w) ?? null }));
      return [{ ...(scoped && { beat:i }),view:b.view,images,cues }];
    });
    const sampled = complete && matched.size === wanted.length && frames.every(r => !r.issue);
    const reason = wanted.length > maxImages ? 'attachment budget: use coverage.samplePlan and audit passes separately'
      : cueWindowMs === 0 && wanted.some(w => w.cueAt !== null) ? 'empty cue window' : null;
    return { state:sampled ? scoped ? 'pass_sampled' : 'sampled' : 'inconclusive',
      scope:scoped ? 'pass' : 'whole', ...(scoped && { passIndex:scoped.index,passCount:scoped.total }),
      source:'provided', semanticVerdict:null, complete, beats, frames,
      evidence:{ minImages:wanted.length,matchedWindows:matched.size,maxImages }, continuity:'not_assessed',
      ...(reason && { reason }),
      limits:'Assumes a shared host clock, uninterrupted 1x take and accurate reports. Camera reads precede pixels. Passes do not prove one continuous take. No proof of cue execution, cast positions or visible action.' };
  }

  const audit = (edit,input) => auditCore(edit,input,false);
  const auditCuts = (edit,input) => auditCore(edit,input,true);
  return { globals:{ coverage:{ edit,samplePlan,audit,cutWindows,auditCuts } } };
}

export const checks = [{
  name:'coverage.edit and coverage.audit keep a missing camera observation inconclusive',
  code:example + 'const a = coverage.audit(e,{clock:{playingMs:1000,endedMs:3000},observation:{state:"partial",frames:[]}}); return e.state === "planned" && a.state === "inconclusive" && a.semanticVerdict === null',
}];
