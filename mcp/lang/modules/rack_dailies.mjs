// Offline, bounded rack-focus evidence over sourced sRGB sample bytes.
// This is an authored edge metric, not optical calibration or live proof.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';

const tags=['rack focus','focus pull','slanted edge','edge acutance','held-out PNG','source dailies','offline'];
export const api=[
  {name:'rackDailies.schema',sig:'rackDailies.schema()',returns:'{format,brief,method,workflow,limits}',tags,
    summary:'Offline. Read the actual-raster selective focus witness schema and its sampling limitations.',
    example:'return rackDailies.schema()'},
  {name:'rackDailies.plan',sig:'rackDailies.plan(brief)',returns:'{state,reason,failed,transition,coverage,executed:false}',tags,
    summary:'Offline. Check frozen near, transfer and far native-frame obligations on exact supplied SDR PNGs using local independent slanted edges and a stationary control.',
    example:'return rackDailies.plan(rackBrief)'},
  {name:'rackDailies.inspect',sig:'rackDailies.inspect(original,frame)',returns:'{state,roles,issues,imageSha256,executed:false}',tags,
    summary:'Offline. Inspect one original frame’s signed contrast, edge location, edge-spread metrics, separation and quality or blocking reasons.',
    example:'const r=rackDailies.plan(rackBrief); return rackDailies.inspect(r,rackBrief.frames[0].frame)'},
  {name:'rackDailies.render',sig:'rackDailies.render(original)',returns:'{state,image,sha256,tiles,diagnosticOnly,executed:false}',tags,
    summary:'Offline. Attach a PNG proof strip of exact native pixels. A failed strip is diagnostics only and cannot be handed off as proof.',
    example:'const r=rackDailies.plan(rackBrief); return rackDailies.render(r)'},
  {name:'rackDailies.handoff',sig:'rackDailies.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal the exact source identities, all measured assertions and a portable sampled editorial cue only when the full rack contract passes.',
    example:'const r=rackDailies.plan(rackBrief); return rackDailies.handoff(r)'},
  {name:'rackDailies.wirePage',sig:'rackDailies.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless rack witness JSON with an independent byte digest; blocked for diagnostics.',
    example:'const r=rackDailies.plan(rackBrief); return rackDailies.wirePage(r,{offset:0,length:1200})'},
  {name:'rackDailies.check',sig:'rackDailies.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode original frame bytes and replay all measures, exact tile image and cues; refuse stale or mutated proof.',
    example:'const r=rackDailies.plan(rackBrief); const h=rackDailies.handoff(r); return h.artifact?rackDailies.check(rackBrief,h.artifact):h'}
];
const format='auteur.rack-dailies/1',proof='auteur.rack-dailies-proof/1';
const limits='Authored same-detail correspondences on supplied sRGB stills and exact sampled source frames only. No raw sensor/lens MTF, exposure calibration, capture provenance, between-frame timing, subject identity, rendered game state, optical focus causality or human visual approval.';
const method='slanted-edge-spread-v1: sRGB decode to linear BT.709 luma, 0.25 px signed-distance bins, plateau normalization, a fixed small symmetric smoothing kernel and tapered signed derivatives, first 50% contrast crossing under sampled 0.5 cyc/px; not standardized lens MTF.';
const meta=()=>({source:'supplied-sdr-slanted-edge-samples',runtimeFocus:null,visualConfirmed:null,mediaVerified:null,
  liveConfirmed:null,humanReview:null,betweenFrames:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestRE=/^[a-f0-9]{64}$/;
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const r5=v=>Number(v.toFixed(5));
const gcd=(a,b)=>b?gcd(b,a%b):a;
const sw=r=>r[2]-r[0],sh=r=>r[3]-r[1];
const overlaps=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const luminance=(rgb,k)=>.2126*lin[rgb[k]]+.7152*lin[rgb[k+1]]+.0722*lin[rgb[k+2]];
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;

function data(x,need){
  let nodes=16000,chars=14*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=16,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=1000,'use bounded dense arrays');
    else need(keys.length<=120,'too many fields');
    const o=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const z=Object.getOwnPropertyDescriptor(q,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&z.enumerable&&own(z,'value'),'unexpected key, hole or accessor');
      o[k]=one(z.value,d+1);
    }
    return o;
  }
  return one(x,0);
}
function fields(x,keys,req,need,name){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&req.every(k=>own(x,k)),
    'use '+name+' fields '+keys.join(', '));
  return x;
}
function geometry(o,w,h,need){
  const k=fields(o,['rect','edge'],['rect','edge'],need,'edge in frame');
  const {rect,edge}=k;
  need(Array.isArray(rect)&&rect.length===4&&rect.every((x,j)=>int(x,0,j%2?h:w))&&int(sw(rect),24,160)&&int(sh(rect),24,160),'each half-open edge rectangle dimension must be 24–160 px');
  need(Array.isArray(edge)&&edge.length===2&&edge.every(p=>Array.isArray(p)&&p.length===2&&num(p[0],rect[0]+1,rect[2]-1)&&num(p[1],rect[1]+1,rect[3]-1)), 'edge points must be ordered [x,y] image pixel-edge coordinates inside their rectangle');
  const [[ax,ay],[bx,by]]=edge,dx=bx-ax,dy=by-ay,m=Math.hypot(dx,dy),s=Math.min(Math.abs(dx),Math.abs(dy))/Math.max(Math.abs(dx),Math.abs(dy));
  need(m>=12&&num(s,.08,.60),'use a slanted non-diagonal edge at least 12 px long (minor/major 0.08–0.60); do not use a straight image row or column');
  const nx=-dy/m,ny=dx/m,tx=dx/m,ty=dy/m,cx=(ax+bx)/2,cy=(ay+by)/2;
  // Use only the fully supported normal band over the whole marked segment.
  need(edge.every(([x,y])=>num(x-8*Math.abs(nx),rect[0]+.5,rect[2]-.5)&&num(x+8*Math.abs(nx),rect[0]+.5,rect[2]-.5)&&
    num(y-8*Math.abs(ny),rect[1]+.5,rect[3]-.5)&&num(y+8*Math.abs(ny),rect[1]+.5,rect[3]-.5)),
    'keep the entire measured edge segment plus its ±8 px normal band inside the mark rectangle');
  return {rect,edge,nx,ny,tx,ty,cx,cy,half:m/2};
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','transfer','title','viewport','clock','roles','windows','frames','limits'],
    ['format','transfer','title','viewport','clock','roles','windows','frames'],need,'rack brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],64,1280)&&int(q.viewport[1],48,720),'use exact viewport 64–1280 × 48–720');
  const [w,h]=q.viewport;
  const clock=fields(q.clock,['source','num','den'],['source','num','den'],need,'source frame clock');
  need(ident(clock.source)&&int(clock.num,1,120000)&&int(clock.den,1,10000)&&gcd(clock.num,clock.den)===1&&num(clock.num/clock.den,1,120),
    'clock source and reduced rational 1–120 frames/s required');
  const roles=fields(q.roles,['near','far','control'],['near','far','control'],need,'role aliases');
  need(Object.values(roles).every(ident)&&new Set(Object.values(roles)).size===3,'use distinct named near, far and stationary control details');
  const windows=fields(q.windows,['near','transfer','far'],['near','transfer','far'],need,'native sampling windows');
  const tagged=new Map();
  let prev=-1;
  for(const phase of ['near','transfer','far']){
    const group=windows[phase];
    need(Array.isArray(group)&&group.length>=(phase==='transfer'?1:2)&&group.length<=8,'declare 2–8 frames per hold and 1–8 transfer frames');
    for(const f of group){need(int(f,0,1e8)&&f>prev,'explicit unique frame indices in strictly ordered near, transfer, far windows required');tagged.set(f,phase);prev=f;}
  }
  const policy={sharpMin:.23,softMax:.16,dominanceMin:.08,controlMin:.20,controlDriftMax:.055,
    maxReverse:.035,minContrast:.22,maxPlateauNoise:.028,maxOffsetPx:.36,...fields(q.limits??{},['sharpMin','softMax','dominanceMin','controlMin',
      'controlDriftMax','maxReverse','minContrast','maxPlateauNoise','maxOffsetPx'],[],need,'evidence limits')};
  need(num(policy.sharpMin,.14,.475)&&num(policy.softMax,.055,.26)&&policy.softMax<policy.sharpMin&&num(policy.dominanceMin,.025,.32)&&
    num(policy.controlMin,.14,.45)&&num(policy.controlDriftMax,.006,.12)&&num(policy.maxReverse,0,.12)&&num(policy.minContrast,.12,.75)&&
    num(policy.maxPlateauNoise,.006,.065)&&num(policy.maxOffsetPx,.15,.65),'invalid or overly loose/degenerate edge and editorial evidence policy');
  need(Array.isArray(q.frames)&&q.frames.length<=tagged.size&&q.frames.length*w*h<=5_500_000,'supply only requested frames and at most 5.5 million decoded source pixels');
  const frameBy=new Map(),sampleData=[];
  for(const a of q.frames){
    const row=fields(a,['frame','png','image','sha256','marks'],['frame','sha256','marks'],need,'frame');
    need(tagged.has(row.frame)&&!frameBy.has(row.frame),'duplicate/unplanned source frame');
    need(typeof row.sha256==='string'&&digestRE.test(row.sha256),'supply actual original PNG SHA-256 per frame');
    need((typeof row.png==='string'&&row.image===undefined)||(row.png===undefined&&int(row.image,1,12)),'provide actual png bytes OR one original MCP image index');
    const marks=fields(row.marks,Object.values(roles),Object.values(roles),need,'named detail marks'),steps={};
    for(const [scope,id] of Object.entries(roles))steps[scope]=geometry(marks[id],w,h,need);
    const rects=Object.values(steps).map(s=>s.rect);
    need(rects.every((r,i)=>rects.slice(i+1).every(s=>!overlaps(r,s))),'near, far and control rectangles must not overlap');
    const pic=decodeSdrProofPicture(row,w,h,images,need);
    need(pic.sourceSha256===row.sha256,'source PNG digest differs from its declared identity for frame '+row.frame);
    const decodedSha256=sha(pic.rgb);
    const z={frame:row.frame,imageSha256:pic.sourceSha256,decodedSha256,steps,rgb:pic.rgb};
    frameBy.set(row.frame,z);
    sampleData.push({frame:row.frame,imageSha256:pic.sourceSha256,decodedSha256,marks:row.marks});
  }
  const inputSha256=digest({format,transfer:q.transfer,title:q.title,viewport:q.viewport,clock,roles,windows,policy,
    samples:sampleData.sort((a,b)=>a.frame-b.frame)});
  return {w,h,title:q.title,clock,roles,windows,tagged,policy,frameBy,inputSha256};
}

function crossing(seq,level){
  for(let i=1;i<seq.length;i++)if(seq[i-1]<level&&seq[i]>=level){
    return -8+(i-.5+(level-seq[i-1])/(seq[i]-seq[i-1]))*.25;
  }
  return null;
}
function edgeMeasure(fr,w,mark,p){
  const {rect,nx,ny,tx,ty,cx,cy,half}=mark,n=64,counts=new Uint32Array(n),sums=new Float64Array(n),lo=[],hi=[];
  let clipped=0,totalPlateau=0;
  for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++){
    const dx=x+.5-cx,dy=y+.5-cy,d=nx*dx+ny*dy,t=tx*dx+ty*dy;
    if(Math.abs(t)>half||d < -8||d>=8)continue;
    const b=Math.floor((d+8)*4),k=(y*w+x)*3,v=luminance(fr.rgb,k);
    counts[b]++;sums[b]+=v;
    if(Math.abs(d)>=6.25){
      (d<0?lo:hi).push(v);
      if(v<.002||v>.984)clipped++;
      totalPlateau++;
    }
  }
  const binsMin=Math.min(...counts),f={binsMin,contrast:null,offsetPx:null,widthPx:null,mtf50:null,plateauNoise:null,undersampled:false};
  const fail=reason=>({state:'unmeasurable',reason,...f});
  if(binsMin<3||lo.length<12||hi.length<12){f.undersampled=true;return fail('edge_phases_undersampled');}
  const low=mean(lo),high=mean(hi),contrast=high-low;
  f.contrast=r5(contrast);
  if(contrast<p.minContrast)return fail(contrast<0?'edge_bright_side_reversed':'edge_contrast_insufficient');
  const dev=(a,m)=>Math.sqrt(mean(a.map(v=>(v-m)**2))),noise=Math.max(dev(lo,low),dev(hi,high));
  f.plateauNoise=r5(noise);
  if(clipped/totalPlateau>.1)return fail('edge_plateau_clipped');
  if(noise>p.maxPlateauNoise)return fail('edge_plateau_not_flat');
  const norm=Array.from(sums,(s,i)=>(s/counts[i]-low)/contrast);
  const smooth=norm.map((v,i)=>.75*v+.125*((norm[i-1]??v)+(norm[i+1]??v)));
  const x10=crossing(smooth,.10),x50=crossing(smooth,.5),x90=crossing(smooth,.90);
  if(x50===null||x10===null||x90===null||!(x10<x50&&x50<x90))return fail('edge_spread_not_bracketed');
  f.offsetPx=r5(x50);f.widthPx=r5(x90-x10);
  if(Math.abs(x50)>p.maxOffsetPx)return fail('edge_off_declared_line');
  let backwards=0,ringing=0;
  for(let i=1;i<n;i++)backwards+=Math.max(0,smooth[i-1]-smooth[i]);
  for(const v of smooth)ringing=Math.max(ringing,-v,v-1);
  if(backwards>.20||ringing>.13)return fail('edge_spread_oscillatory_or_multiple');
  const lsf=smooth.slice(1).map((v,i)=>{
    const x=-8+(i+1)*.25;
    const a=Math.max(0,(Math.abs(x)-5)/3),taper=.5*(1+Math.cos(Math.PI*a));
    return (v-smooth[i])*taper;
  });
  const dc=lsf.reduce((a,b)=>a+b,0);
  if(dc<.75||dc>1.25)return fail('edge_energy_outside_band');
  let last=1;
  for(let i=1;i<=500;i++){
    const freq=i/1000,step=Math.PI*.5*freq;
    let a=0,b=0;
    for(let j=0;j<lsf.length;j++){a+=lsf[j]*Math.cos(step*j);b+=lsf[j]*Math.sin(step*j);}
    const v=Math.hypot(a,b)/dc;
    if(v<=.5){
      const mtf50=(i-1+(last-.5)/(last-v))/1000;
      return {state:'measured',...f,mtf50:r5(mtf50),crossing:'within_sampled_band',value:mtf50};
    }
    last=v;
  }
  // Strong enough to exceed any allowed sharp threshold; never estimate an above-Nyquist value.
  return {state:'measured',...f,mtf50:null,crossing:'at_least_nyquist',value:.5};
}
function metricPublic(v){const {value,...rest}=v;return rest;}

const steps=['near','far','control'];
const titleText='Run the public schema, declare the unaltered sample schedule and named checks, then inspect the first refused frame before trying another original capture.';
function calculate(b){
  const reasons=[],byFrame=new Map(),seen=new Set(),{policy:p}=b;
  let baseline=null;
  for(const [frame,phase] of b.tagged){
    const r=b.frameBy.get(frame),row={frame,phase,state:'unmeasurable',roles:{},issues:[],imageSha256:null,decodedSha256:null,delta:null};
    const issue=(id,focus)=>row.issues.push(focus?{id,role:b.roles[focus]}:{id});
    byFrame.set(frame,row);
    if(!r){issue('missing_declared_frame');reasons.push(frame);continue;}
    row.imageSha256=r.imageSha256;row.decodedSha256=r.decodedSha256;
    if(seen.has(r.decodedSha256))issue('decoded_frame_reused');
    seen.add(r.decodedSha256);
    const measures=Object.fromEntries(steps.map(key=>[key,edgeMeasure(r,b.w,r.steps[key],p)]));
    for(const [key,m] of Object.entries(measures)){
      row.roles[b.roles[key]]=metricPublic(m);
      if(m.state!=='measured')issue(m.reason,key);
    }
    const {near,far,control}=measures;
    if(control.state==='measured'){
      const baselineFrame=b.windows.near[0];
      if(frame===baselineFrame)baseline=control;
      if(control.crossing!=='within_sampled_band')issue('control_above_band_cannot_measure_drift','control');
      if(control.value<p.controlMin)issue('stationary_control_too_soft','control');
      if(frame!==baselineFrame&&!baseline)issue('stationary_control_baseline_unavailable','control');
      if(baseline&&(Math.abs(control.value-baseline.value)>p.controlDriftMax||
        Math.abs(control.contrast-baseline.contrast)>.08||Math.abs(control.offsetPx-baseline.offsetPx)>.3))issue('stationary_control_drift','control');
    }
    if(near.state==='measured'&&far.state==='measured'){
      row.delta=r5(far.value-near.value);
      row.deltaSaturated=near.crossing==='at_least_nyquist'||far.crossing==='at_least_nyquist';
      // A sharp/soft hold can use a saturated sharp lower bound. Transfer
      // monotonic comparisons would need the unmeasured true delta.
      if(phase!=='transfer'){
        const winning=phase,losing=phase==='near'?'far':'near';
        if(measures[winning].value<p.sharpMin)issue('intended_detail_too_soft',winning);
        if(measures[losing].value>p.softMax)issue('other_detail_not_soft',losing);
        if(measures[winning].value-measures[losing].value<p.dominanceMin)issue('insufficient_selective_detail',winning);
      }
    }
    row.state=row.issues.length?'failed':'checked';
    if(row.issues.length)reasons.push(frame);
  }
  const bridge=[b.windows.near.at(-1),...b.windows.transfer,b.windows.far[0]].map(frame=>byFrame.get(frame));
  let prev=null,lastNearDominant=null,firstFarDominant=null;
  for(const row of bridge){
    if(row.delta===null){prev=null;continue;}
    if(row.deltaSaturated){
      row.issues.push({id:'transfer_order_unmeasurable_above_sample_band'});row.state='failed';if(!reasons.includes(row.frame))reasons.push(row.frame);
    }
    if(prev&&prev.delta-row.delta>p.maxReverse+1e-10){
      row.issues.push({id:'transfer_reverses_at_sample',previousFrame:prev.frame});row.state='failed';if(!reasons.includes(row.frame))reasons.push(row.frame);
    }
    if(row.delta<0&&firstFarDominant===null)lastNearDominant=row.frame;
    else if(row.delta>0&&firstFarDominant===null)firstFarDominant=row.frame;
    if(row.delta<0&&firstFarDominant!==null){
      row.issues.push({id:'focus_dominance_returned_after_crossover',previousFarFrame:firstFarDominant});row.state='failed';if(!reasons.includes(row.frame))reasons.push(row.frame);
    }
    prev=row;
  }
  reasons.sort((a,b)=>a-b);
  const state=reasons.length?'blocked':'sampled_rack_proof_ready',transition={lastNearDominant,firstFarDominant,
    bracketOnly:true,unmeasuredFramesAreNotProof:true};
  const summary={state,reason:reasons.length?'selective_focus_or_control_evidence_incomplete':null,
    inputSha256:b.inputSha256,coverage:{declared:b.tagged.size,present:b.frameBy.size,checked:b.tagged.size-reasons.length},
    failed:reasons,transition,earliestIssue:reasons.length?byFrame.get(reasons[0]).issues[0]:null,
    next:reasons.length?'Inspect the earliest failed native frame. Preserve the author’s thresholds and acquire the named missing/ambiguous samples or retake the rack.':null,limits,...meta()};
  return {b,summary,byFrame,portable:null,strip:null};
}
function makeStrip(v){
  if(v.strip)return v.strip;
  const b=v.b,transition=v.summary.transition;
  const chosen=[...new Set([b.windows.near[0],b.windows.near.at(-1),
    transition.lastNearDominant??b.windows.transfer[0],transition.firstFarDominant??b.windows.transfer.at(-1),
    b.windows.far[0],b.windows.far.at(-1),v.summary.failed[0]].filter(x=>b.frameBy.has(x)))].sort((a,b)=>a-b).map(f=>b.frameBy.get(f));
  if(!chosen.length)return null;
  const gutter=3,cellW=Math.max(...chosen.flatMap(f=>steps.map(k=>sw(f.steps[k].rect)))),
    cellH=Math.max(...chosen.flatMap(f=>steps.map(k=>sh(f.steps[k].rect))));
  const w=(cellW+gutter)*chosen.length+gutter,h=(cellH+gutter)*steps.length+gutter;
  const rgb=Buffer.alloc(w*h*3,20),tiles=[];
  chosen.forEach((f,col)=>steps.forEach((k,row)=>{
    const [l,t,r,d]=f.steps[k].rect,x=gutter+col*(cellW+gutter),y=gutter+row*(cellH+gutter);
    for(let j=0;j<d-t;j++)f.rgb.copy(rgb,((y+j)*w+x)*3,((t+j)*b.w+l)*3,((t+j)*b.w+r)*3);
    tiles.push({frame:f.frame,role:b.roles[k],source:[l,t,r,d],strip:[x,y,x+r-l,y+d-t],sourceSha256:f.imageSha256});
  }));
  const bytes=encodeSdrProofRgb(w,h,rgb);
  v.strip={bytes,sha256:sha(bytes),tiles,viewport:[w,h]};
  return v.strip;
}
function seal(v){
  if(v.summary.state!=='sampled_rack_proof_ready')return null;
  if(v.portable)return v.portable;
  const {b,summary}=v,z=makeStrip(v);
  const body={format:proof,state:summary.state,title:b.title,inputSha256:b.inputSha256,clock:b.clock,
    roleDetails:b.roles,limits,method,criteria:b.policy,sampleWindows:b.windows,coverage:summary.coverage,
    cutNote:{kind:'sampled-focus-dominance-bracket',nativeSource:b.clock.source,clock:b.clock,
      latestMeasuredNearDominant:summary.transition.lastNearDominant,earliestMeasuredFarDominant:summary.transition.firstFarDominant,
      use:'Annotate review at these source frames only. No inferred switch frame or permission to retime.'},
    sourceLedger:[...v.byFrame.values()],proofStrip:{sha256:z.sha256,viewport:z.viewport,bytes:z.bytes.length,tiles:z.tiles,
      policy:'exact unscaled native RGB crops; no grade, sharpen or overlays on source pixels'},...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original rackDailies.plan receipt from this run');return r.v;
  }
  function schema(){return {format,brief:{required:['format','transfer','title','viewport','clock','roles','windows','frames'],optional:['limits'],
    transfer:'srgb. Exact opaque 8-bit RGB/RGBA PNG only; no rescale or ICC/gamma/profile translation. viewport [width,height] 64–1280 × 48–720.',
    title:'Short ASCII title. No embedded paths.',
    clock:'{source:short identifier,num,den} reduced rational frames per second, 1–120. Frame identifiers are original native integers.',
    roles:'{near,far,control} with three distinct names for the actual repeatedly marked details. Control is an independently chosen stationary depth/detail expected unchanged, not an input compared to itself.',
    windows:'{near:[original frame indices],transfer:[...],far:[...]} exact declared ordered discrete samples. 2–8 per hold and 1–8 during transfer; leave unprovided declared samples missing, not renumbered.',
    frames:'Each {frame,sha256,png OR image,marks:{[role]:{rect:[L,T,R,B],edge:[[x,y],[x,y]]}}}. Exact original PNG byte ID, opaque sRGB8 (or original MCP attachment). Rects 24–160 px, half-open, mutually disjoint. Endpoints signed toward brighter by normal [-dy,dx], center of first pixel [.5,.5]. Same authored edge per role across all native frames. Fully supported ±8 px normal band over marked ≥12 px segment; minor/major slope 0.08–0.60. Each required sample needs marks for all three details.',
    limits:'{sharpMin=.23,softMax=.16,dominanceMin=.08,controlMin=.20,controlDriftMax=.055,maxReverse=.035,minContrast=.22,maxPlateauNoise=.028,maxOffsetPx=.36}; first six are cycles per image pixel, last three minimum linear luma gap, maximum plateau standard deviation, max declared edge offset px. All frozen before first evaluation.'},
    method,workflow:['rackDailies.plan','rackDailies.inspect','rackDailies.render','rackDailies.handoff','rackDailies.wirePage','rackDailies.check'],
    success:'sampled_rack_proof_ready. Pixel evidence only; real visible optical focus and timing between supplied samples not claimed.',next:titleText,limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,frame){
    const row=get(o).byFrame.get(frame);
    return row?{...structuredClone(row),...meta()}:{state:'blocked',reason:'frame_not_in_frozen_sample_schedule',...meta()};
  }
  function render(o){
    const v=get(o),z=makeStrip(v);
    if(!z)return {state:'blocked',reason:'no_supplied_pixels',image:null,...meta()};
    const data=z.bytes.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+data.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    const diagnosticOnly=v.summary.state!=='sampled_rack_proof_ready';
    images.push({data,mimeType:'image/png',via:'supplied-sdr-rack-proof',note:diagnosticOnly?
      'Unscaled supplied edge strips; incomplete or failed focus evidence, diagnostics only.':
      'Unscaled supplied edge strips; sampled coded detail only, not runtime or human approval.'});
    return {state:diagnosticOnly?'diagnostic_only':'sampled_rack_proof_ready',image:images.length,viewport:z.viewport,sha256:z.sha256,
      bytes:z.bytes.length,tiles:structuredClone(z.tiles),diagnosticOnly,...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'all_declared_focus_and_control_witnesses_must_pass',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'all_declared_focus_and_control_witnesses_must_pass',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'all_declared_focus_and_control_witnesses_must_pass',...meta()};
  }
  return {globals:{rackDailies:{schema,plan,inspect,render,handoff,wirePage,check}}};
}
