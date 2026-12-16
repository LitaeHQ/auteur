// Compare frozen authored camera schedules on one native clock. No live or review promotion.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal,toWorld} from './spatial.mjs';

const tags=['cut audition','camera editorial','editorial alternatives','match on action','eyeline','same source clock','continuity','synthetic cut pairs'];
const demo='const box=(x,z)=>({pos:[x,0,z],min:[-.25,-.14,-.45],max:[.25,.14,.45]});const brief={name:"Parcel cross",fps:24,frames:24,boxes:{parcel:box(0,1.3),reader:box(1.6,1.3)},motion:{parcel:[{frame:0,pos:[-.3,0,1.3]},{frame:24,pos:[.3,0,1.3]}]},axis:["parcel","reader"],cameras:{wide:{pos:[0,-5,1.4],target:[0,0,1.4],fov:48},detail:{pos:[.3,-4.7,1.45],target:[.1,0,1.4],fov:46},side:{pos:[.4,-5.1,1.5],target:[.1,0,1.4],fov:47}},beats:[{id:"intro",atFrame:0,roles:["parcel"]},{id:"arrival",atFrame:12,roles:["parcel"],join:"cut"}],formats:{wide:{raster:[160,90]}}};const a=cutAudition.plan({brief,axisSide:"right",schedules:{first:{cameras:{intro:"wide",arrival:"detail"}},second:{cameras:{intro:"wide",arrival:"side"}}},marks:{parcel:{role:"parcel",local:[0,0,0]}},checks:{arrival:{action:{mark:"parcel"}}}});';
const finishExample="const a=cutAudition.plan({\"brief\":{\"name\":\"Gallery dialogue finish\",\"fps\":24,\"frames\":36,\"boxes\":{\"host\":{\"pos\":[-1.05,0,1.35],\"colour\":\"#e89647\",\"min\":[-0.28,-0.14,-0.48],\"max\":[0.28,0.14,0.53]},\"guest\":{\"pos\":[1.05,0,1.35],\"colour\":\"#4cc595\",\"min\":[-0.28,-0.14,-0.48],\"max\":[0.28,0.14,0.53]}},\"axis\":[\"host\",\"guest\"],\"cameras\":{\"lead\":{\"pos\":[-0.4,-5,1.51],\"target\":[-0.4,0,1.51],\"fov\":45},\"loose\":{\"pos\":[-0.43,-5.4,1.49],\"target\":[-0.43,0,1.49],\"fov\":45},\"answer\":{\"pos\":[0.4,-5,1.51],\"target\":[0.4,0,1.51],\"fov\":45}},\"beats\":[{\"id\":\"host\",\"atFrame\":0,\"roles\":[\"host\"],\"cues\":[{\"id\":\"ask\",\"frame\":14}]},{\"id\":\"answer\",\"atFrame\":22,\"roles\":[\"guest\"],\"join\":\"cut\",\"cues\":[{\"id\":\"reply\",\"frame\":27}]}],\"formats\":{\"wide\":{\"raster\":[160,90]},\"portrait\":{\"raster\":[99,176],\"maxPanUVPerS\":[0.2,0.15]}}},\"axisSide\":\"right\",\"marks\":{\"host_eye\":{\"role\":\"host\",\"local\":[0,-0.13,0.435]},\"guest_eye\":{\"role\":\"guest\",\"local\":[0.15,-0.13,0.43]}},\"checks\":{\"answer\":{\"eyeline\":{\"out\":\"host_eye\",\"in\":\"guest_eye\",\"minRoom\":0.55,\"outDirection\":\"right\"}}},\"schedules\":{\"close\":{\"cameras\":{\"host\":\"lead\",\"answer\":\"answer\"}},\"loose\":{\"cameras\":{\"host\":\"loose\",\"answer\":\"answer\"}}}});const f=cutAudition.finish(a,\"close\",{\"windows\":[{\"enter\":\"answer\",\"format\":\"portrait\",\"side\":\"outgoing\",\"spanFrames\":8,\"holdFrames\":2,\"maxDeltaUV\":[0.04,0]}]});";
export const api=[
  {name:'cutAudition.plan',sig:'cutAudition.plan({brief,axisSide,schedules,cutWindows?,marks,checks})',
    returns:'{state:"qualified_options"|"blocked",clock,options,qualified,auditionKey,visualConfirmed:null}',
    required:['state','clock','options','qualified','auditionKey','visualConfirmed'],tags,example:demo+'return a',
    summary:'Offline. Compare authored alternative Camera Editorial schedules on one scene and source clock. Check every hard cut in every delivery format for the supplied motion landmark, reciprocal gaze geometry, or both. Author-controlled cut windows; no captured media, actual gaze verdict or approval.'},
  {name:'cutAudition.cut',sig:'cutAudition.cut(original,option,enter,format,{attach?})',
    returns:'{state:"qualified"|"cut-conflict"|"blocked",cut,format,proof,picture?,auditionKey,visualConfirmed:null}',
    required:['state','auditionKey','visualConfirmed'],tags,example:demo+'return cutAudition.cut(a,"first","arrival","wide")',
    summary:'Offline. Read exact at-cut optical witnesses and, optionally, render actual previous/next integer frames in the same authored edit. Keeps an editorial rejection inspectable without creating a valid handoff.'},
  {name:'cutAudition.finish',sig:'cutAudition.finish(original,option,{windows,maxTiles?})',
    returns:'{state:"finish-qualified"|"finish-blocked"|"unchanged",reason?,baselinePackageKey,packageKey?,changes,qualified,visualConfirmed:null}',
    required:['state','baselinePackageKey','changes','qualified','visualConfirmed'],tags:[...tags,'lookroom finish','crop-only correction','eyeline rescue'],
    example:finishExample+'return f',
    summary:'Offline. Correct a named eyeline’s look-room or vertical alignment using only an authorized source-crop offset and local native fade/hold. Never change masters, acting, cut positions, cues or existing delivery limits; re-audit the complete result before allowing handoff.'},
  {name:'cutAudition.compareFinish',sig:'cutAudition.compareFinish(originalFinish,enter,format)',
    returns:'{state,baselinePackageKey,packageKey,auditionKey,eyeReadback,before,after,picture,visualConfirmed:null}',
    required:['state','baselinePackageKey','packageKey','visualConfirmed'],tags:[...tags,'lookroom finish','crop-only correction'],
    example:finishExample+'return cutAudition.compareFinish(f,"answer","portrait")',
    summary:'Offline. Render untreated/finished authored views at the same native source frame using one unchanged master camera and scene. Show the cut eye-room readings separately at their exact mathematical boundary.'},
  {name:'cutAudition.handoff',sig:'cutAudition.handoff(original,option)',
    returns:'{format:"auteur.camera-editorial/1",packageKey,clock,shots,edit,turnover,visualConfirmed:null}',
    required:['format','packageKey','edit','turnover','visualConfirmed'],tags,example:demo+'return cutAudition.handoff(a,"first")',
    summary:'Offline. Export the unchanged format-1 Camera Editorial handoff only for a named schedule that passed every declared cut and delivery gate. No linked review or capture media is promoted.'},
  {name:'cutAudition.preview',sig:'cutAudition.preview(original,option,{format,fromFrame?,toFrame?,previewFps?,strip?})',
    returns:'{state,packageKey,auditionKey,option,artifacts,visualConfirmed:null}',
    required:['state','packageKey','auditionKey','visualConfirmed'],tags,example:demo+'return cutAudition.preview(a,"first",{format:"wide"})',
    summary:'Offline. Attach Camera Editorial’s timed APNG for one named qualified option, with the original authored cuts and cues marked. The exact proof and media remain synthetic.'}
];

const flags={
  source:'authored-cut-audition-proxy',executed:false,visualConfirmed:null,gazeObserved:null,mediaVerdict:null,worldClearance:null,
  limits:'One caller-authored fixed-box scene, exact projected marks and finite synthetic samples. No articulated gaze, game pixels, motion outside declared tracks, clearance, captured footage, artist approval or promotion.'
};
const numeric=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b,
  int=(n,a,b)=>Number.isInteger(n)&&numeric(n,a,b),
  id=n=>typeof n==='string'&&/^[a-z][a-z0-9_-]{0,24}$/i.test(n)&&!(n in Object.prototype)&&n!=='then',
  digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),
  nano=v=>Math.round(v*1e9)||0,micro=v=>Math.round(v*1e6)||0,diff=(a,b)=>a.map((x,i)=>x-b[i]),
  eps=1e-8,R=Math.PI/180,norm=x=>Math.hypot(...x),
  suggestions={
    'world-mark-dwell':'Move the authored cut within its allowed window to a moving phase, or declare a different protected action mark.',
    'screen-mark-dwell':'Try a materially different camera or aspect crop; the declared world movement does not read on screen.',
    'screen-direction':'Use the other same-side camera or a different cut phase to preserve projected travel direction.',
    'screen-speed':'Find a better matched camera distance/scale or a different eligible action phase.',
    'screen-jump':'Keep the tracked mark nearer its existing screen position rather than hiding the jump with a timing offset.',
    'screen-size':'Bring one camera closer/farther or change the allowed lens so the actor does not punch abruptly in scale.',
    'world-reversal-inside-bracket':'Move the cut or shorten its native window so it does not disguise a real reverse step inside one side.',
    'screen-reversal-inside-bracket':'Use a framing/cut that does not reverse projected movement inside either native bracket.',
    'near-or-outside-mark':'Use a camera with the desired mark inside the delivered crop and positive forward depth.',
    'action-bracket':'Leave the declared number of actual outgoing and incoming native frames around this cut.',
    'unprotected-action-role':'Make the action role an authored required subject of both beats; a background role cannot supply a qualified match.',
    'unprotected-eye-role':'The outgoing speaker and incoming speaker each need to be protected in their own beat.',
    'ambiguous-look-vector':'Choose a camera with enough projected separation between the two supplied eye marks.',
    'nonreciprocal-eyelines':'Keep the speakers looking in opposite screen directions with the same authored action line.',
    'outgoing-look-direction':'Choose a view that puts the outgoing speaker’s target on its declared screen side.',
    'eye-height-jump':'Align the model eye heights in the authored delivery crop before comparing actual performer gaze.',
    'look-room':'Leave more image space in front of one or both supplied gaze directions.'
  };

export function install({globals,s,GtaError}){
  const receipts=new WeakMap(),finishes=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('cutAudition: '+why);};
  function cloneInput(v){
    let budget=5000;
    function clone(x,depth){
      need(--budget>=0&&depth<=11,'bounded acyclic own data required');
      if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number')return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'plain records or dense arrays required');
      const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x),ar=Array.isArray(x);
      if(ar)need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=32,'expected dense bounded arrays');
      else need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected a plain record');
      const pairs=keys.map((k,i)=>{
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(typeof k==='string'&&k.length<=48&&(!ar||k===String(i))&&Object.hasOwn(d,'value'),
          'data fields only, no getters or symbols');
        return [k,clone(d.value,depth+1)];
      });
      return ar?pairs.map(x=>x[1]):Object.fromEntries(pairs);
    }
    return clone(v,0);
  }
  function fields(x,keys,label){
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>!keys||keys.includes(k)),
      'invalid '+label+' fields');
    return x;
  }
  function named(x,a,b,label){
    const pairs=Object.entries(fields(x,null,label));
    need(int(pairs.length,a,b)&&pairs.every(([k])=>id(k))&&new Set(pairs.map(([k])=>k.toLowerCase())).size===pairs.length,
      label+' needs '+a+'..'+b+' distinct IDs');
    return pairs;
  }
  function requireCamera(){
    need(globals.cameraEditorial?.plan&&globals.cameraEditorial?.frame&&globals.cameraEditorial?.handoff&&globals.playblast?.sheet,
      'Camera Editorial and Playblast must be installed');
  }
  function config(input){
    const q=fields(cloneInput(input),['brief','axisSide','schedules','cutWindows','marks','checks'],'audition');
    need(q.axisSide==='left'||q.axisSide==='right','declare the permitted side of the directed action line');
    const brief=fields(q.brief,['name','fps','frames','boxes','motion','cameras','beats','formats','axis','masterMargin','cutCost'],'Camera Editorial brief'),
      {beats,fps,frames}=brief;
    const boxes=named(brief.boxes,2,12,'authored boxes'),cameras=named(brief.cameras,2,8,'authored cameras'),
      formats=named(brief.formats,1,3,'formats'),choices=named(q.schedules,2,4,'schedules');
    need(int(fps,12,60)&&int(frames,4,240)&&Array.isArray(beats)&&int(beats.length,2,8)&&frames*formats.length*choices.length<=720,
      'need 2..8 beats, 12..60fps and at most 720 planned format frames across the compared schedules');
    need(Array.isArray(brief.axis)&&brief.axis.length===2&&new Set(brief.axis).size===2&&
      brief.axis.every(k=>typeof k==='string'&&Object.hasOwn(brief.boxes,k)),
      'freeze a two-role action axis in the shared Camera Editorial brief');
    const cameraVectors=Object.fromEntries(cameras.map(([key,v])=>{
      fields(v,['pos','target','fov'],key+' camera');
      need([v.pos,v.target].every(a=>Array.isArray(a)&&a.length===3&&a.every(k=>numeric(k,-10000,10000)))&&numeric(v.fov,10,130),
        key+' needs a bounded look-at and vertical FOV');
      const d=diff(v.target,v.pos), length=norm(d);
      need(Math.hypot(d[0],d[1])>1e-5,key+' must have a nonvertical look-at');
      return [key,{pos:v.pos,fov:v.fov,look:d.map(k=>k/length)}];
    }));
    const distinct=(a,b)=>a!==b&&(
      norm(diff(cameraVectors[a].pos,cameraVectors[b].pos))>.05||
      Math.abs(cameraVectors[a].fov-cameraVectors[b].fov)>.5||
      norm(diff(cameraVectors[a].look,cameraVectors[b].look))>2*Math.sin(R/2)
    );
    const formatBank=Object.fromEntries(formats.map(([key,f])=>{
      need(Array.isArray(f.raster)&&f.raster.length===2&&f.raster.every(n=>int(n,64,240)),key+' needs an authored raster');
      return [key,{raster:f.raster,aspect:f.raster[0]/f.raster[1]}];
    }));
    const ids=beats.map((b,i)=>{
      fields(b,['id','atFrame','roles','cues','join','height','avoidCameras'],'beat');
      need(id(b.id)&&int(b.atFrame,0,frames-1)&&(i?b.atFrame>beats[i-1].atFrame&&b.join==='cut':b.atFrame===0)&&
        Array.isArray(b.roles)&&int(b.roles.length,1,4)&&new Set(b.roles).size===b.roles.length&&
        b.roles.every(k=>typeof k==='string'&&Object.hasOwn(brief.boxes,k)),'require named ordered beats and explicit hard cuts');
      return b.id;
    });
    need(new Set(ids.map(k=>k.toLowerCase())).size===ids.length,'duplicate beat ID');
    const byId=new Map(beats.map((b,i)=>[b.id,i])),enter=ids.slice(1),offered=fields(q.cutWindows??{},enter,'cut windows');
    const windows=Object.fromEntries(enter.map(k=>{
      const at=beats[byId.get(k)].atFrame,w=offered[k]??[at,at];
      need(Array.isArray(w)&&w.length===2&&int(w[0],Math.max(1,at-24),at)&&int(w[1],at,Math.min(frames-1,at+24)),
        k+' window must include its native cut and extend at most 24 frames on either side');
      return [k,w];
    }));
    const marks=Object.fromEntries(named(q.marks,1,12,'local marks').map(([key,v])=>{
      const a=fields(v,['role','local'],key+' mark'),b=id(a.role)&&Object.hasOwn(brief.boxes,a.role)?brief.boxes[a.role]:null;
      need(b&&Array.isArray(a.local)&&a.local.length===3&&a.local.every((x,j)=>numeric(x,b.min?.[j],b.max?.[j])),
        key+' must be a named box and an explicit local point in its extents');
      return [key,a];
    }));
    const gates=fields(q.checks,enter,'cut checks');
    need(enter.every(k=>Object.hasOwn(gates,k)),'declare independent check(s) for each cut in the common brief');
    const checks=Object.fromEntries(enter.map(key=>{
      const c=fields(gates[key],['action','eyeline'],key+' gates'),action=c.action===undefined?null:fields(c.action,
        ['mark','spanFrames','maxJump','maxResize','maxAngleDeg','maxSpeedFactor','minWorldTravelM','minImageTravel'],key+' action'),
        eye=c.eyeline===undefined?null:fields(c.eyeline,['out','in','minSide','minRoom','maxHeightJump','outDirection'],key+' eyeline');
      need(action||eye,key+' needs motion and/or eyeline evidence');
      const A=action&&{mark:action.mark,spanFrames:action.spanFrames??2,maxJump:action.maxJump??.15,maxResize:action.maxResize??1.8,
        maxAngleDeg:action.maxAngleDeg??35,maxSpeedFactor:action.maxSpeedFactor??2.5,
        minWorldTravelM:action.minWorldTravelM??.015,minImageTravel:action.minImageTravel??.006};
      if(A)need(id(A.mark)&&Object.hasOwn(marks,A.mark)&&int(A.spanFrames,1,12)&&numeric(A.maxJump,.005,1)&&numeric(A.maxResize,1,8)&&
        numeric(A.maxAngleDeg,1,180)&&numeric(A.maxSpeedFactor,1,8)&&numeric(A.minWorldTravelM,.001,4)&&
        numeric(A.minImageTravel,.0005,.8),key+' invalid action gates');
      const E=eye&&{out:eye.out,in:eye.in,minSide:eye.minSide??.04,minRoom:eye.minRoom??.22,maxHeightJump:eye.maxHeightJump??.12,
        outDirection:eye.outDirection??'either'};
      if(E)need([E.out,E.in].every(m=>id(m)&&Object.hasOwn(marks,m))&&marks[E.out].role!==marks[E.in].role&&
        numeric(E.minSide,.001,.8)&&numeric(E.minRoom,.02,.85)&&numeric(E.maxHeightJump,.005,.9)&&
        ['either','left','right'].includes(E.outDirection),key+' invalid eye pair or look-room limits');
      return [key,{action:A,eyeline:E}];
    }));
    const seen=[],variants=choices.map(([name,raw])=>{
      const k=fields(raw,['cameras','cuts'],name+' schedule'),a=fields(k.cameras,ids,name+' selected cameras'),b=fields(k.cuts??{},enter,name+' selected cuts');
      need(ids.every(beat=>Object.hasOwn(a,beat)&&id(a[beat])&&Object.hasOwn(brief.cameras,a[beat])),name+' must name a supplied camera for every authored beat');
      const framesAt=beats.map((r,i)=>{
        const v=b[r.id]??r.atFrame;
        need(int(v,0,frames-1),name+' invalid native cut frame');return v;
      });
      const cams=ids.map(beat=>a[beat]);
      need(seen.every(old=>framesAt.some((f,i)=>f!==old.framesAt[i])||cams.some((cam,i)=>distinct(cam,old.cams[i]))),
        name+' is not a materially distinct schedule despite its new label');
      seen.push({framesAt,cams});
      const stop=beats.flatMap((r,i)=>{
        const v=framesAt[i],end=framesAt[i+1]??frames,w=windows[r.id];
        if(w&&(v<w[0]||v>w[1]))return [{reason:'cut-outside-authority',enter:r.id,frame:v,allowed:w}];
        if(end<=v)return [{reason:'non-increasing-schedule',enter:r.id,frame:v,end}];
        const detached=(r.cues??[]).find(c=>c.frame<v||c.frame>=end);
        if(detached)return [{reason:'cue-left-authored-beat',enter:r.id,cue:detached.id,atFrame:detached.frame,window:[v,end]}];
        if(r.avoidCameras?.includes(cams[i]))return [{reason:'camera-excluded-by-brief',enter:r.id,camera:cams[i]}];
        return [];
      });
      return {id:name,framesAt,cams,stop};
    });
    return {brief,boxes:Object.fromEntries(boxes),cameraIds:cameras.map(([key])=>key),formatBank,ids,
      byId,frames,fps,axisSide:q.axisSide,windows,checks,marks,variants};
  }

  function projection(c,side,mark){
    const p=side.poses[mark.role],v=side.view,body={pos:p.pos,...axesFromRotation(p.rotDeg)},X=toWorld(body,mark.local),
      camera={pos:v.pos,...axesFromRotation(v.rotDeg)},K=2*Math.tan(v.fov*R/2);
    const uv=P=>{
      const [x,y,z]=toLocal(camera,P);
      if(!numeric(y,.05,500))return null;
      const [u0,v0]=v.opticalCenter??[.5,.5];return [u0+x/(y*K*c.aspect),v0-z/(y*K)];
    };
    return {X,uv:uv(X),cornerProjection:uv,body};
  }
  const onscreen=p=>p&&p.uv&&p.uv.every(v=>numeric(v,0,1));
  const small=p=>p?.uv?.map(nano)??null;
  const delta=(a,b,r)=>{const [u,v]=diff(a,b);return [u*r,v];};
  const applied=(a,b)=>Math.max(a/b,b/a);
  const pointHeight=(b,p)=>{
    const rows=obbCorners(p.body,b.min,b.max).map(p.cornerProjection);
    if(rows.some(x=>x===null))return null;
    return Math.max(...rows.map(k=>k[1]))-Math.min(...rows.map(k=>k[1]));
  };
  function motion(c,form,prior,next,j,gate,a,b,extra){
    const role=c.marks[gate.mark].role,mark=c.marks[gate.mark],issues=[];
    const fail=(reason,info={})=>issues.push({reason,...info,next:suggestions[reason]});
    const result={kind:'action',mark:gate.mark,role,tolerance:gate,issues};
    if(!prior.roles.includes(role)||!next.roles.includes(role)){fail('unprotected-action-role');return result;}
    const A=projection(form,a,mark),B=projection(form,b,mark);
    result.pointsUVNano={outgoing:small(A),incoming:small(B)};
    if(!onscreen(A)||!onscreen(B)){fail('near-or-outside-mark');return result;}
    const [ah,bh]=[pointHeight(c.boxes[role],A),pointHeight(c.boxes[role],B)],
      jump=norm(delta(B.uv,A.uv,form.aspect)),resize=ah&&bh?applied(ah,bh):Infinity;
    result.jumpNano=nano(jump);result.verticalSizeUvNano=[nano(ah??0),nano(bh??0)];
    result.resizeMicro=Number.isFinite(resize)?micro(resize):null;
    if(jump>gate.maxJump+eps)fail('screen-jump',{measuredNano:nano(jump),limitNano:nano(gate.maxJump)});
    if(resize>gate.maxResize+eps)fail('screen-size',{measuredMicro:result.resizeMicro,limitMicro:micro(gate.maxResize)});
    const span=gate.spanFrames;
    const before=j-span,after=j+span;
    result.bracket=[before,j,after];
    if(before<prior.atFrame||after>=next.endFrame){fail('action-bracket');return result;}
    const L=projection(form,extra(before),mark),H=projection(form,extra(after),mark);
    result.pointsUVNano.earlier=small(L);result.pointsUVNano.later=small(H);
    if(!onscreen(L)||!onscreen(H)){fail('near-or-outside-mark');return result;}
    const w=[norm(diff(A.X,L.X)),norm(diff(H.X,B.X))],d=[delta(A.uv,L.uv,form.aspect),delta(H.uv,B.uv,form.aspect)],
      speeds=d.map(norm);
    result.worldTravelUm=w.map(micro);result.imageTravelNano=speeds.map(nano);
    result.imageVectorNano=d.map(v=>v.map(nano));
    // A long chord can hide an intervening backstep. Check every declared
    // integer sample before and after the cut, keeping the outgoing view
    // on the boundary instead of asking the incoming view for both sides.
    const trails=[[before,j,L,A],[j,after,B,H]].map(([start,end,first,last])=>
      Array.from({length:end-start+1},(_,i)=>i===0?first:i===end-start?last:projection(form,extra(start+i),mark)));
    if(trails.some(row=>row.some(v=>!onscreen(v)))){fail('near-or-outside-mark');return result;}
    const witness=(row,origin,coord,subtract,scale)=>{
      const chord=subtract(coord(row.at(-1)),coord(row[0])),M=norm(chord);
      if(M<=eps)return null;
      let worst=null;
      for(let i=1;i<row.length;i++){
        const d=subtract(coord(row[i]),coord(row[i-1])),signed=d.reduce((s,n,j)=>s+n*chord[j],0)/M;
        if(!worst||signed<worst.signed)worst={from:origin+i-1,to:origin+i,signed};
      }
      return {...worst,signed:scale(worst.signed)};
    };
    result.worldProgressUm=trails.map((row,i)=>witness(row,i?j:before,k=>k.X,diff,micro));
    result.imageProgressNano=trails.map((row,i)=>witness(row,i?j:before,k=>k.uv,(a,b)=>delta(a,b,form.aspect),nano));
    for(const [i,p] of result.worldProgressUm.entries())if(p&&p.signed<-1000)
      fail('world-reversal-inside-bracket',{side:i?'incoming':'outgoing',...p,signedUnit:'um'});
    for(const [i,p] of result.imageProgressNano.entries())if(p&&p.signed<-500000)
      fail('screen-reversal-inside-bracket',{side:i?'incoming':'outgoing',...p,signedUnit:'picture-height-nano'});
    if(w.some(w=>w+eps<gate.minWorldTravelM))fail('world-mark-dwell');
    if(speeds.some(k=>k+eps<gate.minImageTravel))fail('screen-mark-dwell');
    else{
      const angle=Math.acos(Math.max(-1,Math.min(1,(d[0][0]*d[1][0]+d[0][1]*d[1][1])/(speeds[0]*speeds[1]))))/R,
        ratio=applied(...speeds);
      result.directionDeltaMicroDeg=micro(angle);result.speedRatioMicro=micro(ratio);
      if(angle>gate.maxAngleDeg+eps)fail('screen-direction',{measuredMicroDeg:micro(angle),limitMicroDeg:micro(gate.maxAngleDeg)});
      if(ratio>gate.maxSpeedFactor+eps)fail('screen-speed',{measuredMicro:micro(ratio),limitMicro:micro(gate.maxSpeedFactor)});
    }
    return result;
  }

  function gaze(c,form,prior,next,gate,a,b){
    const out=c.marks[gate.out],enter=c.marks[gate.in],issues=[],result={kind:'eyeline',marks:[gate.out,gate.in],
      roles:[out.role,enter.role],tolerance:gate,issues};
    const fail=(reason,extra={})=>issues.push({reason,...extra,next:suggestions[reason]});
    if(!prior.roles.includes(out.role)||!next.roles.includes(enter.role)){fail('unprotected-eye-role');return result;}
    const A=projection(form,a,out),AT=projection(form,a,enter),B=projection(form,b,enter),BT=projection(form,b,out);
    result.eyeUVNano=[small(A),small(B)];result.targetUVNano=[small(AT),small(BT)];
    if(!onscreen(A)||!onscreen(B)||!AT.uv||!BT.uv){fail('near-or-outside-mark');return result;}
    const dx=[AT.uv[0]-A.uv[0],BT.uv[0]-B.uv[0]],s=dx.map(Math.sign),
      room=[s[0]>0?1-A.uv[0]:A.uv[0],s[1]>0?1-B.uv[0]:B.uv[0]],height=Math.abs(A.uv[1]-B.uv[1]);
    result.horizontalLookUvNano=dx.map(nano);result.lookRoomUvNano=room.map(nano);result.heightJumpUvNano=nano(height);
    if(dx.some(v=>Math.abs(v)+eps<gate.minSide))fail('ambiguous-look-vector');
    else{
      if(s[0]===s[1])fail('nonreciprocal-eyelines');
      if(gate.outDirection!=='either'&&s[0]!== (gate.outDirection==='right'?1:-1))fail('outgoing-look-direction');
    }
    if(height>gate.maxHeightJump+eps)fail('eye-height-jump',{measuredNano:nano(height),limitNano:nano(gate.maxHeightJump)});
    if(room.some(v=>v+eps<gate.minRoom))fail('look-room',{measuredNano:nano(Math.min(...room)),limitNano:nano(gate.minRoom)});
    return result;
  }

  function qualify(c,P,option,picks){
    const pack=globals.cameraEditorial.handoff(P),proof=new Map(),issues=[],master=pack.formats[0].id;
    for(const q of pack.shots){
      // Camera Editorial has already checked each crossing analytically
      // inside its beat; verify its constant side matches this common
      // audition brief, not merely that the schedule is self-consistent.
      const f=globals.cameraEditorial.frame(P,q.atFrame,{format:master,side:'right'}),[a,b]=c.brief.axis.map(k=>f.poses[k].pos),
        [x,y]=diff(b,a),[u,v]=diff(f.view.pos,a),side=x*v-y*u>0?'left':'right';
      if(side!==c.axisSide)issues.push({reason:'outside-frozen-action-side',enter:q.id,atFrame:q.atFrame,expected:c.axisSide,observed:side});
    }
    if(issues.length)return {header:{id:option,state:'blocked',picks,issues},proof};
    for(let i=1;i<pack.shots.length;i++){
      const prior=pack.shots[i-1],next=pack.shots[i],T=next.atFrame,Z=c.checks[next.id];
      for(const [format,F] of Object.entries(c.formatBank)){
        const L=globals.cameraEditorial.frame(P,T,{format,side:'left'}),H=globals.cameraEditorial.frame(P,T,{format,side:'right'}),checks=[];
        need(L.shot===prior.id&&H.shot===next.id&&L.atFrame===T&&H.atFrame===T,'Camera Editorial returned wrong cut sides');
        if(Z.action)checks.push(motion(c,F,prior,next,T,Z.action,L,H,t=>globals.cameraEditorial.frame(P,t,{format,side:'right'})));
        if(Z.eyeline)checks.push(gaze(c,F,prior,next,Z.eyeline,L,H));
        for(const k of checks)for(const e of k.issues)issues.push({enter:next.id,atFrame:T,format,kind:k.kind,reason:e.reason,next:e.next});
        proof.set(next.id+'/'+format,{enter:next.id,format,atFrame:T,from:{shot:prior.id,camera:prior.camera},
          to:{shot:next.id,camera:next.camera},checks,state:checks.every(k=>!k.issues.length)?'qualified':'cut-conflict'});
      }
    }
    return {header:{id:option,state:issues.length?'cut-conflict':'qualified',picks,packageKey:pack.packageKey,
      issues:issues.slice(0,12),issueCount:issues.length,checkedCutFormats:proof.size},P,pack,proof};
  }

  function plan(input){
    requireCamera();
    const c=config(input),rows=new Map();
    for(const v of c.variants){
      const picks=c.ids.map((id,i)=>({beat:id,atFrame:v.framesAt[i],camera:v.cams[i]}));
      if(v.stop.length){rows.set(v.id,{header:{id:v.id,state:'blocked',picks,issues:v.stop},proof:new Map()});continue;}
      const brief={...c.brief,beats:c.brief.beats.map((b,i)=>({...b,atFrame:v.framesAt[i],avoidCameras:c.cameraIds.filter(k=>k!==v.cams[i])}))};
      const P=globals.cameraEditorial.plan(brief);
      if(P.state!=='planned'){
        const first=P.failures?.find(k=>k.reason!=='excluded-by-brief')??null;
        rows.set(v.id,{header:{id:v.id,state:'blocked',picks,issues:[{reason:'camera-coverage-refused',detail:P.reason,
          witness:first,continuity:P.coverage??null}]},proof:new Map()});
        continue;
      }
      rows.set(v.id,qualify(c,P,v.id,picks));
    }
    const options=[...rows.values()].map(k=>k.header),qualified=options.filter(k=>k.state==='qualified').map(k=>k.id),
      clock={fps:c.fps,frames:c.frames,sourceFrameZero:0},
      auditionKey=digest({brief:c.brief,axisSide:c.axisSide,checks:c.checks,marks:c.marks,windows:c.windows,options,
        proofs:[...rows.values()].map(k=>[...k.proof.values()])});
    const r=structuredClone({...flags,state:qualified.length?'qualified_options':'blocked',auditionKey,clock,
      options,qualified,axisSide:c.axisSide,selection:null,proofScope:'Paired exact geometric boundary, plus explicit native sample brackets; no continuity inference from the displayed crops.'});
    receipts.set(r,{c,rows,auditionKey});
    return r;
  }

  function input(r,option){
    const use=receipts.get(r);need(use,'expected original cut audition');const h=use.rows.get(option);
    need(h,'unknown audition schedule');return {use,h};
  }
  function finish(r,option,options){
    const {use,h}=input(r,option),c=use.c,o=fields(cloneInput(options),['windows','maxTiles'],'finish authority'),
      {maxTiles=1000}=o;
    need(globals.cameraEditorial?.reframeLocal,'local crop refinement is unavailable');
    need(Array.isArray(o.windows)&&int(o.windows.length,1,4)&&int(maxTiles,1,1000),'authorize 1..4 windows and a bounded raster budget');
    const slots=new Set(),request=o.windows.map(x=>{
      const v=fields(x,['enter','format','side','spanFrames','holdFrames','maxDeltaUV'],'finish window'),
        {enter,format,side,spanFrames,holdFrames=1,maxDeltaUV}=v,k=enter+'/'+format;
      need(c.byId.has(enter)&&c.byId.get(enter)>0&&id(format)&&Object.hasOwn(c.formatBank,format)&&
        (side==='outgoing'||side==='incoming')&&int(spanFrames,3,24)&&int(holdFrames,1,spanFrames-1)&&
        Array.isArray(maxDeltaUV)&&maxDeltaUV.length===2&&maxDeltaUV.every(n=>numeric(n,0,.25))&&maxDeltaUV.some(n=>n>0)&&
        !slots.has(k),'one exact side per cut+format; authorize fade/hold and bounded source-UV offsets');
      slots.add(k);return {enter,format,side,spanFrames,holdFrames,maxDeltaUV};
    });
    const data={...flags,source:'authored-eyeline-finish',option,clock:{fps:c.fps,frames:c.frames,sourceFrameZero:0},
      requested:request,originalAuditionKey:use.auditionKey,baselinePackageKey:h.header.packageKey??null,axisSide:c.axisSide,selection:null};
    const changes=[],windows=[],held=[];
    const done=(state,extra,after=null)=>{
      const accepted=after?.header.state==='qualified'&&(state==='finish-qualified'||state==='unchanged');
      const auditionKey=digest({original:use.auditionKey,option,authority:request,changes,held,
        packageKey:after?.header.packageKey??null,state,extra,checks:[...(after?.proof?.values()??[])]});
      const result=structuredClone({...data,state,auditionKey,changes,held,...extra,qualified:accepted?[option]:[],
        packageKey:accepted?after.header.packageKey:null,previewPackageKey:after?.header.packageKey??null});
      const row=after??{header:{id:option,state:'blocked',picks:h.header.picks,issues:[{reason:extra.reason}]},proof:new Map()};
      receipts.set(result,{c,rows:new Map([[option,row]]),auditionKey});
      if(after&&h.P)finishes.set(result,{c,option,before:h,after,auditionKey,changes});
      return result;
    };
    if(!h.P)return done('finish-blocked',{reason:'no-authorized-source-edit',issues:h.header.issues});
    const problems=[];
    for(const a of request){
      const i=c.byId.get(a.enter),left=a.side==='outgoing',index=left?0:1,proof=h.proof.get(a.enter+'/'+a.format),
        e=proof.checks.find(k=>k.kind==='eyeline'),label={enter:a.enter,format:a.format,side:a.side};
      const fail=(reason,extra={})=>problems.push({...label,reason,...extra});
      if(!e){fail('no-authored-eyeline-check');continue;}
      const notPatchable=e.issues.find(x=>x.reason!=='look-room'&&x.reason!=='eye-height-jump');
      if(notPatchable){fail('eyeline-not-solvable-by-crop',{witness:notPatchable.reason});continue;}
      const T=proof.atFrame,shot=h.pack.shots[i-(left?1:0)],from=left?T-a.spanFrames:T,to=left?T:T+a.spanFrames;
      if(from<shot.atFrame||to>shot.endFrame){fail('local-window-exceeds-shot',{from,to,shot:[shot.atFrame,shot.endFrame]});continue;}
      const R=globals.cameraEditorial.frame(h.P,T,{format:a.format,side:left?'left':'right'}).rectUvNano,
        w=(R[2]-R[0])/1e9,l=(R[3]-R[1])/1e9,rooms=e.lookRoomUvNano.map(q=>q/1e9),
        direction=Math.sign(e.horizontalLookUvNano[index]),Y=e.eyeUVNano.map(q=>q[1]/1e9),
        min=e.tolerance.minRoom,gap=e.tolerance.maxHeightJump;
      if(rooms[1-index]+5e-9<min){
        fail('other-side-needs-correction',{otherRoomUvNano:e.lookRoomUvNano[1-index],limitUvNano:nano(min)});continue;
      }
      // A constant-size crop translates UV while retaining its ray scale.
      // Choose only the minimum directed offset, with two millionths of
      // output UV inset to keep floating-point/transport boundary stable.
      const dY=Y[index]-Y[1-index],padding=.000002,dx=rooms[index]<min-5e-9?(min-rooms[index]+padding)*w*direction:0,
        dy=Math.abs(dY)>gap+5e-9?(Math.abs(dY)-gap+padding)*l*Math.sign(dY):0,
        deltaUV=[dx||0,dy||0];
      if(!deltaUV.some(x=>x!==0)){held.push({...label,reason:'already-within-eyeline-gates'});continue;}
      if(deltaUV.some((v,i)=>Math.abs(v)>a.maxDeltaUV[i]+1e-10)){
        fail('offset-exceeds-authority',{neededUvNano:deltaUV.map(nano),allowedUvNano:a.maxDeltaUV.map(nano)});continue;
      }
      const keys=left?[{frame:from,deltaUV:[0,0]},{frame:T-a.holdFrames,deltaUV},{frame:T,deltaUV}]:
        [{frame:T,deltaUV},{frame:T+a.holdFrames,deltaUV},{frame:to,deltaUV:[0,0]}];
      windows.push({shot:shot.id,format:a.format,keys});
      changes.push({...label,shot:shot.id,atFrame:T,window:[from,to],holdFrames:a.holdFrames,
        deltaUvNano:deltaUV.map(nano),before:{lookRoomUvNano:e.lookRoomUvNano,heightJumpUvNano:e.heightJumpUvNano}});
    }
    if(problems.length)return done('finish-blocked',{reason:'requested-crop-cannot-resolve-eyeline',issues:problems});
    if(!windows.length)return h.header.state==='qualified'?done('unchanged',{issues:[]},h):
      done('finish-blocked',{reason:'no-eligible-eyeline-change',issues:h.header.issues});
    const P=globals.cameraEditorial.reframeLocal(h.P,{windows,maxTiles});
    if(P.state!=='planned')return done('finish-blocked',{reason:'reframed-camera-refused',cameraWitness:{
      reason:P.reason,shot:P.shot??null,format:P.format??null,witness:P.witness??null,workTiles:P.workTiles}});
    const A=qualify(c,P,option,h.header.picks);
    need(A.pack&&digest(A.pack.shots)===digest(h.pack.shots)&&digest(A.pack.edit)===digest(h.pack.edit)&&
      digest(A.pack.clock)===digest(h.pack.clock),'crop refinement changed the frozen cut/source contract');
    for(const x of changes){
      const E=A.proof.get(x.enter+'/'+x.format).checks.find(k=>k.kind==='eyeline');
      x.after={lookRoomUvNano:E.lookRoomUvNano??null,heightJumpUvNano:E.heightJumpUvNano??null};
    }
    return done(A.header.state==='qualified'?'finish-qualified':'finish-blocked',
      {...(A.header.state==='qualified'?{}:{reason:'rechecked-cut-conflict'}),issues:A.header.issues,
       localWindows:P.localWindows,checkedCutFormats:A.header.checkedCutFormats},A);
  }

  function compareFinish(r,enter,format){
    const Z=finishes.get(r);need(Z,'expected a finish with an audited crop draft');
    const {c,before,after,auditionKey,changes}=Z,a=changes.find(x=>x.enter===enter&&x.format===format);
    need(a,'no refined cut side for that format');
    const atFrame=a.side==='outgoing'?a.atFrame-1:a.atFrame,F=c.formatBank[format],
      L=globals.cameraEditorial.frame(before.P,atFrame,{format,side:'right'}),H=globals.cameraEditorial.frame(after.P,atFrame,{format,side:'right'});
    // Same physical pinhole position, aim, secondary FOV, original shape
    // and role poses. Only the crop principal coordinate may differ.
    need(L.shot===H.shot&&digest(L.poses)===digest(H.poses)&&digest(L.view.pos)===digest(H.view.pos)&&
      digest(L.view.rotDeg)===digest(H.view.rotDeg)&&Math.abs(L.view.fov-H.view.fov)<=1e-10,'comparison did not retain the same source camera and event');
    const q=globals.playblast.sheet({boxes:c.boxes,frames:[L,H].map(k=>({atS:k.atFrame/c.fps,view:k.view,poses:k.poses})),
      width:F.raster[0],height:F.raster[1],columns:2});
    const data=Number.isInteger(q.image)?s?.images?.[q.image-1]?.data:null,picture=typeof data==='string'?{
      kind:'cut-audition-same-frame-finish',proxyOnly:true,image:q.image,sha256:createHash('sha256').update(Buffer.from(data,'base64')).digest('hex')
    }:null;
    const role=a.side==='outgoing'?c.marks[c.checks[enter].eyeline.out].role:c.marks[c.checks[enter].eyeline.in].role,
      roleIndex=q.palette.findIndex(k=>k[0]===role),stats=q.frames.map(k=>{
        const [projectedPx,visiblePx,occludedPx,tiedPx]=k.stats[roleIndex];
        return {tile:k.tile,role,projectedPx,visiblePx,occludedPx,tiedPx};
      });
    return structuredClone({...flags,source:'authored-eyeline-finish-comparison',state:picture?'proxy_rendered':'proxy_partial',auditionKey,
      baselinePackageKey:before.pack.packageKey,packageKey:after.pack.packageKey,format,enter,atFrame,side:a.side,
      exactEyeBoundaryFrame:a.atFrame,eyeReadback:{before:a.before,after:a.after},picture,
      before:{...stats[0],rectUvNano:L.rectUvNano},after:{...stats[1],rectUvNano:H.rectUvNano},attachmentIssue:q.issue});
  }

  function onPass(r,option){
    const x=input(r,option);need(x.h.header.state==='qualified','schedule has not qualified in every delivery aspect');
    return x;
  }
  const handoff=(r,option)=>globals.cameraEditorial.handoff(onPass(r,option).h.P);
  const preview=(r,option,options)=>{
    const {use,h}=onPass(r,option);
    return {...globals.cameraEditorial.preview(h.P,options),auditionKey:use.auditionKey,option,gazeObserved:null};
  };
  function cut(r,option,enter,format,opts={}){
    const {use,h}=input(r,option),o=fields(cloneInput(opts),['attach'],'cut options'),{attach=true}=o,c=use.c,
      F=id(format)&&Object.hasOwn(c.formatBank,format)?c.formatBank[format]:null,i=c.byId.get(enter);
    need(F&&Number.isInteger(i)&&i>0&&typeof attach==='boolean','choose a declared cut and format');
    const common={...flags,auditionKey:use.auditionKey,option,format,packageKey:h.header.packageKey??null,atFrame:h.header.picks[i].atFrame};
    if(!h.P)return structuredClone({...common,state:'blocked',issues:h.header.issues,proof:null,picture:null});
    const proof=h.proof.get(enter+'/'+format),T=proof.atFrame;
    if(!attach)return structuredClone({...common,state:proof.state,proof,picture:null});
    const before=globals.cameraEditorial.frame(h.P,T-1,{format,side:'right'}),after=globals.cameraEditorial.frame(h.P,T,{format,side:'right'});
    const q=globals.playblast.sheet({boxes:c.boxes,frames:[before,after].map(k=>({atS:k.atFrame/c.fps,view:k.view,poses:k.poses})),
      width:F.raster[0],height:F.raster[1],columns:2});
    const required=[h.pack.shots[i-1].roles,h.pack.shots[i].roles];
    const views=[before,after].map((k,j)=>({
      atFrame:k.atFrame,shot:k.shot,tile:q.frames[j].tile,modelPixels:Object.fromEntries(required[j].map(id=>{
        const [projectedPx,visiblePx,occludedPx,tiedPx]=q.frames[j].stats[q.palette.findIndex(k=>k[0]===id)];
        return [id,{projectedPx,visiblePx,occludedPx,tiedPx}];
      }))
    }));
    const data=Number.isInteger(q.image)?s?.images?.[q.image-1]?.data:null,picture=typeof data==='string'?{
      kind:'cut-audition-native-cut-pair',proxyOnly:true,image:q.image,sha256:createHash('sha256').update(Buffer.from(data,'base64')).digest('hex')
    }:null;
    return structuredClone({...common,state:proof.state,proof,picture,views,attachmentIssue:q.issue});
  }
  return {globals:{cutAudition:{plan,cut,finish,compareFinish,handoff,preview}}};
}
