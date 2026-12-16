// What lies between a proposed lens and different parts of a subject's
// projected box? Never acquire a camera or infer visibility from collision.
import { axesFromRotation, boxSubject, modelScreenFootprint, obbCorners, toLocal } from './spatial.mjs';

export const api = [{
  name: 'sightlines.compare',
  sig: 'await sightlines.compare(subject, views, { through, aspect = 16/9 } = {})',
  returns: '{ state:"planned"|"sampled"|"partial", source, reviewOrder, views, rays, semanticVerdict:null }',
  required: ['state','source','reviewOrder','views','rays','semanticVerdict'],
  tags: ['sightline','occlusion','obstruction','foreground','through glass','window','raycast','framing','camera','view'],
  summary: 'Read only. Compare 1..8 stationary look-at views (pos, target, vertical fov; or cam.inspect planOnly views). Supply a spatial.box snapshot for offline projection, or an entity (optionally {entity,scale}) for five collision samples across each projected silhouette. Optional through: another box or entity respectively; look for that foreground layer, then probe again ignoring only it. reviewOrder indexes candidates for footage, not safe moves or proof of visibility, transparency or identity. See docs/sightlines.md.',
  example: 'const frame = y => ({pos:[0,y,0],rot:[0,0,0]}); const b = {min:[-1,-1,-1],max:[1,1,1],frame:frame(8)}; return await sightlines.compare(b,[{pos:[0,0,0],target:[0,8,0],fov:50}],{through:{...b,frame:frame(4)}})',
}];

const deg = 180/Math.PI;
const xyz = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(n => Number.isFinite(n) && Math.abs(n) <= 1e5);
const round = n => +n.toFixed(6);
const diff = (a,b) => a.map((n,k) => n-b[k]);
const dist = (a,b) => Math.hypot(...diff(a,b));
const along = (o,d,t) => o.map((n,i) => n+d[i]*t);
const key = h => typeof h === 'string' && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h)
  ? h.split(':').map(n => BigInt(n).toString(16)).join(':') : null;
const stamp = h => JSON.stringify([h?.instance,h?.pid,h?.game_build,!!h?.simulator]);

// A world-space unit ray intersects the rotated box on [enter,exit]
// metres from its origin. Keep negative depths to detect a lens inside.
function slab(box, origin, direction) {
  const pos = toLocal(box.frame,origin);
  const dir = toLocal({...box.frame,pos:[0,0,0]},direction);
  let enter = -Infinity, exit = Infinity;
  for (let k=0;k<3;k++) {
    const a = box.min[k]-pos[k], b = box.max[k]-pos[k];
    if (Math.abs(dir[k]) < 1e-10) {
      if (a > 0 || b < 0) return null;
      continue;
    }
    enter = Math.max(enter,Math.min(a/dir[k],b/dir[k]));
    exit = Math.min(exit,Math.max(a/dir[k],b/dir[k]));
    if (enter > exit) return null;
  }
  return exit < 0 ? null : {enter,exit};
}

// Horizontal and vertical chords through an interior point. Even the
// corners of a perfectly tight screen rectangle can miss a rotated box.
function cross(polygon) {
  const mid = [0,1].map(k => polygon.reduce((sum,p) => sum+p[k],0)/polygon.length);
  const points = [mid];
  for (const k of [0,1]) {
    const j = 1-k, ends = [];
    let a = polygon.at(-1);
    for (const b of polygon) {
      if ((a[j] < mid[j]) !== (b[j] < mid[j]))
        ends.push(a[k]+(b[k]-a[k])*(mid[j]-a[j])/(b[j]-a[j]));
      a = b;
    }
    for (const x of [Math.min(...ends),Math.max(...ends)]) {
      const p = [...mid];
      p[k] += 0.75*(x-mid[k]);
      points.push(p);
    }
  }
  return points;
}

function layer(interval, depth) {
  if (!interval) return 'miss';
  if (interval.enter <= 0.05) return 'at-lens';
  if (interval.exit < depth-0.03) return 'ahead';
  return interval.enter > depth ? 'deeper' : 'overlap';
}

function project(camera, subject, foreground) {
  const {index,pos,clearance,tx,ty} = camera;
  const fp = modelScreenFootprint(subject.corners,pos,camera);
  const row = { index, clearance, frame:'outside', screenBox:fp?.screenBox.map(round) ?? null,
    silhouetteCoverage:fp ? round(fp.silhouetteCoverage) : 0, samples:[] };
  if (!fp) return row;
  const points = subject.corners.map(p => toLocal(camera,p));
  if (points.some(([,y]) => y <= 0.05)) return {...row,frame:'near-plane'};
  row.frame = points.every(([x,y,z]) => Math.abs(x) <= y*tx && Math.abs(z) <= y*ty) ? 'inside' : 'clipped';
  for (const uv of cross(fp.polygon)) {
    const [u,v] = uv;
    const d = camera.forward.map((n,i) => n+(2*u-1)*tx*camera.right[i]+(1-2*v)*ty*camera.up[i]);
    const length = Math.hypot(...d), direction = d.map(n => n/length);
    const depth = slab(subject,pos,direction)?.enter;
    const sample = { uv:uv.map(round), result:'not-probed' };
    row.samples.push(sample);
    if (!(depth > 0.05 && depth < 2999)) {
      Object.assign(sample,{result:'unknown',why:'depth'});
      continue;
    }
    const interval = foreground && slab(foreground,pos,direction);
    if (foreground) sample.layer = layer(interval,depth);
    sample.depthM = round(depth);
    // Stop just before the front of the box. On a differential probe
    // we have only one ignore slot, so the subject is no longer ignored.
    sample.line = {from:pos,to:along(pos,direction,depth-0.03),direction,length:depth-0.03,interval};
  }
  // Rays arrive as floats. A distant sliver may collapse to one physical
  // segment; never count repeated endpoints as independent witnesses.
  if (new Set(row.samples.map(p => String(p.uv))).size < 5 ||
      new Set(row.samples.map(p => String(p.line?.to.map(Math.fround)))).size < 5) {
    for (const p of row.samples) {
      delete p.line;
      Object.assign(p,{result:'unknown',why:'precision'});
    }
  }
  return row;
}

// Require the verified ray envelope; a missing/partial reply is not a
// miss. The addon rounds positions and distances to centimetres.
function readRay(r,line,ignore,subject) {
  const h = r?.value;
  if (r?.ok !== true || r.state !== 'verified' || h?.flags !== 95 || !Number.isFinite(h.lengthM) ||
      Math.abs(h.lengthM-line.length) > 0.025 || typeof h.hit !== 'boolean') return {why:'incomplete-ray'};
  if (h.collisionLoaded !== true) return {why:'unloaded'};
  if (!h.hit) return h.pos != null || h.distanceM != null || h.entity != null || r.warnings?.length ?
    {why:'inconsistent-miss'} : {miss:true};
  const m = h.distanceM, id = key(h.entity);
  if (!xyz(h.pos) || !(Number.isFinite(m) && m > 0 && m <= line.length+0.02) ||
      dist(h.pos,along(line.from,line.direction,m)) > 0.025) return {why:'invalid-hit'};
  if (h.entity != null && (!id || id === '0:0' || id === ignore || id === subject)) return {why:'invalid-entity'};
  return {by:h.entity ?? null,hitM:round(m)};
}

export function install({ E,s,globals,req,Entity,handleOf,GtaError }) {
  function need(ok,message) { if (!ok) throw new GtaError('sightlines.compare: '+message); }
  function box(b,live) {
    need(xyz(b?.frame?.pos) && xyz(b.frame.rot) && xyz(b.min) && xyz(b.max) &&
      b.min.every((x,k) => x < b.max[k]),'use spatial.box bounds with frame.pos and frame.rot (degrees)');
    if (live) need(typeof b.model === 'string' && /^0x[\da-f]{1,8}$/i.test(b.model) &&
      parseInt(b.model,16) !== 0,'invalid model readback');
    const frame = {pos:[...b.frame.pos],...axesFromRotation(b.frame.rot)};
    return {frame,min:[...b.min],max:[...b.max],model:b.model,corners:obbCorners(frame,b.min,b.max)};
  }
  async function compare(subject, views, opts = {}) {
    need(opts && typeof opts === 'object' && !Array.isArray(opts) &&
      Object.keys(opts).every(k => ['through','aspect'].includes(k)),'options are through and aspect');
    const {through,aspect=16/9} = opts;
    need(Number.isFinite(aspect) && aspect >= 0.25 && aspect <= 4,'aspect must be 0.25..4');
    need(Array.isArray(views) && views.length && views.length <= 8,'give 1..8 views');
    const cameras = Array.from(views,(v,index) => {
      need(xyz(v?.pos) && xyz(v.target) && Number.isFinite(v.fov) && v.fov >= 10 && v.fov <= 130 &&
        !['rot','rotDeg','rollDeg'].some(k => k in v) && (v.roll === undefined || v.roll === 0),
        'use pos, target, fov (10..130 degrees), no roll');
      const [x,y,z] = diff(v.target,v.pos), d = Math.hypot(x,y);
      need(d > 1e-6,'use a non-vertical look-at view');
      const ty = Math.tan(v.fov/(2*deg)), tx = ty*aspect;
      need(v.clearance === undefined || v.clearance?.clear === null || typeof v.clearance?.clear === 'boolean',
        'invalid clearance');
      return { index,pos:[...v.pos],tx,ty,hfov:2*deg*Math.atan(tx),vfov:v.fov,
        clearance:v.clearance?.clear ?? null, approach:v.clearance?.line === 'approach' && key(v.clearance.by),
        ...axesFromRotation([deg*Math.atan2(z,d),0,deg*Math.atan2(-x,y)]) };
    });
    const inputs = through === undefined ? [subject] : [subject,through];
    // A snapshot from spatial.box may itself carry an entity: do not
    // turn it into a request to read the game again.
    const live = subject instanceof Entity || (!subject?.frame && subject?.entity instanceof Entity);
    const report = {state:live?'sampled':'planned',source:live?(s.h?.simulator?'simulator':'game'):'supplied',
      semanticVerdict:null,reviewOrder:[],rays:0,views:[],
      limits:'Box samples only. No lens clearance, rendered visibility, transparency, identity or motion proof. Check real footage.'};
    let targets, session;
    const guard = () => need(!s.lost && stamp(E.bridge.hello) === session && stamp(s.h) === session,'session changed; discard and retry');
    if (live) {
      const descriptors = inputs.map(x => {
        need(!x?.frame && (x instanceof Entity || x?.entity instanceof Entity),'through must also be an entity');
        return boxSubject(x);
      });
      need(!s.offline && (s.h?.pid || s.h?.instance),'no game session; use supplied boxes for offline planning');
      session = stamp(s.h);
      const handles = await Promise.all(descriptors.map(x => handleOf(x.entity)));
      guard();
      need(handles.every(h => key(h) && key(h) !== '0:0') && new Set(handles.map(key)).size === handles.length,
        'use distinct, valid handles');
      targets = descriptors.map(({scale},i) => ({entity:new Entity(handles[i]),scale}));
      report.subject = handles[0];
      if (through !== undefined) report.through = handles[1];
      if (targets.some(t => t.scale !== undefined)) report.estimatedScales = targets.map(t => t.scale ?? null);
    }
    async function read() {
      const boxes = [];
      for (const {entity,scale} of targets) {
        const b = await globals.spatial.box(entity,scale === undefined ? undefined : {scale});
        guard();
        boxes.push(box(b,true));
      }
      return boxes;
    }
    const before = live ? await read() : inputs.map(b => box(b,false));
    async function probe(line,ignore) {
      report.rays++;
      const r = await req('world.raycast',{from:line.from,to:line.to,flags:'all',ignore},{timeout:10000});
      guard();
      return readRay(r,line,key(ignore),key(report.subject));
    }
    async function trace(line) {
      const first = await probe(line,report.subject);
      if (first.why) return {result:'unknown',...first};
      if (first.miss) return {result:'miss'};
      if (!report.through || key(first.by) !== key(report.through)) return {result:'intercept',...first};
      const {interval} = line, layerM = first.hitM;
      if (!interval || layerM < interval.enter-0.025 || layerM > interval.exit+0.025)
        return {result:'unknown',layerM,why:'layer-depth'};
      const second = await probe(line,report.through);
      if (second.why) return {result:'unknown',layerM,why:second.why};
      if (second.miss) return {result:'layer-only',layerM};
      return {result:'layer-plus',layerM,...second};
    }
    for (const camera of cameras) {
      const row = project(camera,...before);
      report.views.push(row);
      for (const sample of row.samples) {
        const {line} = sample;
        delete sample.line;
        if (live && line) Object.assign(sample,await trace(line));
        if (sample.result === 'unknown') report.state = 'partial';
      }
      if (row.frame === 'near-plane') report.state = 'partial';
      if (live && report.through && row.clearance === false && camera.approach === key(report.through))
        row.expectedApproach = true;
    }
    if (live) {
      const after = await read();
      report.boundsStable = before.every((b,i) => b.model === after[i].model &&
        b.corners.every((p,k) => dist(p,after[i].corners[k]) <= 0.02));
      if (!report.boundsStable || !report.rays) return {...report,state:'partial'};
    }
    const expected = live ? (through !== undefined ? 'layer-only' : 'miss') : 'not-probed';
    report.reviewOrder = report.views.filter(v => v.frame === 'inside' && (v.clearance !== false || v.expectedApproach) &&
      v.samples.length === 5 && v.samples.every(p => p.result === expected && (through === undefined || p.layer === 'ahead')))
      .sort((a,b) => Number(b.clearance === true)-Number(a.clearance === true) ||
        b.silhouetteCoverage-a.silhouetteCoverage || a.index-b.index).map(v => v.index);
    return report;
  }
  return {globals:{sightlines:{compare}}};
}

export const checks = [{
  name:'sightlines.compare: offline foreground geometry is not evidence of visibility',
  code:api[0].example.replace('return await','const result = await') +
    '; return result.state === "planned" && result.reviewOrder[0] === 0 && !result.rays && result.semanticVerdict === null',
}];
