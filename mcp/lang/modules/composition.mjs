// Join a timed take on one caller-declared clock. This is not a timeline,
// dispatcher, camera driver, collision query, replay or image interpreter.
import { isProxy } from 'node:util/types';
import { axesFromRotation } from './spatial.mjs';

const example = 'const p = composition.plan({durationMs:2000,lanes:[{id:"coach",kind:"travel",role:"bus",spanMs:[500,1500],metres:4},{id:"left",kind:"frame",role:"passenger",region:[0,.05,.45,.95],spanMs:[0,2000]}],together:[{lanes:["coach","left"],minMs:800}]});';
const tags = ['composition','foreground','background','timing','overlap','simultaneous','stationary','framing','telemetry','evidence'];
export const api = [{
  name:'composition.plan', sig:'composition.plan({durationMs, lanes, together = [], maxGapMs = 500})', tags,
  returns:'{state:"planned"|"blocked", executed:false, lanes, overlaps, windows, blocked, visibility:null}',
  summary:'Offline. Lay out 1–12 timed evidence lanes (travel, hold, camera, frame, clearance, visual). Test minimum overlap, partition active time into shared read windows and budget sample cadence. Milliseconds relative to one uninterrupted take. No scene changes, auto-start, path planning, live support or continuous visibility inferred. See docs/composition.md.',
  example: example+' return p',
},{
  name:'composition.audit', sig:'composition.audit(plan, {clock, poses?, camera?, framing?, probes?, images?})', tags,
  returns:'{state, source:"provided", lanes, overlaps, semanticVerdict:null, visibility:null, clearance:null}',
  summary:'Offline. Use the original same-script plan and supplied bracketing receipts from independently read pose, camera, framing and clearance streams, on one host clock. Check motion inside the declared overlap, not endpoints elsewhere. Gaps and counterexamples preserved. Images only identify candidates for manual review; no continuous safety, visibility, synchronization or visual verdict.',
  example:example+' return composition.audit(p,{clock:{startMs:1000,endMs:3000},poses:[]})',
}];

const kinds = {
  travel:{stream:'poses', keys:['role','metres']},
  hold:{stream:'poses', keys:['role','metres']},
  camera:{stream:'camera', keys:['locked']},
  frame:{stream:'framing',keys:['role','region']},
  clearance:{stream:'probes',keys:['probe']},
  visual:{stream:'images',keys:['role']},
};
const roles = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const within = (n,l,h) => Number.isFinite(n) && n >= l && n <= h;
const integer = (n,l,h) => Number.isSafeInteger(n) && within(n,l,h);
const xyz = x => Array.isArray(x) && x.length === 3 && Array.from(x).every(n => within(n,-1e7,1e7));
const finiteBox = b => Array.isArray(b) && b.length === 4 && Array.from(b).every(n => within(n,-1e6,1e6)) && b[0] < b[2] && b[1] < b[3];
const dict = x => x && typeof x === 'object' && !Array.isArray(x);
const key = (o,k) => Object.hasOwn(o,k) ? o[k] : undefined;
const dist = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
const dot = (a,b) => a.reduce((s,n,i)=>s+n*b[i],0);
const snap = n => +n.toFixed(3);
const common = {source:'provided',executed:false,semanticVerdict:null,visibility:null,clearance:null};
const simultaneous = 'Common-clock samples can be compared; they neither establish exact simulation-frame synchronization nor what happened between samples.';
const streamHelp = {
  poses:'continuity.frames (export from the independently acquired continuity.watch receipt)',
  camera:'director camera readback with pose; timeline status alone is not rendering',
  framing:'full unclipped projected box with known role; not a clipped rectangle or visible pixels',
  probes:'independent clearance samples for the named probe; not a motion acknowledgement',
  images:'original helper images or clip for independent visual review; stamps only here',
};

function data(input,need) {
  // Don't call user callbacks, accessors or iteration hooks to inspect evidence.
  let budget=18000, chars=100000;
  function clone(v,d) {
    need(--budget>=0 && d<=14,'input too large or cyclic');
    if (v===null || v===undefined || typeof v==='boolean' || Number.isFinite(v)) return v;
    if (typeof v==='string') {
      need((chars-=v.length)>=0,'too much input text'); return v;
    }
    need(typeof v==='object' && v!==null && !isProxy(v),'expected plain data');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected a plain record');
    const names=Reflect.ownKeys(v);
    if (arr) need(names.pop()==='length' && names.length===v.length && v.length<=120,'expected a dense array of at most 120 items');
    const o=arr ? [] : Object.create(null);
    for (const [i,k] of names.entries()) {
      const field=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string' && k.length<=128 && (chars-=k.length)>=0 &&
        (!arr || k===String(i)) && field.enumerable && 'value' in field,'expected enumerable data fields');
      o[k]=clone(field.value,d+1);
    }
    return o;
  }
  return clone(input,0);
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{ if (!ok) throw new GtaError('composition: '+why); };
  const fields=(o,keys,label)=>need(dict(o) && Object.keys(o).every(k=>keys.includes(k)),'invalid '+label+' fields');
  const label=(x,what)=>need(typeof x==='string' && roles.test(x),'invalid '+what);
  function plan(input) {
    const spec=data(input,need);
    fields(spec,['durationMs','lanes','together','maxGapMs'],'spec');
    const {durationMs,lanes,together=[],maxGapMs=500}=spec;
    need(integer(durationMs,200,60000) && integer(maxGapMs,80,4000),'duration 200..60000 and gap 80..4000 ms');
    need(Array.isArray(lanes) && lanes.length>=1 && lanes.length<=12,'choose 1–12 evidence lanes');
    need(Array.isArray(together) && together.length<=8,'choose at most eight overlap requirements');
    let links=0;
    const ids=new Map();
    for (const lane of lanes) {
      const def=dict(lane) && typeof lane.kind==='string' && key(kinds,lane.kind);
      need(def,'unknown lane kind');
      fields(lane,['id','kind','spanMs',...def.keys],'lane');
      label(lane.id,'lane id');
      need(!ids.has(lane.id),'duplicate lane id');
      const span=lane.spanMs;
      need(Array.isArray(span) && span.length===2 && span.every(t=>integer(t,0,durationMs)) && span[1]-span[0]>=40,'spanMs must be at least 40 ms, within the take');
      if ((def.keys.includes('role') && lane.kind!=='visual') || lane.role!==undefined) label(lane.role,'role');
      if (['travel','hold'].includes(lane.kind)) need(within(lane.metres,lane.kind==='travel' ? .001 : 0,500),'specify a bounded metres threshold');
      if (lane.kind==='frame') need(finiteBox(lane.region) && lane.region.every(n=>within(n,0,1)),'region must be nonempty [left,top,right,bottom] in 0..1');
      if (lane.kind==='clearance') label(lane.probe,'probe id');
      if (lane.kind==='camera' && lane.locked!==undefined) {
        fields(lane.locked,['metres','degrees','fovDeg'],'lock');
        need(within(lane.locked.metres,0,5) && within(lane.locked.degrees,0,45) && within(lane.locked.fovDeg,0,30),'camera lock tolerances required');
      }
      ids.set(lane.id,lane);
    }
    const blocked=[];
    const overlaps=together.map((item,i)=>{
      fields(item,['lanes','minMs'],'overlap');
      need(Array.isArray(item.lanes) && item.lanes.length>=2 && item.lanes.length<=12 &&
        new Set(item.lanes).size===item.lanes.length && item.lanes.every(id=>ids.has(id)) &&
        integer(item.minMs,40,durationMs),'overlap requires distinct lane IDs and minMs 40..duration');
      need((links+=item.lanes.length)<=32,'at most 32 total overlap lane references');
      const group=item.lanes.map(id=>ids.get(id));
      const from=Math.max(...group.map(l=>l.spanMs[0])), to=Math.min(...group.map(l=>l.spanMs[1]));
      const sharedMs=Math.max(0,to-from);
      if (sharedMs<item.minMs) blocked.push({reason:'insufficient-overlap',overlap:i,sharedMs,minMs:item.minMs});
      return {id:i,lanes:item.lanes,spanMs:sharedMs ? [from,to] : null,sharedMs,minMs:item.minMs};
    });
    // The overlap editor cannot move times. Detect the unavoidable conflict
    // of travel entirely within a fixed mark's radius (triangle inequality).
    for (const travel of lanes.filter(l=>l.kind==='travel')) for (const hold of lanes.filter(l=>l.kind==='hold')) {
      if (travel.role===hold.role && travel.spanMs[0]>=hold.spanMs[0] && travel.spanMs[1]<=hold.spanMs[1] && travel.metres>2*hold.metres)
        blocked.push({reason:'travel-exceeds-hold-diameter',lanes:[travel.id,hold.id]});
    }
    const instrumented=lanes.filter(l=>l.kind!=='visual');
    const edges=[...new Set([...instrumented.flatMap(l=>l.spanMs),...overlaps.flatMap(o=>o.spanMs ?? [])])].sort((a,b)=>a-b);
    const windows=[];
    for (let i=1;i<edges.length;i++) {
      const a=edges[i-1], b=edges[i];
      const active=instrumented.filter(l=>l.spanMs[0]<=a && l.spanMs[1]>=b);
      if (!active.length) continue;
      const count=Math.max(2,Math.ceil(2*(b-a)/maxGapMs));
      if (b-a<count) { blocked.push({reason:'inseparable-sampling-windows',spanMs:[a,b]}); break; }
      if (windows.length+count>48) { blocked.push({reason:'window-budget',requiredAtLeast:windows.length+count,max:48}); break; }
      for (let k=0;k<count;k++) {
        const at=j=>a+Math.floor((b-a)*j/count);
        windows.push({spanMs:[at(k),at(k+1)],lanes:active.map(l=>l.id)});
      }
    }
    const out={...common,state:blocked.length ? 'blocked' : 'planned',durationMs,maxGapMs,
      lanes:structuredClone(lanes), overlaps:structuredClone(overlaps), windows:blocked.length ? [] : structuredClone(windows),blocked,
      evidence:Object.fromEntries([...new Set(lanes.map(l=>kinds[l.kind].stream))].map(k=>[k,streamHelp[k]])),
      limits:'Evidence windows, not a command order. Plan does not fill gaps or certify movement, visibility or clearance.'};
    // Keep an independent contract, so edits to the returned slate cannot
    // remove an inconvenient requirement from the audit.
    if (!blocked.length && JSON.stringify(out,null,1).length>13000) {
      out.state='blocked'; out.windows=[]; blocked.push({reason:'slate-output-budget'});
    }
    if (!blocked.length) plans.set(out,{durationMs,maxGapMs,lanes,overlaps,windows});
    return out;
  }

  function audit(original,input) {
    const p=plans.get(original);
    need(p,'use the original planned composition in this script');
    const spec=data(input,need);
    const streams=['poses','camera','framing','probes','images'];
    fields(spec,['clock',...streams],'audit');
    fields(spec.clock,['startMs','endMs'],'clock');
    const {startMs,endMs}=spec.clock;
    need(within(startMs,0,Number.MAX_SAFE_INTEGER-p.durationMs) && within(endMs,startMs,Number.MAX_SAFE_INTEGER),'give monotonic take start/end');
    const rows={};
    for (const s of streams) {
      const xs=key(spec,s) ?? [];
      need(Array.isArray(xs),'expected '+s+' array');
      let last=-Infinity;
      rows[s]=xs.map(x=>{
        need(dict(x),'expected '+s+' row');
        const a=s==='images' ? x.requestedMs : x.startMs, b=s==='images' ? x.clockMs : x.endMs;
        need(within(a,0,Number.MAX_SAFE_INTEGER) && within(b,a,Number.MAX_SAFE_INTEGER) && a>last,'unordered/overlapping '+s+' intervals');
        last=b;
        return {a:a-startMs,b:b-startMs,x};
      });
    }
    const inside=(row,[a,b])=>row.a>=a && row.b<b && row.b<=endMs-startMs;
    const complete=endMs-startMs>=p.durationMs;

    // A hold/lock's baseline is the first usable read in its whole
    // declared interval. An overlap is not an excuse to re-anchor the hold.
    function opening(lane) {
      if (lane.kind==='hold') {
        return rows.poses.find(({a,b,x})=> inside({a,b},lane.spanMs) && dict(x.poses) &&
          xyz(key(x.poses,lane.role)?.pos))?.x.poses[lane.role]?.pos;
      }
      if (lane.kind==='camera' && lane.locked) {
        const first=rows.camera.find(r=>inside(r,lane.spanMs) && r.x.rendering===true &&
          xyz(r.x.pos) && xyz(r.x.rot) && within(r.x.fov,1,179))?.x;
        return first && {pos:first.pos,axes:axesFromRotation(first.rot),fov:first.fov};
      }
    }
    const anchors=new Map(p.lanes.map(l=>[l.id,opening(l)]));
    function score(lane,span) {
      const s=kinds[lane.kind].stream;
      const candidates=rows[s].filter(r=>inside(r,span));
      let baseline=anchors.get(lane.id), compare=0;
      const valid=[], hit=[];
      for (const row of candidates) {
        const {x}=row;
        let problem, reading;
        if (s==='poses') {
          const pos=dict(x.poses) && key(x.poses,lane.role)?.pos;
          if (!xyz(pos)) continue;
          baseline ??= pos;
          reading=dist(pos,baseline);
          compare=Math.max(compare,reading);
          if (lane.kind==='hold' && reading>lane.metres) problem='outside-hold-radius';
        } else if (s==='camera') {
          if (typeof x.rendering!=='boolean') continue;
          if (!x.rendering) problem='not-rendering';
          else if (lane.locked) {
            if (!xyz(x.pos) || !xyz(x.rot) || !within(x.fov,1,179)) continue;
            const axes=axesFromRotation(x.rot);
            baseline ??= {pos:x.pos,axes,fov:x.fov};
            const trace=['right','forward','up'].reduce((t,k)=>t+dot(axes[k],baseline.axes[k]),0);
            const degrees=Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))*180/Math.PI;
            if (dist(x.pos,baseline.pos)>lane.locked.metres || degrees>lane.locked.degrees+1e-8 ||
                Math.abs(x.fov-baseline.fov)>lane.locked.fovDeg) problem='camera-lock-deviation';
          }
        } else if (s==='framing') {
          const f=dict(x.roles) && key(x.roles,lane.role);
          if (f?.basis!=='all-corners' || !finiteBox(f.box)) continue;
          const [l,t,r,b]=f.box, [wl,wt,wr,wb]=lane.region;
          if (l<wl || t<wt || r>wr || b>wb) problem='projection-outside-region';
        } else if (s==='probes') {
          const clear=dict(x.checks) && key(x.checks,lane.probe);
          if (typeof clear!=='boolean') continue;
          if (!clear) problem='reported-obstruction';
        } else {
          if (x.fresh!==true || x.repeated===true || !Array.isArray(x.issues) || x.issues.length ||
              row.a>=row.b || x.crop!=='client' || x.window?.minimized!==false || !integer(x.image,1,12) ||
              rows.images.some(r=>r!==row && r.x.image===x.image)) continue;
        }
        valid.push(row);
        if (problem) hit.push({reason:problem,spanMs:[snap(row.a),snap(row.b)],...(reading!==undefined && {metres:snap(reading)})});
      }
      if (lane.kind==='visual') return {state:'manual',images:valid.map(r=>r.x.image)};
      const windows=p.windows.filter(w=>w.lanes.includes(lane.id) && w.spanMs[0]>=span[0] && w.spanMs[1]<=span[1]);
      const missing=windows.filter(w=>!valid.some(r=>inside(r,w.spanMs)));
      // Limit gaps in observations, not in dispatch and not between midpoints.
      const badGap=valid.some((r,i)=>i && r.b-valid[i-1].a>p.maxGapMs);
      const edged=valid.length && valid[0].b-span[0]<=p.maxGapMs && span[1]-valid.at(-1).a<=p.maxGapMs;
      const sparse=!windows.length || missing.length || badGap || !edged || valid.length<2;
      const short=endMs-startMs<span[1];
      const state=hit.length ? 'contradicted' : sparse || short ? 'inconclusive' :
        lane.kind==='travel' && compare<lane.metres ? 'not-observed' : 'sampled';
      return {state,samples:valid.length,missingWindows:missing.length,...(badGap && {gap:true}),...(short && {short:true}),
        ...(hit.length && {firstProblem:hit[0]}),...(s==='poses' && {maxDisplacementM:valid.length ? snap(compare) : null})};
    }
    const readings=p.lanes.map(l=>({id:l.id,kind:l.kind,...score(l,l.spanMs)}));
    const overlaps=p.overlaps.map(o=>{
      const selected=p.lanes.filter(l=>o.lanes.includes(l.id));
      const local=selected.map(l=>({id:l.id,kind:l.kind,...score(l,o.spanMs)}));
      const mechanical=local.filter(l=>l.kind!=='visual');
      const state=mechanical.some(l=>l.state==='contradicted') ? 'contradicted' :
        !mechanical.length || mechanical.some(l=>l.state==='inconclusive') ? 'inconclusive' :
        mechanical.some(l=>l.state==='not-observed') ? 'not-observed' : 'sampled';
      return {id:o.id,spanMs:o.spanMs,minPlannedMs:o.minMs,state,lanes:local};
    });
    const mechanics=[...readings.filter(l=>l.kind!=='visual'),...overlaps];
    const state=mechanics.some(l=>l.state==='contradicted') ? 'contradicted' :
      !complete || !mechanics.length || mechanics.some(l=>l.state==='inconclusive') ? 'inconclusive' :
      mechanics.some(l=>l.state==='not-observed') ? 'not-observed' : 'sampled';
    const out={...common,state,complete,lanes:readings,overlaps,manualLanes:readings.filter(l=>l.kind==='visual').map(l=>l.id),
      limits:[simultaneous,'All readings are caller supplied. A sampled result is mechanical only. Visual review, ownership, clearance between probes and cleanup remain separate.']};
    // Preserve all lane and overlap outcomes even if the bounded contexts are dense.
    if (JSON.stringify(out,null,1).length>13000) for (const group of [...out.overlaps].reverse()) {
      for (const r of group.lanes) delete r.firstProblem;
      if (JSON.stringify(out,null,1).length<=13000) break;
    }
    return out;
  }
  return {globals:{composition:{plan,audit}}};
}
