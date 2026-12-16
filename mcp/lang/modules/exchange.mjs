// Plan and independently sample a prop exchange. Sockets are supplied
// transforms of entity origins, not guessed hand bones or runtime attachments.
import { axesFromRotation, toLocal, toWorld } from './spatial.mjs';

const tags=['prop handoff','prop exchange','two actors','interaction','carry','rendezvous','continuity','grasp'];
const example='const s={roles:{giver:"seller",receiver:"guest",prop:"case"},sockets:{giver:{offsetM:[1,0,0]},receiver:{offsetM:[-1,0,0]}},windows:{giving:[0,600],meeting:[600,1200],receiving:[1200,1800]}}; ';
export const api=[{
  name:'exchange.plan',sig:'exchange.plan(spec, rendezvousPoses?)',tags,
  returns:'{state:"planned"|"blocked",source:"provided",executed:false,spec,rendezvous,visualConfirmed:null}',
  required:['state','source','spec','rendezvous'],
  summary:'Offline. Plan giver-exclusive, shared-anchor and receiver-exclusive phases of a prop exchange. Name three roles, two actor-local sockets {offsetM:[right,forward,up],rotDeg?}, and three ordered relative windows {giving,meeting,receiving}. Optional poses keyed by the two actor roles preview world sockets, meeting tolerance and a candidate prop pivot. No bones, movement, attachment or clearance. See docs/exchange.md.',
  example:example+'return exchange.plan(s)',
},{
  name:'exchange.audit',sig:'exchange.audit(spec, watchOrFrames, {originMs?} = {})',tags,
  returns:'{state:"observed"|"not_observed"|"inconclusive"|"contradicted",source,phases,executed:false,visualConfirmed:null}',
  required:['state','source','phases','executed'],
  summary:'Offline. Audit original continuity watch or supplied timed poses of giver, receiver and prop. Require independent samples within each ordered window, shared tolerance at the meeting, exclusivity before/after, conservative dwell and default carrier/prop travel. An edge read crossing a window cannot prove a phase. This does not prove a grasp, ownership, attachment, causal transfer or visible contact.',
  example:example+'return exchange.audit(s,[0,100].map(startMs=>({startMs,endMs:startMs+10,poses:{seller:{pos:[0,0,0],rotDeg:[0,0,0]},guest:{pos:[5,0,0],rotDeg:[0,0,0]},case:{pos:[1,0,0],rotDeg:[0,0,0]}}})))',
}];

const eps=1e-8, sides=['giver','receiver'], phaseNames=['giving','meeting','receiving'], axisNames=['right','forward','up'];
const limits='Supplied sockets at entity origins and sampled host-clock poses only. No grasp, bone contact, collision, ownership, attachment, visibility or action between reads.';
const within=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
const vector=(v,limit)=>Array.isArray(v) && v.length===3 && [...v].every(n=>within(n,-limit,limit));
const record=(o,keys)=>!!o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).every(k=>keys.includes(k));
const own=(o,k)=>Object.hasOwn(o,k);
const named=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,31}$/i.test(s) && !(s in Object.prototype) && s!=='then';
const distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
const round=n=>+n.toFixed(5);
const frame=p=>({pos:p.pos,...axesFromRotation(p.rotDeg)});
const zero=[0,0,0];
const turn=(a,b)=>360/Math.PI*Math.asin(Math.min(1,Math.hypot(...axisNames.map(k=>distance(a[k],b[k])))/Math.sqrt(8)));

function socketBasis(f,rotDeg) {
  const local=axesFromRotation(rotDeg), atOrigin={...f,pos:zero};
  return Object.fromEntries(axisNames.map(k=>[k,toWorld(atOrigin,local[k])]));
}
function sampleSocket(carrier,socket) {
  const f=frame(carrier);
  return {at:toWorld(f,socket.offsetM),rotation:socket.rotDeg ? socketBasis(f,socket.rotDeg) : null};
}
function sampleDwell(first,last) {
  return first===last ? {min:0,max:0} : {min:last.startMs-first.endMs,max:last.endMs-first.startMs};
}

export function install({globals,GtaError}) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError('exchange: '+why); };
  const integer=(n,min,max)=>Number.isSafeInteger(n) && within(n,min,max);

  function compile(spec) {
    need(record(spec,['roles','sockets','windows','positionM','angleDeg','separationM',
      'dwellMs','travelM','maxGapMs','edgeSlackMs']), 'use an exchange spec with role labels, sockets and windows');
    const {roles,sockets,windows,positionM=.12,angleDeg=8,separationM=Math.max(.3,positionM+.05),dwellMs={},travelM={},
      maxGapMs=350,edgeSlackMs=220}=spec;
    const keys=[...sides,'prop'];
    need(record(roles,keys) && keys.every(k=>own(roles,k) && named(roles[k])) &&
      new Set(keys.map(k=>roles[k])).size===3,'use distinct named giver, receiver and prop roles');
    need(record(sockets,sides) && sides.every(k=>own(sockets,k) && record(sockets[k],['offsetM','rotDeg']) &&
      vector(sockets[k].offsetM,5) && (sockets[k].rotDeg===undefined || vector(sockets[k].rotDeg,360))),
      'each actor needs a finite local socket offset (within ±5 m), with optional order-2 XYZ degrees');
    need(within(positionM,.01,.5) && within(angleDeg,1,45) && within(separationM,positionM+.01,5),
      'set positionM 0.01..0.5 m, angleDeg 1..45° and separationM at least positionM + 0.01 m');
    need(record(dwellMs,phaseNames) && record(travelM,['giving','receiving']) &&
      integer(maxGapMs,50,2000) && integer(edgeSlackMs,20,1000), 'invalid dwell, travel or sampling settings');
    need(record(windows,phaseNames),'windows need giving, meeting and receiving');
    let prior=0;
    for (const k of phaseNames) {
      const w=windows[k], hold=own(dwellMs,k) ? dwellMs[k] : 150;
      need(own(windows,k) && Array.isArray(w) && w.length===2 && [...w].every(n=>integer(n,0,60000)) &&
        w[0]>=prior && w[1]>w[0],'windows must be ordered disjoint half-open millisecond intervals in 0..60000');
      need(integer(hold,0,3000) && hold<w[1]-w[0],'dwell must fit strictly inside its phase (0..3000 ms)');
      prior=w[1];
    }
    const moves=Object.fromEntries(['giving','receiving'].map(k=>[k,own(travelM,k)?travelM[k]:.4]));
    need(Object.values(moves).every(n=>within(n,0,20)),'carrier travel needs 0..20 m per carry phase');
    return {roles:{...roles},sockets:structuredClone(sockets),windows:structuredClone(windows),positionM,angleDeg,separationM,
      dwellMs:Object.fromEntries(phaseNames.map(k=>[k,own(dwellMs,k)?dwellMs[k]:150])),travelM:moves,maxGapMs,edgeSlackMs};
  }

  function plan(input, poses) {
    const spec=compile(input);
    let rendezvous=null;
    if (poses!==undefined) {
      const keys=sides.map(k=>spec.roles[k]);
      need(record(poses,keys) && keys.every(k=>own(poses,k) && vector(poses[k]?.pos,100000) && vector(poses[k]?.rotDeg,3600)),
        'preview needs the two supplied actor poses {pos,rotDeg}, keyed by role');
      const [a,b]=sides.map(k=>sampleSocket(poses[spec.roles[k]],spec.sockets[k]));
      const gap=distance(a.at,b.at), angle=a.rotation && b.rotation ? turn(a.rotation,b.rotation) : null;
      const reasons=[];
      if (gap>2*spec.positionM+eps) reasons.push('position_balls_disjoint');
      if (angle!==null && angle>2*spec.angleDeg+eps) reasons.push('rotation_balls_disjoint');
      rendezvous={sockets:{giver:a.at.map(round),receiver:b.at.map(round)},gapM:round(gap),
        rotationGapDeg:angle===null?null:round(angle),reasons,
        commonPivot:reasons.length ? null : a.at.map((x,i)=>round((x+b.at[i])/2))};
    }
    return {state:rendezvous?.reasons.length?'blocked':'planned',source:'provided',spec,rendezvous,
      executed:false,visualConfirmed:null,limits};
  }

  function audit(input, evidence, options={}) {
    const spec=compile(input);
    need(record(options,['originMs']) && (!own(options,'originMs') || within(options.originMs,0,1e12)),
      'originMs must be a nonnegative host timestamp if supplied');
    const C=globals.continuity;
    need(C,'continuity evidence reader is unavailable');
    const {roles,sockets,windows,positionM,angleDeg,separationM,dwellMs,travelM,maxGapMs,edgeSlackMs}=spec;
    const meta=C.analyse(evidence,{always:sides.map(k=>({role:roles.prop,metric:'distanceM',relativeTo:roles[k],min:0})),
      ...(Array.isArray(evidence) && {maxGapMs})});
    const rows=Array.isArray(evidence)?evidence:C.frames(evidence,{limit:120});
    const origin=options.originMs ?? rows[0]?.startMs ?? null;
    const phases=[];
    const report=(state,reason)=>({state,reason,source:meta.source,clock:own(options,'originMs')?'provided-origin':'first-read-start',
      phases,executed:false,visualConfirmed:null,limits});
    if (origin===null) return report('inconclusive',meta.reason || 'missing_clock_origin');

    for (const [phase,carrier] of [['giving','giver'],['meeting',null],['receiving','receiver']]) {
      const [from,to]=windows[phase];
      const start=origin+from,end=origin+to;
      const selected=[],overlap=[];
      for (const [i,r] of rows.entries()) {
        if (r.startMs>=start && r.endMs<end) selected.push(i);
        else if (r.startMs<end && r.endMs>=start) overlap.push(i);
      }
      const result={phase,state:'inconclusive',reason:'missing_phase_samples',spanMs:[from,to],
        samples:selected.length,straddled:overlap.length,first:selected[0]??null,last:selected.at(-1)??null,
        counterexample:null,dwellMs:null,carrierTravelM:null,propTravelM:null};
      phases.push(result);
      if (!selected.length) continue;
      for (const j of selected) {
        const {poses}=rows[j];
        need(Object.values(roles).every(role=>vector(poses[role].pos,100000) && vector(poses[role].rotDeg,3600)),
          'pose readback is outside bounded world XYZ or rotation');
        const prop=poses[roles.prop], propFrame=frame(prop);
        const tests=Object.fromEntries(sides.map(k=>{
          const anchor=sampleSocket(poses[roles[k]],sockets[k]);
          return [k,{offM:distance(prop.pos,anchor.at),offDeg:anchor.rotation?turn(anchor.rotation,propFrame):null}];
        }));
        const matches=t=>t.offM<=positionM+eps && (t.offDeg===null || t.offDeg<=angleDeg+eps);
        const ownFailure=(carrier?[carrier]:sides).find(k=>!matches(tests[k]));
        const other=carrier==='giver'?'receiver':'giver';
        if (ownFailure || carrier && tests[other].offM<separationM-eps) {
          const label=ownFailure ?? other, {offM,offDeg}=tests[label];
          result.state='contradicted';
          result.reason=ownFailure ? 'socket_pose_mismatch' : 'opposite_socket_too_close';
          result.counterexample={sample:j,socket:label,offM:round(offM),offDeg:offDeg===null?null:round(offDeg)};
          break;
        }
      }
      if (result.counterexample) continue;
      const first=selected[0],last=selected.at(-1),a=rows[first],b=rows[last];
      const d=sampleDwell(a,b);
      result.dwellMs={min:round(d.min),max:round(d.max)};
      if (carrier) {
        result.carrierTravelM=round(distance(a.poses[roles[carrier]].pos,b.poses[roles[carrier]].pos));
        result.propTravelM=round(distance(a.poses[roles.prop].pos,b.poses[roles.prop].pos));
      }
      if (selected.length<2 || a.endMs-start>edgeSlackMs || end-b.startMs>edgeSlackMs) {
        result.reason='missing_phase_edges';
      } else if (selected.slice(1).some((j,i)=>meta.gaps.includes(j) ||
          rows[j].endMs-rows[selected[i]].startMs>maxGapMs)) {
        result.reason='sampling_gap';
      } else if (d.max<dwellMs[phase]) {
        Object.assign(result,{state:'not_observed',reason:'dwell_too_short'});
      } else if (d.min<dwellMs[phase]) {
        result.reason='dwell_clock_bounds';
      } else if (carrier && Math.min(distance(a.poses[roles[carrier]].pos,b.poses[roles[carrier]].pos),
          distance(a.poses[roles.prop].pos,b.poses[roles.prop].pos))<travelM[phase]-eps) {
        Object.assign(result,{state:'not_observed',reason:'carrier_or_prop_travel_missing'});
      } else {
        Object.assign(result,{state:'observed',reason:null});
      }
    }

    const bad=phases.find(p=>p.state==='contradicted');
    if (bad) return report('contradicted',bad.reason);
    if (meta.reason || meta.sampled<meta.requested) return report('inconclusive',meta.reason ?? 'incomplete_trace');
    const unclear=phases.find(p=>p.state==='inconclusive');
    if (unclear) return report('inconclusive',unclear.reason);
    const missed=phases.find(p=>p.state==='not_observed');
    if (missed) return report('not_observed',missed.reason);
    return report('observed','three_ordered_sampled_phases');
  }

  return {globals:{exchange:{plan,audit}}};
}
