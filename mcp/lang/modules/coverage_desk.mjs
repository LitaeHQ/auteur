// Select native source angles from actual supplied pixels, not synthetic camera state or live media.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSuppliedRGB,opaqueRGBA} from '../supplied-raster.mjs';
import {markerComponents} from '../marker-components.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';
import {exportEditorialOtio} from './turnover.mjs';

export const FORMAT='auteur.witnessed-coverage/1';
const KIND='auteur.witnessed-coverage-brief/1',TAG='AUTEUR OFFLINE MULTI-ANGLE NATIVE EDIT FROM SUPPLIED PIXELS; NOT GAME CAPTURE.';
const tags=['actual angle coverage','native frame edit','image signal','screen direction','heldout cue','editable cut','offline'];
export const api=[
  {name:'coverageDesk.plan',sig:'coverageDesk.plan({format,name?,size,rate,output,angles,beats,cutFrames,rules,witnesses,expectedKey?})',
    returns:'{state,reason?,editKey?,schedule?,checks?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Select a global native multi-angle schedule from independently supplied RGB pictures and actual compact role marks; honor exact cue holds, framing and minimum shot durations plus actual pre/post cut screen direction. Freeze the fit-only schedule, then require separate source-matched held-out picture witnesses before any editable output.',
    example:'return coverageDesk.plan(spec)'},
  {name:'coverageDesk.frame',sig:'coverageDesk.frame(original,outputFrame,{attach?})',
    returns:'{state,outputFrame,angle,sourceFrame,fit,cuts,witnesses,images?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Inspect the selected exact source frame, its actual fit measurements and independently supplied held-out picture(s). A failed witness is diagnostic only.',
    example:'const p=coverageDesk.plan(spec); return coverageDesk.frame(p,spec.witnesses[0].outputFrame)'},
  {name:'coverageDesk.handoff',sig:'coverageDesk.handoff(original)',
    returns:'{state,editKey,clock,shots,bindings,turnover,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Emit verified checked exact native addresses and an ordinary hard-cut editable turnover only after the whole schedule passes separate witnesses. Does not move, warp, repeat, grade or retime source pictures.',
    example:'const p=coverageDesk.plan(spec); return coverageDesk.handoff(p)'},
];
const MAX=5*1024*1024,OUT=8*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const R=x=>+x.toFixed(7)||0,own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const scope=()=>({format:FORMAT,source:'supplied-aligned-native-angle-and-independent-picture-signals',executed:false,visualConfirmed:null,
  acquisitionVerified:null,worldAxisVerified:null,semanticReadability:null});
const delta=(a,i,b,j)=>Math.max(Math.abs(a[i]-b[j]),Math.abs(a[i+1]-b[j+1]),Math.abs(a[i+2]-b[j+2]));
function rec(x,keys,need,name){
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(x),ks=Reflect.ownKeys(x),v=Object.create(null);
  need((!p||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.length<=keys.length,'invalid '+name+' record');
  for(const k of ks){const d=own(x,k);need(typeof k==='string'&&keys.includes(k)&&data(d),'unexpected '+name+' field');v[k]=d.value;}
  return v;
}
function list(x,lo,hi,need,name){
  need(!isProxy(x)&&Array.isArray(x)&&int(x.length,lo,hi),'invalid '+name+' count');
  const ks=Reflect.ownKeys(x);need(ks.pop()==='length'&&ks.length===x.length,'use dense '+name+' array');
  return ks.map((k,i)=>{const d=own(x,k);need(k===String(i)&&data(d),'unexpected '+name+' entry');return d.value;});
}
function tuple(x,n,lo,hi,need,label,fn=num){
  const v=list(x,n,n,need,label);need(v.every(a=>fn(a,lo,hi)),'invalid '+label+' range');return v;
}
function rate(x,need){
  const [num,den]=tuple(x,2,1,100000,need,'source rational rate',int);
  need(num/den>=8&&num/den<=120,'native rate must be 8–120 fps');
  let a=num,b=den;while(b)[a,b]=[b,a%b];
  return {num:num/a,den:den/a};
}
function region(x,w,h,need,name){
  const r=list(x,4,4,need,name);
  need(r.every((v,i)=>int(v,0,i%2?h:w))&&r[0]<r[2]&&r[1]<r[3],'invalid '+name);
  return r;
}
function view(q,a,t){return q.byId.get(a)?.rows[t-q.byId.get(a).atFrame]??null;}
function read(raw,need){
  const q=rec(raw,['format','name','size','rate','output','angles','beats','cutFrames','rules','witnesses','expectedKey'],need,'coverage brief'),
    {name='Supplied native coverage'}=q;
  need(q.format===KIND&&(q.expectedKey===undefined||isHash(q.expectedKey))&&
    typeof name==='string'&&name.length>0&&name.length<=90&&name.trim()===name&&!/[\x00-\x1f\x7f]/.test(name),'unsupported brief, name or expected digest');
  const [w,h]=tuple(q.size,2,16,480,need,'source raster',int),nativeRate=rate(q.rate,need),budget={left:MAX};
  need(w*h<=45000,'raster too large for bounded multi-angle audition');
  const {startFrame,exclusiveEnd}=rec(q.output,['startFrame','exclusiveEnd'],need,'exact output clock');
  need(int(startFrame,0,50000000)&&int(exclusiveEnd,startFrame+4,startFrame+48),'invalid output frame range');
  const r=rec(q.rules,['markTolerance8','minShot','maxCuts','cutCost','directionRoles','minStepPx','maxDirectionDeg','maxSpeedRatio','maxCenterJumpPx'],need,'cut rules'),
    {markTolerance8=7,minShot=2,maxCuts=6,cutCost=20,minStepPx=.45,maxDirectionDeg=40,maxSpeedRatio=3,maxCenterJumpPx=100}=r;
  need(int(markTolerance8,0,26)&&int(minShot,2,14)&&int(maxCuts,1,8)&&int(cutCost,0,10000)&&num(minStepPx,.1,8)&&
    num(maxDirectionDeg,3,150)&&num(maxSpeedRatio,1,10)&&num(maxCenterJumpPx,2,800),'invalid shot fit or actual screen-direction rules');
  const directionRoles=list(r.directionRoles,1,3,need,'actual moving direction markers');
  need(directionRoles.every(id)&&new Set(directionRoles).size===directionRoles.length,'invalid or duplicate direction role');
  const rules={markTolerance8,minShot,maxCuts,cutCost,directionRoles,minStepPx,maxDirectionDeg,maxSpeedRatio,maxCenterJumpPx};
  const angles=list(q.angles,2,6,need,'source angles').map(o=>{
    const a=rec(o,['id','rate','atFrame','signals','frames'],need,'source angle'),{id:k,atFrame}=a,c=rate(a.rate,need);
    need(id(k)&&int(atFrame,0,50000048)&&c.num===nativeRate.num&&c.den===nativeRate.den,'angle ID, exact global anchor or native rate differs');
    const marks=list(a.signals,1,12,need,'angle fit marks').map(o=>{
      const v=rec(o,['role','rgb'],need,'actual fit mark');
      need(id(v.role),'invalid fit mark role');
      return {id:v.role,rgb:tuple(v.rgb,3,0,255,need,'marker RGB signature',int)};
    });
    need(new Set(marks.map(m=>m.id)).size===marks.length&&
      marks.every((m,i)=>marks.slice(0,i).every(x=>delta(m.rgb,0,x.rgb,0)>2*markTolerance8)),
      'angle fit mark role or color tolerance overlaps another');
    const rows=list(a.frames,2,48,need,'consecutive supplied angle pictures').map((x,i)=>{
      const p=rec(x,['sourceFrame','png','rgb8'],need,'original source frame');
      need(int(p.sourceFrame,0,2100000),'invalid original picture frame');
      const f=decodeSuppliedRGB(p,w,h,budget,need),rgbSha256=sha(f.rgb);
      return {sourceFrame:p.sourceFrame,outputFrame:atFrame+i,...f,rgbSha256};
    });
    const first=rows[0].sourceFrame;
    need(rows.every((x,j)=>x.sourceFrame===first+j),'source angle must supply ordered consecutive originals');
    return {id:k,atFrame,marks,rows,first,end:first+rows.length};
  });
  const byId=new Map(angles.map(a=>[a.id,a]));
  need(byId.size===angles.length&&angles.reduce((a,b)=>a+b.rows.length,0)*w*h<=6500000,'duplicate angle or work budget');
  const beats=list(q.beats,1,16,need,'coverage beats').map(o=>{
    const b=rec(o,['id','from','exclusiveEnd','allow','requirements','hold','costs'],need,'coverage beat'),
      {id:k,from,exclusiveEnd:end,hold=false}=b;
    need(id(k)&&int(from,startFrame,exclusiveEnd-1)&&int(end,from+1,exclusiveEnd)&&typeof hold==='boolean','invalid beat address or hold');
    const allow=list(b.allow,1,angles.length,need,'permitted angles');
    need(allow.every(i=>byId.has(i))&&new Set(allow).size===allow.length,'unavailable or duplicate allowed angle');
    const costs=rec(b.costs??{},allow,need,'author angle preferences');
    need(Object.values(costs).every(v=>int(v,0,100000)),'invalid author preference');
    const requirements=list(b.requirements,1,6,need,'beat picture requirements').map(x=>{
      const f=rec(x,['role','region','minPixels','goal','weight'],need,'required observed role'),
        {role,minPixels=6,weight=0}=f;
      need(id(role)&&int(minPixels,5,220)&&int(weight,0,20)&&(f.goal!==undefined||weight===0),'invalid required role or framing weight');
      const rect=region(f.region,w,h,need,'fit viewport region'),goal=f.goal===undefined?null:tuple(f.goal,2,0,480,need,'framing goal');
      need(!goal||goal[0]>=rect[0]&&goal[0]<=rect[2]&&goal[1]>=rect[1]&&goal[1]<=rect[3],'framing goal outside required aperture');
      return {role,rect,minPixels,goal,weight};
    });
    need(new Set(requirements.map(x=>x.role)).size===requirements.length,'duplicate required role');
    return {id:k,from,exclusiveEnd:end,hold,allow,costs,requirements};
  });
  need(new Set(beats.map(x=>x.id)).size===beats.length&&beats[0].from===startFrame&&beats.at(-1).exclusiveEnd===exclusiveEnd&&
    beats.every((x,i)=>!i||x.from===beats[i-1].exclusiveEnd),'native beats must cover every output frame once in chronological order');
  const cutFrames=list(q.cutFrames,1,30,need,'authorized native cut addresses');
  need(cutFrames.every((x,i)=>int(x,startFrame+1,exclusiveEnd-1)&&(!i||x>cutFrames[i-1])),'cut frames must be unique ordered addresses inside the edit');
  const witnesses=list(q.witnesses,1,12,need,'heldout pictures').map(o=>{
    const f=rec(o,['id','outputFrame','angles'],need,'independently observed picture check'),{id:k,outputFrame}=f;
    need(id(k)&&int(outputFrame,startFrame,exclusiveEnd-1),'invalid withheld picture address');
    const offer=rec(f.angles,angles.map(a=>a.id),need,'independent angle witness pictures');
    need(Object.keys(offer).length>=1,'need at least one actual withheld picture');
    const entries=Object.fromEntries(Object.entries(offer).map(([v,x])=>{
      const a=rec(x,['sourceFrame','png','rgb8','rect','rgb','tolerance8','minPixels','maxCenterDriftPx','maxCountDelta'],need,'actual withheld cue'),
        {sourceFrame,tolerance8=7,minPixels=6,maxCenterDriftPx=.7,maxCountDelta=6}=a;
      const orig=view({byId},v,outputFrame),square=region(a.rect,w,h,need,'heldout signal region'),rgb=tuple(a.rgb,3,0,255,need,'independent witness cue color',int);
      need(orig&&sourceFrame===orig.sourceFrame&&int(tolerance8,0,25)&&int(minPixels,4,500)&&num(maxCenterDriftPx,.1,4)&&int(maxCountDelta,0,60)&&
        byId.get(v).marks.every(m=>delta(m.rgb,0,rgb,0)>tolerance8+markTolerance8),'wrong original frame or ambiguous overlap with a fitting color');
      const f=decodeSuppliedRGB(a,w,h,budget,need),digest=sha(f.rgb);
      need(digest!==orig.rgbSha256,'an identical decoded source image is not independent withheld evidence');
      return [v,{sourceFrame,...f,rgbSha256:digest,rect:square,signature:rgb,tolerance8,minPixels,maxCenterDriftPx,maxCountDelta}];
    }));
    return {id:k,outputFrame,angles:entries};
  });
  need(new Set(witnesses.map(v=>v.id)).size===witnesses.length,'duplicate witness names');
  return {w,h,name,clock:{...nativeRate,startFrame,exclusiveEnd},angles,byId,beats,cutFrames,rules,witnesses,expectedKey:q.expectedKey};
}
function measureFit(q){
  for(const a of q.angles)for(const r of a.rows)r.features=markerComponents(r.rgb,a.marks,r.sourceFrame,q.w,q.h,
    {tolerance8:q.rules.markTolerance8,minPixels:5,maxPixels:240,maxDiameter:24,minFill:.38});
}
function fitCell(q,a,t,b){
  const r=view(q,a,t);
  if(!r)return {pass:false,reason:'native_angle_frame_missing'};
  if(!b.allow.includes(a))return {pass:false,reason:'angle_not_allowed_for_cue'};
  const rows=[];let cost=b.costs[a]??0;
  for(const k of b.requirements){
    const p=r.features.points[k.role],d=r.features.diagnostic[k.role],box=d?.bbox;
    if(!p||!box||d.count<k.minPixels)return {pass:false,reason:'required_role_not_observed',role:k.role};
    if(box[0]<k.rect[0]||box[1]<k.rect[1]||box[2]>k.rect[2]||box[3]>k.rect[3])
      return {pass:false,reason:'actual_role_outside_required_region',role:k.role};
    const drift=k.goal?Math.hypot(p[0]-k.goal[0],p[1]-k.goal[1]):0;
    cost+=Math.round(drift*k.weight);
    rows.push({role:k.role,center:p,pixels:d.count,bounds:box,goalDeviationPx:R(drift)});
  }
  return {pass:true,cost,observed:rows};
}
function edge(q,from,to,t){
  const u=[view(q,from,t-2),view(q,from,t-1),view(q,to,t),view(q,to,t+1)],r=q.rules,signals=[];
  for(const k of r.directionRoles){
    const P=u.map(v=>v?.features.points[k]??null);
    if(P.some(x=>x===null))return {pass:false,reason:'cut_direction_signal_unobserved',role:k};
    const a=P[1].map((v,i)=>v-P[0][i]),b=P[3].map((v,i)=>v-P[2][i]),sa=Math.hypot(...a),sb=Math.hypot(...b);
    const jump=Math.hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]),step=Math.min(sa,sb);
    const degrees=step?Math.acos(Math.max(-1,Math.min(1,(a[0]*b[0]+a[1]*b[1])/(sa*sb))))*180/Math.PI:null;
    const ratio=step?Math.max(sa,sb)/step:null;
    const d={role:k,fromStepsPx:a.map(R),toStepsPx:b.map(R),degrees:degrees===null?null:R(degrees),
      speedRatio:ratio===null?null:R(ratio),centerJumpPx:R(jump)};
    if(step<r.minStepPx)return {pass:false,reason:'cut_direction_motion_too_weak',signal:d};
    if(degrees>r.maxDirectionDeg+1e-8)return {pass:false,reason:'actual_screen_direction_flips',signal:d};
    if(ratio>r.maxSpeedRatio+1e-8||jump>r.maxCenterJumpPx+1e-8)return {pass:false,reason:'actual_cut_motion_or_center_discontinuity',signal:d};
    signals.push(d);
  }
  return {pass:true,atFrame:t,from,to,signals};
}
function solve(q){
  measureFit(q);
  const a=[...q.angles].sort((a,b)=>a.id<b.id?-1:1),r=q.rules,reasons={},rejectedArcs=[],edges=new Map(),cells=[];
  let S=new Map();
  const note=(k)=>{reasons[k]=(reasons[k]??0)+1;},stamp=(o)=>o.path.join('|');
  function add(H,s){
    const k=[s.angle,s.run,s.switches].join(':'),v=H.get(k);
    if(!v||s.cost<v.cost||s.cost===v.cost&&stamp(s)<stamp(v))H.set(k,s);
  }
  for(let t=q.clock.startFrame;t<q.clock.exclusiveEnd;t++){
    const b=q.beats.find(x=>x.from<=t&&t<x.exclusiveEnd),next=new Map(),row=new Map();
    for(const angle of a){
      const k=angle.id,v=fitCell(q,k,t,b);row.set(k,v);
      if(!v.pass){note(v.reason);continue;}
      if(t===q.clock.startFrame){add(next,{angle:k,run:1,switches:0,cost:v.cost,path:[k],cuts:[]});continue;}
      for(const p of S.values()){
        if(p.angle===k){add(next,{...p,run:Math.min(r.minShot,p.run+1),cost:p.cost+v.cost,path:[...p.path,k]});continue;}
        if(p.run<r.minShot||p.switches>=r.maxCuts||!q.cutFrames.includes(t)||b.hold&&t>b.from)continue;
        const id=p.angle+':'+k+':'+t;
        if(!edges.has(id)){
          const test=edge(q,p.angle,k,t);edges.set(id,test);
          if(!test.pass){note(test.reason);if(rejectedArcs.length<24)rejectedArcs.push({from:p.angle,to:k,atFrame:t,...test});}
        }
        const why=edges.get(id);
        if(why.pass)add(next,{angle:k,run:1,switches:p.switches+1,cost:p.cost+v.cost+r.cutCost,path:[...p.path,k],cuts:[...p.cuts,why]});
      }
    }
    cells.push(row);
    if(!next.size)return {candidate:null,firstBlockedFrame:t,reasons,rejectedArcs};
    S=next;
  }
  const done=[...S.values()].filter(x=>x.run>=r.minShot).sort((a,b)=>a.cost-b.cost||a.switches-b.switches||(stamp(a)<stamp(b)?-1:stamp(a)>stamp(b)?1:0));
  return done.length?{candidate:done[0],cells,reasons,rejectedArcs}:{candidate:null,firstBlockedFrame:q.clock.exclusiveEnd-1,reasons:{...reasons,
    terminal_shot_too_short:1},rejectedArcs};
}
function observation(rgb,q,o){
  const [l,t,r,b]=o.rect,k=o.signature;let pixels=0,sx=0,sy=0;
  for(let y=t;y<b;y++)for(let x=l;x<r;x++){
    if(delta(rgb,(y*q.w+x)*3,k,0)<=o.tolerance8){pixels++;sx+=x+.5;sy+=y+.5;}
  }
  return {pixels,center:pixels?[R(sx/pixels),R(sy/pixels)]:null};
}
function audit(q,picks){
  return q.witnesses.map(w=>{
    const p=picks[w.outputFrame-q.clock.startFrame],e=w.angles[p.angle],base={id:w.id,outputFrame:w.outputFrame,angle:p.angle,sourceFrame:p.frame.sourceFrame};
    if(!e)return {...base,state:'refused',reason:'selected_angle_has_no_independent_witness'};
    const source=observation(p.frame.rgb,q,e),heldout=observation(e.rgb,q,e),
      gap=source.center&&heldout.center?Math.hypot(source.center[0]-heldout.center[0],source.center[1]-heldout.center[1]):null;
    const reason=source.pixels<e.minPixels?'actual_selected_source_cue_missing':heldout.pixels<e.minPixels?'independent_picture_cue_missing':
      gap>e.maxCenterDriftPx+1e-8||Math.abs(source.pixels-heldout.pixels)>e.maxCountDelta?'independent_actual_cue_disagrees':null;
    return {...base,state:reason?'refused':'checked',reason,source,heldout,centerDriftPx:gap===null?null:R(gap),witnessSourceSha256:e.sourceSha256};
  });
}
function editorial(q,picks){
  const fps=q.clock.num/q.clock.den,shots=[];
  for(const p of picks){
    const f=p.frame,z=shots.at(-1);
    if(z?.angle===p.angle){z.outputEnd++;z.sourceEnd++;}
    else shots.push({id:'cut_'+shots.length,angle:p.angle,outputStart:f.outputFrame,outputEnd:f.outputFrame+1,
      sourceStart:f.sourceFrame,sourceEnd:f.sourceFrame+1});
  }
  const used=[...new Set(shots.map(x=>x.angle))],data={format:'auteur.editorial-turnover/1',name:q.name,globalStartFrame:q.clock.startFrame,
    edit:{fps,sources:Object.fromEntries(used.map(a=>[a,{fps,frames:q.byId.get(a).end}])),
      segments:shots.map(s=>({id:s.id,source:s.angle,outputFrames:s.outputEnd-s.outputStart,
        pins:[{at:0,frame:s.sourceStart},{at:s.outputEnd-s.outputStart,frame:s.sourceEnd}]})),
      beats:q.beats.map(b=>{
        const shot=shots.find(s=>s.outputStart<=b.from&&b.from<s.outputEnd),frame=picks[b.from-q.clock.startFrame].frame;
        return {id:b.id,segment:shot.id,atFrame:b.from-q.clock.startFrame,sourceFrame:frame.sourceFrame};
      })},
    media:Object.fromEntries(used.map(a=>[a,{file:'angle-'+a+'.mov',sourceFrame0:q.byId.get(a).first,frames:q.byId.get(a).rows.length}]))};
  const e=exportEditorialOtio(data);
  return {shots,otio:e.otio,data,report:e.report};
}
function attach(s,q,selected,witnesses,qualified){
  const imgs=[['selected',selected.rgb],...witnesses.map((x,i)=>['independent-'+i,x.rgb])];
  const bytes=imgs.map(([k,a])=>[k,encodeDepthRGBA(q.w,q.h,opaqueRGBA(a,q.w*q.h),TAG+' '+(qualified?'Qualified source picture.':'Diagnostic only.')+' '+k)]);
  const out=Object.fromEntries(bytes.map(([k,b])=>[k,{sha256:sha(b),image:null}]));
  if(!Array.isArray(s?.images)||s.images.length+imgs.length>12||
    [...s.images.map(x=>x.data?.length??0),...bytes.map(x=>4*Math.ceil(x[1].length/3))].reduce((a,b)=>a+b,0)>OUT)
    return {...out,issue:'attachment_budget'};
  for(const [k,b] of bytes){
    s.images.push({mimeType:'image/png',data:b.toString('base64'),via:'supplied-native-coverage',note:TAG+' '+k});
    out[k].image=s.images.length;
  }
  return out;
}
export function createCoverageDesk({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('coverageDesk: '+why);},saved=new WeakMap();
  function plan(raw){
    const q=read(raw,need),p=solve(q),a=p.candidate;
    if(!a)return {...scope(),state:'blocked',reason:'no_complete_native_schedule',firstBlockedFrame:p.firstBlockedFrame,
      rejections:p.reasons,rejectedCuts:structuredClone(p.rejectedArcs)};
    const picks=a.path.map((x,i)=>({angle:x,frame:view(q,x,q.clock.startFrame+i),fit:p.cells[i].get(x)})),
      witnesses=audit(q,picks),edit=editorial(q,picks);
    for(const z of edit.shots)if(!witnesses.some(w=>w.angle===z.angle&&w.outputFrame>=z.outputStart&&w.outputFrame<z.outputEnd))
      witnesses.push({id:'missing_'+z.id,state:'refused',reason:'selected_shot_has_no_independent_witness',angle:z.angle,outputFrame:z.outputStart,sourceFrame:z.sourceStart});
    const fail=witnesses.find(w=>w.state==='refused'),reason=fail?'frozen_schedule_failed_independent_witnesses':edit.report.state!=='exported'?'native_turnover_refused':null,
      state=reason?'blocked':'checked';
    const bindings=picks.map(z=>({angle:z.angle,outputFrame:z.frame.outputFrame,sourceFrame:z.frame.sourceFrame,
      sourceSha256:z.frame.sourceSha256,rgbSha256:z.frame.rgbSha256}));
    const editKey=sha(JSON.stringify({format:FORMAT,name:q.name,raster:[q.w,q.h],clock:q.clock,rules:q.rules,beats:q.beats,cutFrames:q.cutFrames,
      originals:q.angles.map(x=>({id:x.id,atFrame:x.atFrame,signals:x.marks,sources:x.rows.map(r=>[r.sourceFrame,r.sourceSha256])})),
      frozenSchedule:{shots:edit.shots,cost:a.cost,cuts:a.cuts},
      witnessSources:q.witnesses.map(w=>[w.id,w.outputFrame,Object.entries(w.angles).map(([k,{rgb,...m}])=>[k,m])]),witnesses,bindings}));
    if(q.expectedKey!==undefined&&q.expectedKey!==editKey)return {...scope(),state:'blocked',reason:'edit_key_mismatch',editKey};
    const out={...scope(),state,reason,editKey,clock:{...q.clock},schedule:structuredClone(edit.shots),cutProof:structuredClone(a.cuts),
      cost:a.cost,rejections:{...p.reasons},rejectedCuts:structuredClone(p.rejectedArcs),
      checks:{total:witnesses.length,failed:witnesses.filter(x=>x.state==='refused').length,firstFailure:fail?.reason??null,failedAt:fail?.outputFrame??null}};
    saved.set(out,{q,picks,edit,state,editKey,bindings,witnesses,cuts:a.cuts});
    return out;
  }
  function frame(original,t,options={}){
    const o=saved.get(original);need(o,'expected original same-script selected coverage evidence');
    const {attach:enabled=true}=rec(options,['attach'],need,'review options'),q=o.q;
    need(int(t,q.clock.startFrame,q.clock.exclusiveEnd-1)&&typeof enabled==='boolean','invalid exact review frame');
    const i=t-q.clock.startFrame,p=o.picks[i],w=q.witnesses.filter(e=>e.outputFrame===t).map(w=>w.angles[p.angle]).filter(Boolean);
    return {...scope(),state:o.state==='checked'?'checked_frame':'diagnostic_refusal',editKey:o.editKey,...o.bindings[i],
      fit:structuredClone(p.fit),cuts:structuredClone(o.cuts.filter(c=>c.atFrame===t)),
      witnesses:structuredClone(o.witnesses.filter(x=>x.outputFrame===t)),images:enabled?attach(s,q,p.frame,w,o.state==='checked'):null};
  }
  function handoff(original){
    const o=saved.get(original);need(o,'expected original same-script selected coverage evidence');
    if(o.state!=='checked')return {...scope(),state:'blocked',reason:'no_complete_checked_coverage_edit',editKey:o.editKey};
    return {...scope(),state:'verified',editKey:o.editKey,clock:{...o.q.clock},size:[o.q.w,o.q.h],shots:structuredClone(o.edit.shots),
      frameBindings:structuredClone(o.bindings),turnover:structuredClone(o.edit.data)};
  }
  function media(original){
    const o=saved.get(original);need(o?.state==='checked','only a fully checked coverage schedule can expose native movie bytes');
    return {picture:o.picks.map(p=>Buffer.from(p.frame.rgb)),otio:structuredClone(o.edit.otio),
      angles:Object.fromEntries(Object.keys(o.edit.data.media).map(k=>[k,o.q.byId.get(k).rows.map(f=>Buffer.from(f.rgb))]))};
  }
  return {api:{plan,frame,handoff},media};
}
export function install({GtaError,s}){return {globals:{coverageDesk:createCoverageDesk({GtaError,s}).api}};}
