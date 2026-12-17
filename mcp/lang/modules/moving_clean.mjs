// A checked background from moving, supplied cameras; cannot acquire a plate or infer missing surfaces.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeStill} from './capture.mjs';
import {parseDepthCamera,rasterizeDepthSource,encodeDepthRGBA} from './depth_plate.mjs';

const tags=['moving clean plate','background restoration','RGB-D','parallax','withheld cameras','selective composite','foreground exclusion','offline'];
export const api=[
  {name:'movingClean.build',sig:'movingClean.build({target,sources,controls,requires?,policy?,expectedKey?,attach?})',
    returns:'{state,proofKey?,counts?,controls?,requires?,images?,executed:false,visualConfirmed:null}',
    required:['state','source','visualConfirmed','executed'],tags,
    summary:'Offline. Reproject bounded moving-camera RGB-D with global surface IDs and exclusions, requiring disjoint calibrated build and withheld baselines. Withhold nearer conflicts, holes and drift. Emit actual alpha and evidence PNGs, not inpaint or camera/game approval.',
    example:'return movingClean.build(spec)'},
  {name:'movingClean.trace',sig:'movingClean.trace(original, [[x,y],...])',
    returns:'{state,proofKey,pixels,executed:false,visualConfirmed:null}',
    required:['state','source','visualConfirmed','executed'],tags,
    summary:'Explain exact selected source, projected sample location, depths, surface and color evidence for up to six target pixels. Takes an original same-script build, including blocked builds with diagnostically usable data.',
    example:'const plate=movingClean.build(spec); return movingClean.trace(plate, [[4,4],[8,6]])'},
  {name:'movingClean.deliver',sig:'movingClean.deliver(original,{target:{png|rgb8},rects,mask8?,expectedKey?,attach?})',
    returns:'{state,proofKey,reason?,image?,imageSha256?,executed:false,visualConfirmed:null}',
    required:['state','source','visualConfirmed','executed'],tags,
    summary:'Repair only the declared destination mask. Require every replaced pixel to be witnessed and untouched target-pixel agreement on a full exterior seam plus protected control fences. Preserve every other RGB byte and refuse the entire blend when a check fails.',
    example:'const plate=movingClean.build(spec); return movingClean.deliver(plate,{target:occupied,rects:[[4,4,8,7]]})'},
];

const FORMAT='auteur.moving-clean/1',MAX_CHARS=3*1024*1024,MAX_SOURCE_PIXELS=165000,MAX_OUT=8*1024*1024;
const label='AUTEUR OFFLINE MOVING CLEAN STAGE FROM SUPPLIED PIXELS; NOT GAME CAPTURE.';
const meta=()=>({format:FORMAT,source:'supplied-moving-camera-rgbd',executed:false,visualConfirmed:null,cameraCalibrationConfirmed:null,worldGeometryConfirmed:null});
const num=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi,int=(v,l,h)=>Number.isSafeInteger(v)&&num(v,l,h);
const sha=b=>createHash('sha256').update(b).digest('hex'),key=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const name=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,31}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const R=x=>Number(x.toFixed(7)),own=(x,k)=>Object.getOwnPropertyDescriptor(x,k);
const data=d=>d&&d.enumerable&&Object.hasOwn(d,'value');
const PNG=Buffer.from('89504e470d0a1a0a','hex');
const chunks=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
const evidence=Object.freeze({
  no_projection:'30343e',build_short:'3575ae',build_surface:'8c4cbb',build_colour:'d34248',
  witness_short:'e1a332',nearer_witness:'ad385f',witness_geometry:'85328c',witness_colour:'e76d2d',supported:'e9eff3',
});
const states=Object.keys(evidence),code=Object.fromEntries(states.map((x,i)=>[x,i])),colours=states.map(x=>Buffer.from(evidence[x],'hex'));

function record(v,allowed,need,where){
  need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(v),ks=Reflect.ownKeys(v),o=Object.create(null);
  need(!p||!isProxy(p)&&Object.getPrototypeOf(p)===null,'use a plain '+where+' record');
  need(ks.length<=allowed.length,'too many '+where+' fields');
  for(const k of ks){const d=own(v,k);need(typeof k==='string'&&allowed.includes(k)&&data(d),'unexpected '+where+' field');o[k]=d.value;}
  return o;
}
function list(v,lo,hi,need,where){
  need(!isProxy(v)&&Array.isArray(v)&&int(v.length,lo,hi),'invalid '+where+' count');
  const ks=Reflect.ownKeys(v);need(ks.pop()==='length'&&ks.length===v.length,'use dense '+where+' array');
  return ks.map((k,i)=>{const d=own(v,k);need(k===String(i)&&data(d),'unexpected '+where+' element');return d.value;});
}
function base(s,n,budget,need,where){
  need(typeof s==='string'&&s.length>0&&s.length%4===0&&s.length<=budget.remaining&&
    (n===null||s.length===4*Math.ceil(n/3))&&/^[a-zA-Z0-9+/]+={0,2}$/.test(s),'invalid '+where+' base64 or budget');
  budget.remaining-=s.length;
  const b=Buffer.from(s,'base64');
  need((n===null||b.length===n)&&b.toString('base64')===s,'bad '+where+' encoding or raster length');
  return b;
}
function pixelsPNG(s,w,h,budget,need,where){
  const b=base(s,null,budget,need,where),sourceSha256=sha(b);
  need(b.length>=45&&b.subarray(0,8).equals(PNG),'invalid '+where+' PNG prefix');
  let n=0,srgb=false,i=8;
  while(i+12<=b.length){
    const l=b.readUInt32BE(i),stop=i+12+l,t=b.toString('ascii',i+4,i+8);
    need(++n<=2048&&stop<=b.length&&chunks.has(t),'unsupported '+where+' PNG chunks or profile');
    if(t==='sRGB'){need(!srgb&&l===1&&b[i+8]<=3,'invalid '+where+' PNG sRGB marker');srgb=true;}
    i=stop;
  }
  need(i===b.length,'trailing '+where+' PNG bytes');
  let decoded;
  try {decoded=decodeStill({width:w,height:h,data:s,bytes:b.length,mimeType:'image/png'},320);}
  catch(e){need(false,'cannot decode '+where+': '+e.message);}
  const {px,channels}=decoded;
  if(channels===3)return {rgb:px,sourceSha256};
  const rgb=Buffer.alloc(w*h*3);
  for(let i=0;i<w*h;i++)px.copy(rgb,3*i,4*i,4*i+3);
  return {rgb,sourceSha256};
}
function pixels(f,w,h,budget,need,where){
  need((f.png===undefined)!==(f.rgb8===undefined),'supply one PNG or RGB8 for '+where);
  if(f.png!==undefined)return pixelsPNG(f.png,w,h,budget,need,where);
  const rgb=base(f.rgb8,w*h*3,budget,need,where);
  return {rgb,sourceSha256:sha(rgb)};
}
function rect(v,w,h,need,where){
  const b=list(v,4,4,need,where);
  need(b.every((x,i)=>int(x,0,i%2?h:w))&&b[0]<b[2]&&b[1]<b[3],'invalid half-open '+where);
  return b;
}
const size=b=>(b[2]-b[0])*(b[3]-b[1]);
const overlap=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
function across(b,w,visit){
  for(let y=b[1];y<b[3];y++)for(let x=b[0];x<b[2];x++)visit(y*w+x,x,y);
}
function binary(v,n,budget,need,where){
  if(v===undefined)return null;
  const b=base(v,n,budget,need,where);
  need(b.every(x=>x===0||x===255),where+' must be binary 0/255');
  return b;
}
function parse(raw,need){
  const q=record(raw,['target','sources','controls','requires','policy','expectedKey','attach'],need,'clean stage'),
    target=parseDepthCamera(q.target,need),{w,h}=target;
  const opts=record(q.policy??{},['depthTolM','buildTol8','witnessTol8','minBuild','minWitness','minBaselineM','maxJumpM','maxJumpFrac','maxEdgePx'],need,'policy');
  const {depthTolM=.025,buildTol8=8,witnessTol8=12,minBuild=2,minWitness=2,minBaselineM=.04,
    maxJumpM=.12,maxJumpFrac=.035,maxEdgePx=12}=opts;
  need(num(depthTolM,.001,.12)&&int(buildTol8,0,20)&&int(witnessTol8,0,25)&&int(minBuild,2,4)&&int(minWitness,2,3)&&
    num(minBaselineM,.01,4)&&num(maxJumpM,0,3)&&num(maxJumpFrac,0,.2)&&num(maxEdgePx,1,24),'invalid build/witness or raster bounds');
  need(q.expectedKey===undefined||key(q.expectedKey),'invalid expected plate key');
  need(q.attach===undefined||typeof q.attach==='boolean','invalid attach flag');
  const controls=list(q.controls,1,4,need,'controls').map(v=>{
    const f=record(v,['id','rect','surface','minTexture8','maxDelta8'],need,'control'),
      b=rect(f.rect,w,h,need,'control rectangle'),{id,surface,minTexture8=8,maxDelta8=witnessTol8}=f;
    need(name(id)&&int(surface,1,255)&&size(b)>=16&&num(minTexture8,4,90)&&int(maxDelta8,0,20),'invalid textured control');
    return {id,rect:b,surface,minTexture8,maxDelta8};
  });
  const required=list(q.requires??[],0,6,need,'required regions').map(v=>{
    const f=record(v,['id','rect','surface','minSupportedPct'],need,'required region'),b=rect(f.rect,w,h,need,'required rectangle'),
      {id,surface,minSupportedPct=100}=f;
    need(name(id)&&(surface===undefined||int(surface,1,255))&&num(minSupportedPct,50,100),'invalid required region');
    return {id,rect:b,surface:surface??null,minSupportedPct};
  });
  const guards=[...controls,...required];
  need(new Set(guards.map(o=>o.id)).size===guards.length&&!guards.some((r,i)=>guards.slice(0,i).some(b=>overlap(r.rect,b.rect))),
    'use separate, named, disjoint control and required regions');
  const budget={remaining:MAX_CHARS},ids=new Set(),fingerprints=new Set();
  let total=0;
  const sources=list(q.sources,4,7,need,'sources').map(v=>{
    const f=record(v,['id','role','view','png','rgb8','depth16le','surface8','unitM','exclude','mask8'],need,'supplied source'),
      view=parseDepthCamera(f.view,need),n=view.w*view.h,{id:sourceId,role,unitM=.001}=f;
    need(name(sourceId)&&!ids.has(sourceId)&&(role==='build'||role==='witness')&&num(unitM,.0001,.05),'bad or duplicate source ID, role or depth unit');
    ids.add(sourceId);
    need((total+=n)<=MAX_SOURCE_PIXELS,'too many source pixels');
    const {rgb,sourceSha256}=pixels(f,view.w,view.h,budget,need,sourceId),rgbSha256=sha(rgb);
    need(!fingerprints.has(rgbSha256),'identical decoded frames cannot count as new camera witnesses');
    fingerprints.add(rgbSha256);
    const depth=base(f.depth16le,2*n,budget,need,sourceId+' depth16le'),surfaces=base(f.surface8,n,budget,need,sourceId+' surface8'),
      excluded=binary(f.mask8,n,budget,need,sourceId+' foreground mask')??Buffer.alloc(n);
    const depthSha256=sha(depth),surfaceSha256=sha(surfaces);
    for(const v of list(f.exclude??[],0,12,need,'source exclusion rectangles')){
      const b=rect(v,view.w,view.h,need,'source exclusion');
      for(let y=b[1];y<b[3];y++)excluded.fill(255,y*view.w+b[0],y*view.w+b[2]);
    }
    const maskSha256=sha(excluded);
    let excludedPixels=0;
    for(let i=0;i<n;i++)if(excluded[i]){surfaces[i]=0;excludedPixels++;}
    return {name:sourceId,role,view,rgb,depth,surfaces,unitM,sourceSha256,rgbSha256,depthSha256,surfaceSha256,maskSha256,excludedPixels};
  }).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const B=sources.filter(x=>x.role==='build'),W=sources.filter(x=>x.role==='witness');
  need(B.length>=minBuild&&W.length>=minWitness&&B.length<=4&&W.length<=3,'insufficient declared independent build and witness cameras');
  let baseline=Infinity;
  for(let i=0;i<sources.length;i++)for(let j=i+1;j<sources.length;j++){
    const a=sources[i].view.pos,b=sources[j].view.pos;
    baseline=Math.min(baseline,Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]));
  }
  need(baseline>=minBaselineM-1e-10,'camera centers are too close to count as separate baselines');
  const policy={depthTolM,buildTol8,witnessTol8,minBuild,minWitness,minBaselineM,maxJumpM,maxJumpFrac,maxEdgePx};
  return {target,sources,controls,required,policy,baseline,attach:q.attach??true,expectedKey:q.expectedKey};
}
const delta=(a,ai,b,bi)=>Math.max(Math.abs(a[ai]-b[bi]),Math.abs(a[ai+1]-b[bi+1]),Math.abs(a[ai+2]-b[bi+2]));
function recover(f,plates,i){
  const {depthTolM:d,buildTol8:bt,witnessTol8:wt,minBuild,minWitness}=f.policy,j=i*3;
  const built=[],seen=[];
  let z=Infinity;
  for(let k=0;k<plates.length;k++){
    const zz=plates[k].depth[i];
    if(!Number.isFinite(zz))continue;
    if(f.sources[k].role==='build'){built.push(k);z=Math.min(z,zz);}
    else seen.push(k);
  }
  const front=built.filter(k=>plates[k].depth[i]<=z+d+1e-8),side=front.length?plates[front[0]].surface[i]:0;
  const witnesses=seen.filter(k=>Math.abs(plates[k].depth[i]-z)<=d+1e-8&&plates[k].surface[i]===side);
  const trace={built,seen,front,witnesses,side,z,worst:null,owner:-1,state:null};
  const done=state=>(trace.state=state,trace);
  if(!built.length&&!seen.length)return done('no_projection');
  if(front.length<minBuild)return done('build_short'); // no vote for farther geometry behind unmatched nearest
  if(!front.every(k=>plates[k].surface[i]===side))return done('build_surface');
  if(seen.some(k=>plates[k].depth[i]<z-d-1e-8))return done('nearer_witness');
  if(seen.some(k=>Math.abs(plates[k].depth[i]-z)<=d+1e-8&&plates[k].surface[i]!==side))
    return done('witness_geometry');
  let best=Infinity,assembled=-1;
  for(const k of front){
    let cost=0;
    for(const r of front){
      const diff=delta(plates[k].rgb,j,plates[r].rgb,j);
      if(diff>bt)return done('build_colour');
      cost+=diff;
    }
    if(cost<best){best=cost;assembled=k;}
  }
  if(witnesses.length<minWitness)return done(seen.length>=minWitness?'witness_geometry':'witness_short');
  let worst=0;
  for(const k of witnesses) for(const b of front) {
    // All qualifying build/witness encoded colours, not just a fitted average.
    worst=Math.max(worst,delta(plates[b].rgb,j,plates[k].rgb,j));
    if(Math.abs(plates[b].depth[i]-plates[k].depth[i])>d+1e-8)return done('witness_geometry');
  }
  trace.worst=worst;
  if(worst>wt)return done('witness_colour');
  trace.owner=assembled;
  return done('supported');
}
function reportRegions(q,rgba,surfaces,worst){
  const {target:{w},controls,required}=q;
  function region(r,control){
    const n=size(r.rect),sum=[0,0,0],sq=[0,0,0];let ok=0,peak8=0,wrongSurface=0;
    across(r.rect,w,i=>{
      const j=4*i;
      if(rgba[j+3]!==255)return;
      if(r.surface!==null&&surfaces[i]!==r.surface){wrongSurface++;return;}
      ok++;peak8=Math.max(peak8,worst[i]);
      for(let c=0;c<3;c++){const a=rgba[j+c];sum[c]+=a;sq[c]+=a*a;}
    });
    const coverage=100*ok/n,texture=ok?Math.sqrt(Math.max(0,sq.reduce((a,x,c)=>a+x/ok-(sum[c]/ok)**2,0)/3)):0;
    const state=wrongSurface?'wrong_surface':coverage<(control?100:r.minSupportedPct)-1e-9?'insufficient_witnesses':
      control&&peak8>r.maxDelta8?'colour_drift':control&&texture<r.minTexture8?'weak_texture':'passed';
    return {id:r.id,rect:Object.freeze([...r.rect]),pixels:n,supported:ok,wrongSurface,coveragePct:R(coverage),peakWitnessDelta8:peak8,
      ...(control?{texture8:R(texture)}:{}),state};
  }
  return {controls:controls.map(r=>region(r,true)),requires:required.map(r=>region(r,false))};
}
function append(s,items,need){
  need(Array.isArray(s?.images),'no image attachment sink');
  let count=s.images.reduce((n,x)=>n+(x.data?.length??0),0);
  const blobs=items.map(([i,b])=>[i,b.toString('base64')]);
  count+=blobs.reduce((n,x)=>n+x[1].length,0);
  if(count>MAX_OUT||s.images.length+items.length>12)return [];
  return blobs.map(([type,b])=>{
    s.images.push({data:b,mimeType:'image/png',via:'supplied-rgbd',note:label+' '+type+' PNG.'});
    return s.images.length;
  });
}
export function install({GtaError,s}){
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('movingClean: '+why);};
  function build(raw){
    const q=parse(raw,need),{target,policy}=q,{w,h}=target,n=w*h,work={used:0,exceeded:false},plates=[];
    for(const a of q.sources){
      plates.push(rasterizeDepthSource(a,target,{jump:policy.maxJumpM,frac:policy.maxJumpFrac,edge:policy.maxEdgePx},work));
      if(work.exceeded)return {...meta(),state:'blocked',reason:'projection_budget',testedSamples:work.used};
    }
    const rgba=Buffer.alloc(4*n),diag=Buffer.alloc(4*n),selectedSurface=new Uint8Array(n),worst=new Uint8Array(n),
      histogram=new Uint32Array(states.length),owners=Object.fromEntries(q.sources.filter(x=>x.role==='build').map(x=>[x.name,0]));
    for(let i=0;i<n;i++){
      const row=recover(q,plates,i),k=code[row.state],j=4*i;
      histogram[k]++;colours[k].copy(diag,j);diag[j+3]=255;
      if(row.owner===-1)continue;
      const p=plates[row.owner],a=3*i;
      rgba[j]=p.rgb[a];rgba[j+1]=p.rgb[a+1];rgba[j+2]=p.rgb[a+2];rgba[j+3]=255;
      selectedSurface[i]=row.side;worst[i]=row.worst;owners[p.name]++;
    }
    const counts=Object.fromEntries(states.map((x,i)=>[x,histogram[i]])),regions=reportRegions(q,rgba,selectedSurface,worst),
      passed=[...regions.controls,...regions.requires].every(r=>r.state==='passed'),state=passed?'qualified':'blocked';
    const sources=q.sources.map(({name:id,role,view,unitM,sourceSha256,rgbSha256,depthSha256,surfaceSha256,maskSha256,excludedPixels})=>
      ({id,role,view,unitM,sourceSha256,rgbSha256,depthSha256,surfaceSha256,maskSha256,excludedPixels}));
    // Bind semantics and uncompressed bytes, independent of zlib's version-specific compression.
    const plateRasterSha256=sha(rgba),evidenceRasterSha256=sha(diag),proofKey=sha(JSON.stringify({
      format:FORMAT,target,sources,policy,controls:q.controls,requires:q.required,plateRasterSha256,evidenceRasterSha256,
    }));
    if(q.expectedKey!==undefined&&q.expectedKey!==proofKey)
      return {...meta(),state:'blocked',reason:'plate_key_mismatch',proofKey};
    const out={...meta(),state,reason:passed?null:'control_or_required_region_failed',proofKey,width:w,height:h,
      counts,...regions,minAuthoredBaselineM:R(q.baseline),buildOwners:owners,evidence,
      sources:sources.map(({view,...x})=>x),
      images:{plate:null,evidence:null,issue:null},plateRasterSha256,evidenceRasterSha256,work:work.used};
    if(q.attach){
      const platePng=encodeDepthRGBA(w,h,rgba,label+' Transparent holes are not inferred.'),
        evidencePng=encodeDepthRGBA(w,h,diag,label+' Support-state mask, not footage.');
      [out.images.plate=null,out.images.evidence=null]=append(s,[['background',platePng],['support',evidencePng]],need);
      Object.assign(out.images,{plateSha256:sha(platePng),evidenceSha256:sha(evidencePng),issue:out.images.plate?null:'attachment_budget'});
    }
    saved.set(out,{q,plates,rgba,proofKey,passed});
    return out;
  }
  function trace(p,coords){
    const o=saved.get(p);
    need(o,'trace needs the original same-script build with diagnostic pixels');
    const {q,plates,proofKey}=o,{w,h}=q.target;
    const rows=list(coords,1,6,need,'pixel indices').map(v=>{
      const [x,y]=list(v,2,2,need,'pixel index');
      need(int(x,0,w-1)&&int(y,0,h-1),'target pixel index is outside the raster');
      const i=y*w+x,row=recover(q,plates,i);
      const samples=[...row.built,...row.seen].map(k=>{
        const a=plates[k];
        return {id:a.name,role:q.sources[k].role,depthM:R(a.depth[i]),surface:a.surface[i],rgb:Array.from(a.rgb.subarray(i*3,i*3+3)),
          sourceCenterPx:[R(a.sampleUV[i*2]),R(a.sampleUV[i*2+1])],nearestBuild:row.front.includes(k),checked:row.witnesses.includes(k)};
      });
      return {pixel:[x,y],state:row.state,owner:row.owner<0?null:plates[row.owner].name,
        witnessDelta8:row.worst,samples};
    });
    return {...meta(),state:'traced',proofKey,pixels:rows};
  }
  function deliver(p,raw){
    const o=saved.get(p);
    need(o,'deliver needs the original same-script build with diagnostic pixels');
    const {q,rgba,proofKey}=o,{w,h}=q.target,n=w*h;
    const no=(reason,detail={})=>({...meta(),state:'blocked',reason,proofKey,image:null,...detail});
    if(!o.passed)return no('source_build_not_qualified');
    const x=record(raw,['target','rects','mask8','expectedKey','attach','seamTol8'],need,'delivery'),
      {seamTol8=10,attach=true}=x;
    need(int(seamTol8,0,20)&&typeof attach==='boolean'&&(x.expectedKey===undefined||key(x.expectedKey)),'invalid delivery bounds or plate key');
    if(x.expectedKey!==undefined&&x.expectedKey!==proofKey)return no('plate_key_mismatch');
    const budget={remaining:MAX_CHARS},f=record(x.target,['png','rgb8'],need,'destination raster'),
      d=pixels(f,w,h,budget,need,'destination'),optional=binary(x.mask8,n,budget,need,'destination repair mask'),
      allowed=Buffer.alloc(n),mask=Buffer.alloc(n);
    const rects=list(x.rects,1,10,need,'permission rectangles').map(v=>rect(v,w,h,need,'destination permission'));
    for(const b of rects)across(b,w,i=>{allowed[i]=255;});
    for(let i=0;i<n;i++){
      if(optional?.[i]&&!allowed[i])return no('mask_outside_permission',{at:[i%w,Math.floor(i/w)]});
      mask[i]=optional?optional[i]:allowed[i];
    }
    for(const g of q.controls){
      let di=0,intersection=false;
      across(g.rect,w,i=>{if(mask[i])intersection=true;di=Math.max(di,delta(d.rgb,i*3,rgba,i*4));});
      if(intersection)return no('protected_control_in_repair',{control:g.id});
      if(di>g.maxDelta8)return no('destination_control_drift',{control:g.id,delta8:di});
    }
    const border=new Uint8Array(n),unknown=[];
    let planned=0,failed=0;
    for(let i=0;i<n;i++)if(mask[i]){
      planned++;
      const x=i%w,y=Math.floor(i/w);
      if(x===0||x===w-1||y===0||y===h-1)return no('repair_touches_unwitnessed_image_edge',{at:[x,y]});
      if(rgba[4*i+3]!==255){failed++;if(unknown.length<8)unknown.push([x,y]);}
      // Closed eight-neighbor complement: include diagonals and inside holes.
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const j=i+dy*w+dx;
        if(!mask[j])border[j]=1;
      }
    }
    if(!planned)return no('empty_mask');
    if(failed)return no('unwitnessed_repair_pixels',{planned,failed,first:unknown});
    let seamPixels=0,seamPeak8=0;
    for(let i=0;i<n;i++)if(border[i]){
      seamPixels++;
      if(rgba[4*i+3]!==255)return no('unwitnessed_untouched_seam',{at:[i%w,Math.floor(i/w)]});
      const v=delta(d.rgb,i*3,rgba,i*4);seamPeak8=Math.max(seamPeak8,v);
      if(v>seamTol8)return no('untouched_seam_drift',{at:[i%w,Math.floor(i/w)],delta8:v});
    }
    const restored=Buffer.alloc(n*4);
    let changed=0;
    for(let i=0;i<n;i++){
      const j=4*i,k=3*i;
      if(mask[i]){rgba.copy(restored,j,j,j+3);if(delta(d.rgb,k,rgba,j)!==0)changed++;}
      else d.rgb.copy(restored,j,k,k+3);
      restored[j+3]=255;
    }
    const rasterSha256=sha(restored),destinationSha256=d.sourceSha256,repairMaskSha256=sha(mask),
      deliveryKey=sha(JSON.stringify({format:FORMAT,proofKey,destinationSha256,repairMaskSha256,rasterSha256,seamTol8}));
    const b=encodeDepthRGBA(w,h,restored,label+' Selective supplied-image repair; no camera/scene approval.'),
      [image=null]=attach?append(s,[['selective repair',b]],need):[];
    return {...meta(),proofKey,deliveryKey,state:'rendered',image,imageIssue:attach&&!image?'attachment_budget':null,
      imageSha256:sha(b),rasterSha256,destinationSha256,repairMaskSha256,
      plannedPixels:planned,changedPixels:changed,unchangedOutside:n-planned,seamPixels,seamPeak8};
  }
  return {globals:{movingClean:{build,trace,deliver}}};
}
