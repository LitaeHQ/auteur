// Conform a practical planar display into original supplied native frames. No acquisition or live camera.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSuppliedRGB,opaqueRGBA} from '../supplied-raster.mjs';
import {markerComponents} from '../marker-components.mjs';
import {prepareScreenInset} from './planar_insert.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';

export const FORMAT='auteur.screen-playback/1';
const KIND='auteur.screen-playback-brief/1',TAG='AUTEUR OFFLINE PRACTICAL SCREEN EDIT FROM SUPPLIED PIXELS; NOT GAME CAPTURE.';
const tags=['practical screen','timed insert','projective compositing','foreground holdout','native frames','offline delivery'];
export const api=[
  {name:'screenPlayback.plan',sig:'screenPlayback.plan({format,source,art,corners,bezel,activeUV,cues,signatures,limits?,expectedKey?})',
    returns:'{state,renderKey?,clock?,frames?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Remeasure actual supplied moving screen marks and separate bezel witnesses every native frame. Compose independently timed opaque artwork only on recognized old screen pixels, with foreground masks and actual visible projection probes. Refuse the full shot on any failed native frame.',
    example:'return screenPlayback.plan(spec)'},
  {name:'screenPlayback.frame',sig:'screenPlayback.frame(original,sourceFrame,{attach?})',
    returns:'{state,sourceFrame,artFrame,reason?,probes?,images?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Inspect original native source and independently reviewed inserted/mask PNGs for one exact checked frame. On refusal emit the original frame and exact gate reason, not a purported repaired image.',
    example:'const p=screenPlayback.plan(spec); return screenPlayback.frame(p,spec.source.frames[0].sourceFrame)'},
  {name:'screenPlayback.handoff',sig:'screenPlayback.handoff(original)',
    returns:'{state,renderKey,clock,artClock,cues,frameBindings,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Get a portable native frame binding only when every geometry, independent timing, foreground preservation and witnessed artwork gate passed.',
    example:'const p=screenPlayback.plan(spec); return screenPlayback.handoff(p)'},
];
const MAX=4*1024*1024,OUT=8*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const R=x=>+x.toFixed(5)||0,own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const scope=()=>({format:FORMAT,source:'supplied-native-practical-screen-and-artwork',executed:false,visualConfirmed:null,
  acquisitionVerified:null,foregroundIdentityVerified:null});
function rec(v,fields,need,name){
  need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(v),ks=Reflect.ownKeys(v),o=Object.create(null);
  need((!p||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.length<=fields.length,'invalid '+name+' record');
  for(const k of ks){const d=own(v,k);need(typeof k==='string'&&fields.includes(k)&&data(d),'unexpected '+name+' field');o[k]=d.value;}
  return o;
}
function list(v,lo,hi,need,name){
  need(!isProxy(v)&&Array.isArray(v)&&int(v.length,lo,hi),'invalid '+name+' count');
  const ks=Reflect.ownKeys(v);need(ks.pop()==='length'&&ks.length===v.length,'use dense '+name+' array');
  return ks.map((k,i)=>{const d=own(v,k);need(k===String(i)&&data(d),'unexpected '+name+' element');return d.value;});
}
function tuple(v,k,lo,hi,need,name,fn=num){
  const a=list(v,k,k,need,name);need(a.every(i=>fn(i,lo,hi)),'invalid '+name+' range');return a;
}
function rate(v,need){
  let [n,d]=tuple(v,2,1,100000,need,'exact rational rate',int),a=n,b=d;
  need(num(n/d,8,120),'native rate must be 8–120 fps');
  while(b){[a,b]=[b,a%b];}
  return {num:n/a,den:d/a};
}
function bytes(s,n,budget,need){
  need(typeof s==='string'&&s.length===4*Math.ceil(n/3)&&s.length<=budget.left&&/^[a-zA-Z0-9+/]+={0,2}$/.test(s),'invalid binary foreground mask encoding or size budget');
  budget.left-=s.length;
  const b=Buffer.from(s,'base64');
  need(b.toString('base64')===s&&b.length===n&&b.every(x=>x===0||x===255),'foreground mask requires exactly one 0/255 byte per source pixel');
  return b;
}
const diff=(a,j,b,k=0)=>Math.max(Math.abs(a[j]-b[k]),Math.abs(a[j+1]-b[k+1]),Math.abs(a[j+2]-b[k+2]));
function fetch(raw,need){
  const a=rec(raw,['format','source','art','corners','bezel','activeUV','cues','signatures','limits','expectedKey'],need,'screen brief');
  need(a.format===KIND&&(a.expectedKey===undefined||isHash(a.expectedKey)),'unsupported brief format or render digest');
  const S=rec(a.source,['size','rate','frames'],need,'source clip'),A=rec(a.art,['size','rate','frames'],need,'artwork clip'),
    [w,h]=tuple(S.size,2,16,480,need,'source size',int),[aw,ah]=tuple(A.size,2,8,480,need,'art size',int);
  need(w*h<=76800&&aw*ah<=76800,'too many pixels in a raster');
  const r=rate(S.rate,need),artClock=rate(A.rate,need),budget={left:MAX};
  const source=list(S.frames,2,24,need,'native source').map(o=>{
    const f=rec(o,['sourceFrame','png','rgb8','protect8'],need,'native source'),
      {sourceFrame}=f;
    need(int(sourceFrame,0,100000000),'need a nonnegative source frame');
    const p=decodeSuppliedRGB(f,w,h,budget,need),mask=bytes(f.protect8,w*h,budget,need);
    return {sourceFrame,...p,rgbSha256:sha(p.rgb),mask,maskSha256:sha(mask)};
  });
  const firstFrame=source[0].sourceFrame,exclusiveEnd=firstFrame+source.length,clock={...r,firstFrame,exclusiveEnd};
  need(source.every((f,k)=>f.sourceFrame===firstFrame+k),'every original source frame must be present in sequence without a gap');
  const art=list(A.frames,1,24,need,'artwork frames').map(row=>{
    const o=rec(row,['artFrame','png','rgb8','probes'],need,'artwork frame'),
      {artFrame}=o;
    need(int(artFrame,0,100000000),'invalid artwork frame number');
    const p=decodeSuppliedRGB(o,aw,ah,budget,need);
    const probes=list(o.probes,2,8,need,'independent artwork probes').map(v=>{
      const a=rec(v,['id','uv','rgb','tolerance8'],need,'artwork probe'),{id:k,tolerance8=7}=a;
      need(id(k)&&int(tolerance8,0,24),'invalid artwork probe ID or tolerance');
      return {id:k,uv:tuple(a.uv,2,.03,.97,need,'artwork local UV'),rgb:tuple(a.rgb,3,0,255,need,'artwork target RGB',int),tolerance8};
    });
    need(new Set(probes.map(k=>k.id)).size===probes.length&&new Set(probes.map(k=>k.uv.map((x,i)=>Math.floor(x*[aw,ah][i])).join(','))).size===probes.length,
      'reused artwork probe ID or same art raster sample');
    return {artFrame,...p,rgbSha256:sha(p.rgb),probes};
  });
  need(new Set(art.map(v=>v.artFrame)).size===art.length,'artwork frame IDs must be unique');
  const cues=list(a.cues,1,10,need,'playback cues').map(v=>{
    const q=rec(v,['id','startFrame','exclusiveEnd','artStartFrame','mode'],need,'timed cue');
    need(id(q.id)&&int(q.startFrame,firstFrame,exclusiveEnd-1)&&int(q.exclusiveEnd,q.startFrame+1,exclusiveEnd)&&
      int(q.artStartFrame,0,100000000)&&['hold','native'].includes(q.mode),'invalid cue frame or playback mode');
    return {...q};
  });
  need(new Set(cues.map(x=>x.id)).size===cues.length&&cues[0].startFrame===firstFrame&&cues.at(-1).exclusiveEnd===exclusiveEnd&&
    cues.every((v,i)=>!i||cues[i-1].exclusiveEnd===v.startFrame),'cues must cover the exact source span once and in running order');
  if(cues.some(x=>x.mode==='native'))need(r.num===artClock.num&&r.den===artClock.den,
    'native playback requires exactly the same rational source and artwork rates');
  const at=new Map(art.map(v=>[v.artFrame,v]));
  const frames=source.map(t=>{
    const c=cues.find(v=>v.startFrame<=t.sourceFrame&&v.exclusiveEnd>t.sourceFrame),
      index=c.artStartFrame+(c.mode==='native'?t.sourceFrame-c.startFrame:0),artwork=at.get(index);
    need(artwork,'native artwork sample missing at art frame '+index);
    return {...t,artwork,cue:c.id};
  });
  const activeUV=tuple(a.activeUV,4,.03,.97,need,'screen active UV inset'),[l,t,r0,b]=activeUV;
  need(r0-l>=.08&&b-t>=.08,'small or reversed active rectangle');
  const parseMark=(o,bezel)=>{const v=rec(o,bezel?['id','rgb','uv']:['id','rgb'],need,'screen marker');
    need(id(v.id),'invalid marker ID');
    const rgb=tuple(v.rgb,3,0,255,need,'marker RGB signature',int);
    if(!bezel)return {id:v.id,rgb};
    const uv=tuple(v.uv,2,.02,.98,need,'bezel UV');
    need(uv[0]<l-.015||uv[0]>r0+.015||uv[1]<t-.015||uv[1]>b+.015,'withheld bezel must be separate from active screen');
    return {id:v.id,rgb,uv};
  };
  const corners=list(a.corners,4,4,need,'ordered physical corners').map(x=>parseMark(x,false)),
    bezel=list(a.bezel,2,6,need,'withheld bezel marks').map(x=>parseMark(x,true)),markers=[...corners,...bezel];
  need(new Set(markers.map(v=>v.id)).size===markers.length&&new Set(bezel.map(v=>v.uv.join(','))).size===bezel.length,'duplicate corner or bezel witness');
  const g=rec(a.signatures,['oldScreen','foreground','tolerance8'],need,'independent source screen signatures'),
    oldScreen=list(g.oldScreen,1,6,need,'original display labels').map(v=>tuple(v,3,0,255,need,'old display RGB',int)),
    foreground=list(g.foreground,1,6,need,'foreground labels').map(v=>tuple(v,3,0,255,need,'foreground RGB',int)),
    {tolerance8=9}=g;
  const {markTolerance8=7,maxWitnessPx=1.2,maxCornerSpeedPxS=350,minKnownPct=85,maxOvermaskPct=15,minChangedPct=35,
    minVisibleProbes=2,minForegroundPx=0,subsamples=2}=rec(a.limits??{},
      ['markTolerance8','maxWitnessPx','maxCornerSpeedPxS','minKnownPct','maxOvermaskPct','minChangedPct','minVisibleProbes','minForegroundPx','subsamples'],
      need,'review limits');
  need(int(markTolerance8,0,28)&&num(maxWitnessPx,.15,4)&&num(maxCornerSpeedPxS,10,1500)&&num(minKnownPct,70,100)&&
    num(maxOvermaskPct,0,25)&&num(minChangedPct,5,100)&&int(minVisibleProbes,1,6)&&int(minForegroundPx,0,3000)&&
    int(subsamples,1,3)&&int(tolerance8,0,25),'unsafe fit, color or proof gate');
  need(oldScreen.every(x=>foreground.every(y=>diff(x,0,y)>2*tolerance8))&&
    markers.every((x,j)=>markers.every((m,k)=>j===k||diff(x.rgb,0,m.rgb)>2*markTolerance8)),'overlapping foreground/signature/marker labels');
  const limits={markTolerance8,maxWitnessPx,maxCornerSpeedPxS,minKnownPct,maxOvermaskPct,minChangedPct,minVisibleProbes,minForegroundPx,subsamples};
  return {w,h,aw,ah,clock,artClock,frames,corners,bezel,markers,cues,activeUV,limits,
    colours:{oldScreen,foreground,tolerance8},expectedKey:a.expectedKey,
    detector:{tolerance8:markTolerance8,minPixels:5,maxPixels:200,maxDiameter:21,minFill:.38}};
}

function frameCheck(f,q,prev,GtaError){
  const {w,h,aw,ah,limits:g}=q,fitSrc=markerComponents(f.rgb,q.markers,f.sourceFrame,w,h,q.detector),
    bound={sourceFrame:f.sourceFrame,artFrame:f.artwork.artFrame,cue:f.cue,sourceSha256:f.sourceSha256,
      rgbSha256:f.rgbSha256,maskSha256:f.maskSha256,artSha256:f.artwork.sourceSha256};
  const no=(reason,rest={})=>({...bound,state:'blocked',reason,detail:rest});
  const failed=q.markers.filter(m=>!fitSrc.points[m.id]).map(m=>({id:m.id,diagnostic:fitSrc.diagnostic[m.id]}));
  if(failed.length)return no('missing_or_ambiguous_marker',{failed});
  const corners=q.corners.map(m=>fitSrc.points[m.id]),witnesses=q.bezel.map(m=>({id:m.id,uv:m.uv,pixel:fitSrc.points[m.id]}));
  const map=prepareScreenInset({frame:[w,h],texture:[aw,ah],corners,witnesses,tolerancePx:g.maxWitnessPx},q.activeUV,GtaError);
  const witnessPx=map.witnesses?.length?Math.max(...map.witnesses.map(o=>o.errorPx)):null;
  if(map.state!=='fitted')return no('bezel_projection_refused',{geometry:map.reason,witnesses:map.witnesses,bezelWorstPx:witnessPx});
  if(prev?.length){
    const peak=Math.max(...prev.map((c,i)=>Math.hypot(c[0]-corners[i][0],c[1]-corners[i][1])))*q.clock.num/q.clock.den;
    if(peak>g.maxCornerSpeedPxS)return no('native_screen_jump',{maxCornerSpeedPxS:R(peak),bezelWorstPx:witnessPx});
  }
  for(const a of f.artwork.probes){
    const k=3*(Math.floor(a.uv[1]*ah)*aw+Math.floor(a.uv[0]*aw));
    const delta=diff(f.artwork.rgb,k,a.rgb);
    if(delta>a.tolerance8)return no('artwork_frame_probe_mismatch',{id:a.id,delta8:delta,bezelWorstPx:witnessPx});
  }
  const protect=Buffer.alloc(w*h),classification=new Uint8Array(w*h),c=q.colours;
  let interior=0,unknown=0,fg=0,maskedScreen=0,oldScreen=0,omitted=0;
  let firstOmitted=null;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,j=3*i,uv=map.unproject(x+.5,y+.5);
    const old=c.oldScreen.some(k=>diff(f.rgb,j,k)<=c.tolerance8),fore=c.foreground.some(k=>diff(f.rgb,j,k)<=c.tolerance8);
    if(!old||f.mask[i])protect[i]=255; // do not touch unknown source color, even near a fractional aperture edge
    if(!uv||!uv.every(v=>num(v,.03,.97)))continue;
    interior++;
    if(old){classification[i]=1;oldScreen++;if(f.mask[i])maskedScreen++;}
    else if(fore){classification[i]=2;fg++;if(!f.mask[i]){omitted++;firstOmitted??=[x,y];}}
    else unknown++;
  }
  const counts={interior,unknown,foreground:fg,oldScreen,maskedScreen,omitted};
  if(interior<24||100*(interior-unknown)<g.minKnownPct*interior)
    return no('insufficient_independent_source_colour',{...counts,bezelWorstPx:witnessPx});
  if(omitted)return no('foreground_holdout_omitted',{...counts,firstOmitted,bezelWorstPx:witnessPx});
  if(fg<g.minForegroundPx)return no('required_foreground_not_observed',{...counts,bezelWorstPx:witnessPx});
  if(oldScreen<12||100*maskedScreen>g.maxOvermaskPct*oldScreen)
    return no('exposed_screen_overmasked',{...counts,bezelWorstPx:witnessPx});
  const d=map.raster(f.rgb,f.artwork.rgb,protect,g.subsamples);
  let changed=0,changedInterior=0,unauthorized=0,unchangedOutside=0;
  for(let i=0;i<w*h;i++){
    const a=diff(f.rgb,3*i,d.out,3*i);
    if(a){changed++;if(classification[i]===1)changedInterior++;if(protect[i]||d.statuses[i]!==2)unauthorized++;}
    else if(d.statuses[i]!==2)unchangedOutside++;
  }
  const stats={...counts,changed,changedInterior,unauthorized,unchangedOutside,bezelWorstPx:witnessPx};
  if(unauthorized)return no('insertion_outside_permitted_pixels',stats);
  if(100*changedInterior<g.minChangedPct*(oldScreen-maskedScreen))return no('insufficient_actual_picture_change',stats);
  const probes=f.artwork.probes.map(a=>{
    const xy=map.projection(...a.uv),x=Math.floor(xy[0]),y=Math.floor(xy[1]),i=y*w+x;
    const sampled=d.statuses[i],originalChanged=diff(f.rgb,3*i,d.out,3*i)>2,rgb=Array.from(d.out.subarray(i*3,i*3+3));
    const error8=diff(d.out,3*i,a.rgb),protectedByForeground=classification[i]===2&&f.mask[i]===255;
    const state=sampled===3&&protectedByForeground?'occluded':sampled!==2?'unavailable':
      error8<=a.tolerance8&&originalChanged?'passed':'mismatch';
    return {id:a.id,pixel:[x,y],expectedRGB:a.rgb,rgb,error8,state};
  });
  const visible=probes.filter(x=>x.state==='passed').length;
  if(probes.some(x=>x.state==='mismatch')||visible<g.minVisibleProbes)return no('output_artwork_probe_refused',{...stats,visible,probes});
  return {...bound,state:'checked',reason:null,detail:{...stats,visible,probes,bezel:map.witnesses},
    physicalCorners:corners,out:d.out,diag:d.diag,outputRgbSha256:sha(d.out),supportRgbSha256:sha(d.diag)};
}
function bind(x){
  const {out,diag,physicalCorners,...p}=x;
  return p;
}
function append(s,q,f,row){
  const render=f.state==='checked',make=(rgb,note)=>encodeDepthRGBA(q.w,q.h,opaqueRGBA(rgb,q.w*q.h),TAG+' '+note);
  const images=[['original',make(row.rgb,'Exact original supplied RGB, repacked.')]];
  if(render){images.push(['insert',make(f.out,'Checked screen insert.' )],['support',make(f.diag,'Coverage/foreground protection, not footage.')]);}
  const out=Object.fromEntries(images.map(([k,b])=>[k,{sha256:sha(b),image:null}]));
  if(s.images.length+images.length>12||[...s.images.map(x=>x.data?.length??0),...images.map(x=>4*Math.ceil(x[1].length/3))].reduce((a,b)=>a+b,0)>OUT)
    return {...out,issue:'attachment_budget'};
  for(const [k,b] of images){
    s.images.push({mimeType:'image/png',data:b.toString('base64'),via:'supplied-screen-playback',note:TAG+' '+k});
    out[k].image=s.images.length;
  }
  return out;
}
export function createScreenPlayback({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('screenPlayback: '+why);},saved=new WeakMap();
  function plan(raw){
    const q=fetch(raw,need),frames=[];
    let prev=null;
    for(const f of q.frames){
      const o=frameCheck(f,q,prev,GtaError);
      prev=o.physicalCorners??null;frames.push(o);
    }
    const failed=frames.filter(x=>x.state!=='checked'),summary=(f)=>({sourceFrame:f.sourceFrame,artFrame:f.artFrame,
      cue:f.cue,state:f.state,reason:f.reason,bezelWorstPx:f.detail.bezelWorstPx??null,changed:f.detail.changed??null,visibleProbes:f.detail.visible??null});
    const bound=frames.map(bind),renderKey=sha(JSON.stringify({format:FORMAT,
      clock:q.clock,artClock:q.artClock,sourceSize:[q.w,q.h],artSize:[q.aw,q.ah],
      activeUV:q.activeUV,markers:q.markers,colours:q.colours,limits:q.limits,cues:q.cues,
      artwork:q.frames.map(t=>t.artwork.probes),frames:bound}));
    if(q.expectedKey!==undefined&&q.expectedKey!==renderKey)return {...scope(),state:'blocked',reason:'render_key_mismatch',renderKey};
    const state=failed.length?'blocked':'checked';
    const out={...scope(),state,reason:failed.length?'one_or_more_native_frames_refused':null,renderKey,clock:{...q.clock},
      artClock:{...q.artClock},size:[q.w,q.h],frames:frames.map(summary),failedFrames:failed.map(x=>x.sourceFrame)};
    saved.set(out,{q,frames,bound,state,renderKey});
    return out;
  }
  function frame(original,sourceFrame,opts={}){
    const o=saved.get(original);need(o,'expected original same-script plan');
    const {attach=true}=rec(opts,['attach'],need,'frame options');
    need(int(sourceFrame,o.q.clock.firstFrame,o.q.clock.exclusiveEnd-1)&&typeof attach==='boolean','unavailable source frame or attachment flag');
    const i=sourceFrame-o.q.clock.firstFrame,t=o.frames[i];
    return {...scope(),renderKey:o.renderKey,...structuredClone(bind(t)),images:attach?append(s,o.q,t,o.q.frames[i]):null};
  }
  function handoff(original){
    const o=saved.get(original);need(o,'expected original same-script plan');
    if(o.state!=='checked')return {...scope(),state:'blocked',reason:'all_native_frames_must_pass',renderKey:o.renderKey};
    const q=o.q;
    return {...scope(),state:'verified',renderKey:o.renderKey,clock:{...q.clock},artClock:{...q.artClock},cues:q.cues.map(c=>({...c})),size:[q.w,q.h],
      frameBindings:o.bound.map(({detail,...p})=>({...p,visibleProbes:detail.visible,changedPixels:detail.changed}))};
  }
  function extract(original){ // not registered with MCP; only the trusted local writer consumes bytes
    const o=saved.get(original);need(o?.state==='checked','only a fully checked take can expose output picture data');
    return o.frames.map(x=>Buffer.from(x.out));
  }
  return {api:{plan,frame,handoff},extract};
}
export function install({GtaError,s}){return {globals:{screenPlayback:createScreenPlayback({GtaError,s}).api}};}
