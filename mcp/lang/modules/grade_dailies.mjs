// Proof an existing guarded SDR grade onto supplied frame bytes. No derived
// capture provenance, typed chart discovery, HDR or footage alteration.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeGrade} from './colour_grade.mjs';
import {readGrid} from './grade_cube.mjs';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';

const tags=['grade continuity','SDR dailies','withheld reference plates','tone match','pixel proof','offline'];
export const api=[
  {name:'gradeDailies.schema',sig:'gradeDailies.schema()',returns:'{format,brief,workflow,limits,executed:false}',tags,
    summary:'Offline. Read the actual-raster dailies grade contract, fit and withheld requirements and cube export boundary.',
    example:'return gradeDailies.schema()'},
  {name:'gradeDailies.plan',sig:'gradeDailies.plan(brief)',returns:'{state,fit,withheld,next,executed:false}',tags,
    summary:'Offline. Fit one existing Grade from measured chart pixels, bake its exact guarded cube, and independently test its rounded result on untouched held-out reference plates and protected regions.',
    example:'return gradeDailies.plan(dailiesBrief)'},
  {name:'gradeDailies.inspect',sig:'gradeDailies.inspect(original,pair)',returns:'{state,calibration,witnesses,protected,changed,executed:false}',tags,
    summary:'Offline. Read one fit or held-out pair’s actual pixel witness metrics and protected-area proof from the original same-script dailies receipt.',
    example:'return gradeDailies.inspect(dailies,heldOutPair)'},
  {name:'gradeDailies.render',sig:'gradeDailies.render(original,pair)',returns:'{state,image,sha256,diagnosticOnly,executed:false}',tags,
    summary:'Offline. Attach exact sRGB8 PNG bytes after the locked existing cube is applied within authorized screen bounds. A rejected held-out result remains diagnostic only.',
    example:'return gradeDailies.render(dailies,heldOutPair)'},
  {name:'gradeDailies.handoff',sig:'gradeDailies.handoff(original)',returns:'{state,reason?,artifact?,executed:false}',tags,
    summary:'Offline. Seal the image-bound calibration, audited composite hashes, and exact existing local .cube export spec only if every independent plate and control passes.',
    example:'return gradeDailies.handoff(dailies)'},
  {name:'gradeDailies.wirePage',sig:'gradeDailies.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without rounding the grade data or copying truncated reports.',
    example:'return gradeDailies.wirePage(dailies,{offset:0,length:1200})'},
  {name:'gradeDailies.check',sig:'gradeDailies.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Independently refit from actual supplied chart samples and recheck all held-out raster evidence. A copied, modified or rehashed proof cannot stand in for the data.',
    example:'const d=gradeDailies.plan(dailiesBrief); const h=gradeDailies.handoff(d); return h.artifact?gradeDailies.check(dailiesBrief,h.artifact):h'}
];
const format='auteur.grade-dailies/1',packet='auteur.grade-dailies-handoff/1';
const limits='Finite supplied sRGB8 plate pairs with authored pixel correspondences only. No spatial registration, identical subjects, capture provenance, game state, HDR, actual editor interpolation, scene-wide perceptual quality or human grade approval proven.';
const meta=()=>({source:'supplied-sdr-pixels-and-authored-correspondence',visualConfirmed:null,mediaVerified:null,
  liveConfirmed:null,humanReview:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const own=(o,k)=>Object.hasOwn(o,k);
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=o=>sha(canonical(o));
const r5=v=>Number(v.toFixed(5));

function data(x,need){
  let nodes=22000,chars=14*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=17,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=800,'use bounded dense arrays');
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
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3];
const width=a=>a[2]-a[0],height=a=>a[3]-a[1],area=a=>width(a)*height(a);
const inside=(b,a)=>b[0]>=a[0]&&b[1]>=a[1]&&b[2]<=a[2]&&b[3]<=a[3];
const overlap=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
const point=(x,y,r)=>x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];
const rgb=a=>Array.isArray(a)&&a.length===3&&a.every(v=>int(v,0,255));

function parse(raw,images,need){
  const q=fields(data(raw,need),['format','transfer','title','viewport','pairs','grade','limits'],
    ['format','transfer','title','viewport','pairs','grade'],need,'proof');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,48}$/.test(q.title),
    'explicit sRGB8 and a short cube-compatible title are required');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],32,1280)&&int(q.viewport[1],32,720),
    'use an exact 32–1280 by 32–720 proof raster; no rescale');
  const [w,h]=q.viewport;
  const grade=fields(q.grade,['domain','mode','fitTol8','probeTol8','size','guardFade8','maxInterpolationError8','sampling'],
    ['domain'],need,'grade');
  const domain=fields(grade.domain,['min','max'],['min','max'],need,'grade domain');
  need(rgb(domain.min)&&rgb(domain.max)&&domain.min.every((x,i)=>x<domain.max[i]),'use explicit nonempty 8-bit RGB bounds');
  const cfg={domain,mode:grade.mode??'auto',fitTol8:grade.fitTol8??3,probeTol8:grade.probeTol8??4,options:{title:q.title,size:grade.size??17,
    transfer:'srgb',guardFade8:grade.guardFade8??24,maxInterpolationError8:grade.maxInterpolationError8??2,neutralPolicy:'block'},
    sampling:grade.sampling??'tetrahedral'};
  need(['auto','exposure','balance','matrix','affine'].includes(cfg.mode)&&num(cfg.fitTol8,.1,30)&&num(cfg.probeTol8,.1,30)&&
    [17,33].includes(cfg.options.size)&&num(cfg.options.guardFade8,2,100)&&num(cfg.options.maxInterpolationError8,.01,12)&&
    ['trilinear','tetrahedral'].includes(cfg.sampling),'unexpected fitter, cube or interpolation choice');
  const limits=fields(q.limits??{},['chartSpread8','controlMax8','controlTexture8','holdoutTexture8','holdoutTol8','holdoutPermille','minGain8'],
    [],need,'audit limits');
  const policy={chartSpread8:limits.chartSpread8??8,controlMax8:limits.controlMax8??2,controlTexture8:limits.controlTexture8??8,
    holdoutTexture8:limits.holdoutTexture8??10,holdoutTol8:limits.holdoutTol8??4,holdoutPermille:limits.holdoutPermille??980,minGain8:limits.minGain8??3};
  need(int(policy.chartSpread8,0,24)&&int(policy.controlMax8,0,12)&&int(policy.controlTexture8,6,40)&&int(policy.holdoutTexture8,6,40)&&
    int(policy.holdoutTol8,1,24)&&int(policy.holdoutPermille,900,1000)&&num(policy.minGain8,.1,30),'invalid audit bounds');
  need(Array.isArray(q.pairs)&&int(q.pairs.length,2,6)&&q.pairs.length*w*h*2<=6000000,'supply 2–6 aligned picture pairs and at most six million decoded pixels');
  const ids=new Set(),buildFrames=new Set(),checkFrames=new Set();
  const pairs=q.pairs.map(f=>{
    fields(f,['id','role','candidate','reference','apply','charts','checks','controls'],
      ['id','role','candidate','reference','apply','controls'],need,'plate pair');
    need(id(f.id)&&!ids.has(f.id)&&['fit','withheld'].includes(f.role)&&rect(f.apply,w,h),'invalid pair identity, role or apply rectangle');
    ids.add(f.id);
    function picture(input){
      const o=fields(input,['png','image'],[],need,'picture');
      need((typeof o.png==='string'&&!own(o,'image'))||(int(o.image,1,12)&&!own(o,'png')),'supply exact PNG base64 or one original image attachment');
      const p=decodeSdrProofPicture(o,w,h,images,need);
      return {...p,rgbSha256:sha(p.rgb)};
    }
    function observations(raw,min,max,which,charted=false){
      need(Array.isArray(raw)&&int(raw.length,min,max),'invalid '+which+' count in '+f.id);
      const tokens=new Set();
      const p=raw.map(x=>{
        fields(x,['id','candidate','reference',...(charted?['use']:[])],['id','candidate','reference',...(charted?['use']:[])],need,which);
        const a=x.candidate,b=x.reference;
        need(id(x.id)&&!tokens.has(x.id)&&rect(a,w,h)&&rect(b,w,h)&&width(a)===width(b)&&height(a)===height(b)&&
          width(a)>=4&&height(a)>=4&&area(a)<=48000&&(!charted||['train','chartProbe'].includes(x.use)),
          'need distinct labelled equal pixel rectangles for '+which);
        tokens.add(x.id);return x;
      });
      return p;
    }
    const candidate=picture(f.candidate),reference=picture(f.reference);
    const provenance=[candidate.rgbSha256,reference.rgbSha256],pool=f.role==='fit'?buildFrames:checkFrames;
    const seen=f.role==='fit'?checkFrames:buildFrames;
    need(provenance.every(x=>!seen.has(x)),'a fitting and an independent held-out pair reuse the same decoded plate pixels');
    provenance.forEach(x=>pool.add(x));
    const charts=observations(f.charts??[],f.role==='fit'?1:0,f.role==='fit'?28:0,'chart matches',true),
      checks=observations(f.checks??[],f.role==='withheld'?1:0,f.role==='withheld'?8:0,'held-out patches'),
      controls=observations(f.controls,1,8,'protected controls');
    const v=[...charts,...checks];
    for(const [i,r] of v.entries()){
      need(inside(r.candidate,f.apply)&&!controls.some(u=>overlap(u.candidate,r.candidate)||overlap(u.reference,r.reference)),
        'analysis patches must be graded and separate from controls: '+r.id);
      need(!v.slice(0,i).some(u=>overlap(u.candidate,r.candidate)||overlap(u.reference,r.reference)),
        'keep declared paired regions disjoint, including chart probes: '+r.id);
    }
    need(!controls.some((r,i)=>controls.slice(0,i).some(u=>overlap(r.candidate,u.candidate)||overlap(r.reference,u.reference))),
      'protected control rectangles must be disjoint');
    return {...f,candidate,reference,charts,checks,controls};
  });
  const fit=pairs.filter(x=>x.role==='fit'),held=pairs.filter(x=>x.role==='withheld'),charts=fit.flatMap(x=>x.charts);
  need(fit.length>0&&held.length>0&&int(charts.length,5,28)&&charts.filter(x=>x.use==='train').length>=3&&
    charts.filter(x=>x.use==='chartProbe').length>=2&&new Set(charts.map(x=>x.id)).size===charts.length,
    'need an actual fitting chart (3+ training and 2+ disjoint chart probes), plus a separate held-out plate pair');
  return {w,h,cfg,policy,fit,held,pairs};
}

function patchBytes(bytes,w,r){
  const pix=Buffer.alloc(area(r)*3),stride=width(r)*3;
  for(let y=r[1];y<r[3];y++)bytes.copy(pix,(y-r[1])*stride,(y*w+r[0])*3,(y*w+r[2])*3);
  return pix;
}
function stat(bytes){
  const n=bytes.length/3,channels=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];
  for(let i=0;i<bytes.length;i++)channels[i%3][bytes[i]]++;
  const quant=(a,p)=>{
    const rank=Math.max(1,Math.ceil(n*p));let sum=0;
    for(let i=0;i<256;i++){if((sum+=a[i])>=rank)return i;}
    return 255;
  };
  return {median:channels.map(a=>quant(a,.5)),spread8:channels.map(a=>quant(a,.9)-quant(a,.1))};
}
function differences(a,z,w,limit){
  const n=a.length/3,baseline=new Uint32Array(256);
  let largest=0,sum=0,pass=0,first=null;
  for(let i=0;i<a.length;i+=3){
    const d=Math.max(Math.abs(a[i]-z[i]),Math.abs(a[i+1]-z[i+1]),Math.abs(a[i+2]-z[i+2]));
    if(d>limit&&first===null)first={offset:[(i/3)%w,Math.floor(i/3/w)],maxCodeDifference:d};
    if(d<=limit)pass++;
    largest=Math.max(largest,d);sum+=d;baseline[d]++;
  }
  let p95=0,count=0;
  while(p95<255&&(count+=baseline[p95])<Math.ceil(.95*n))p95++;
  return {pixels:n,pass,passPermille:Math.floor(1000*pass/n),worst8:largest,p95,maxChannelMean8:r5(sum/n),first};
}

function controls(b,p){
  return p.controls.map(x=>{
    const a=patchBytes(p.candidate.rgb,b.w,x.candidate),z=patchBytes(p.reference.rgb,b.w,x.reference),
      {spread8}=stat(a),d=differences(a,z,width(x.candidate),b.policy.controlMax8);
    const reason=Math.max(...spread8)<b.policy.controlTexture8?'control_lacks_texture':d.worst8>b.policy.controlMax8?'protected_pair_disagrees':null;
    return {id:x.id,state:reason?'blocked':'checked',reason,differences:d,candidate:x.candidate,reference:x.reference,
      rgbSha256:sha(a),referenceRgbSha256:sha(z),sourceGamutSpread8:spread8};
  });
}
function calibrate(b){
  const patches=[],traces=[],comparedControls=[];
  for(const p of b.fit){
    const C=controls(b,p);
    comparedControls.push({pair:p.id,rows:C});
    const failed=C.find(x=>x.state==='blocked');
    if(failed)return {patches,traces,comparedControls,issue:{code:failed.reason,pair:p.id,id:failed.id}};
    for(const x of p.charts){
      const a=patchBytes(p.candidate.rgb,b.w,x.candidate),z=patchBytes(p.reference.rgb,b.w,x.reference),u=stat(a),v=stat(z);
      const trace={pair:p.id,id:x.id,use:x.use,candidate:x.candidate,reference:x.reference,
        candidatePatchRgbSha256:sha(a),referencePatchRgbSha256:sha(z),sampleSource:u,sampleReference:v};
      traces.push(trace);
      if(Math.max(...u.spread8,...v.spread8)>b.policy.chartSpread8)
        return {patches,traces,comparedControls,issue:{code:'chart_not_uniform_or_contains_edge',pair:p.id,id:x.id}};
      patches.push({id:x.id,use:x.use==='train'?'fit':'holdout',from:u.median,to:v.median});
    }
  }
  return {patches,traces,comparedControls,issue:null};
}
function rgbMap(table,n,mode){
  const cache=new Map();
  return (r,g,b)=>{
    const key=(r*256+g)*256+b;
    if(cache.has(key))return cache.get(key);
    const z=readGrid(table,n,[r/255,g/255,b/255],mode).map(v=>Math.max(0,Math.min(255,Math.round(v*255))));
    if(cache.size<262144)cache.set(key,z);
    return z;
  };
}
function compose(b,p,map){
  const photo=p.candidate.rgb,output=Buffer.from(photo),q=p.apply;let changes=0,excluded=0;
  for(let y=q[1];y<q[3];y++)for(let x=q[0];x<q[2];x++){
    if(p.controls.some(c=>point(x,y,c.candidate))){excluded++;continue;}
    const i=(y*b.w+x)*3,values=map(photo[i],photo[i+1],photo[i+2]);
    for(let k=0;k<3;k++)output[i+k]=values[k];
    if(values[0]!==photo[i]||values[1]!==photo[i+1]||values[2]!==photo[i+2])changes++;
  }
  return {output,changes,excluded,authorizedPixels:area(q)-excluded,outsideChanged:0};
}

function audit(b,p,out){
  const C=controls(b,p),fail=C.find(x=>x.state==='blocked');
  const result={id:p.id,sourceSha256:p.candidate.sourceSha256,referenceSha256:p.reference.sourceSha256,
    apply:p.apply,controls:C,checks:[],changedPixels:out.changes,excludedPixels:out.excluded,authorizedPixels:out.authorizedPixels,
    outsideChanged:out.outsideChanged};
  for(const ctrl of C){
    const bytes=patchBytes(out.output,b.w,ctrl.candidate);
    ctrl.unchangedAfterGrade=sha(bytes)===ctrl.rgbSha256;
  }
  for(const k of p.checks){
    const a=patchBytes(p.candidate.rgb,b.w,k.candidate),z=patchBytes(p.reference.rgb,b.w,k.reference),
      g=patchBytes(out.output,b.w,k.candidate),p95=stat(z).spread8;
    const before=differences(a,z,width(k.candidate),b.policy.holdoutTol8),after=differences(g,z,width(k.candidate),b.policy.holdoutTol8);
    const gain=r5(before.maxChannelMean8-after.maxChannelMean8);
    const reason=Math.max(...p95)<b.policy.holdoutTexture8?'heldout_plate_region_lacks_detail':
      after.passPermille<b.policy.holdoutPermille?'heldout_raster_pixels_disagree':gain<b.policy.minGain8?'heldout_residual_did_not_improve':null;
    result.checks.push({id:k.id,candidate:k.candidate,reference:k.reference,state:reason?'blocked':'checked',reason,
      referenceTexture8:p95,before,after,meanGain8:gain,candidateRgbSha256:sha(a),referenceRgbSha256:sha(z),paintedRgbSha256:sha(g)});
  }
  const bad=result.checks.find(q=>q.state==='blocked'),reason=fail?.reason??bad?.reason??null;
  return {...result,state:reason?'blocked':'checked',reason,firstFailure:fail?.id??bad?.id??null};
}

export function install({GtaError,E,s}){
  const need=(x,why)=>{if(!x)throw new GtaError('gradeDailies: '+why);};
  const refs=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function get(o){const m=refs.get(o);need(m&&m.session===session(),'keep the original dailies receipt in this script');return m.v;}
  function calculation(raw){
    const b=parse(raw,session()?.images??s?.images??[],need),chart=calibrate(b);
    const v={b,chart,gradeReport:null,lut:null,recipe:null,cubeSha256:null,composites:new Map(),audits:[]};
    function result(state,code,next){
      v.summary={state,reason:code,calibrationMode:v.gradeReport?.calibration?.mode??null,
        lutSha256:v.cubeSha256,training:chart.traces.filter(x=>x.use==='train').length,chartProbes:chart.traces.filter(x=>x.use==='chartProbe').length,
        withheld:v.audits.filter(y=>b.held.some(f=>f.id===y.id)).map(f=>({pair:f.id,state:f.state,reason:f.reason,firstFailure:f.firstFailure})),
        next,limits,...meta()};return v;
    }
    if(chart.issue)return result('fitting_input_blocked',chart.issue.code,{kind:'reacquire_chart_or_nonchanging_control',...chart.issue});
    const tool=makeGrade({GtaError}),G=tool.globals.grade,fit={encoding:'srgb8',domain:b.cfg.domain,mode:b.cfg.mode,
      fitTol8:b.cfg.fitTol8,holdoutTol8:b.cfg.probeTol8,patches:chart.patches};
    let adjusted;
    try{adjusted=G.fit(fit);}catch(e){return result('fitting_input_blocked','invalid_sampled_chart',{
      kind:'reacquire_training_or_chart_probe',reason:e.message});}
    v.gradeReport=adjusted;
    if(adjusted.state!=='matched')return result('grade_fit_refused',adjusted.reason,{kind:'revise_supplied_chart_or_proved_grade_domain',
      note:'The existing fitter did not accept the chart or its own disjoint probes. No external withheld picture can select another grade.'});
    const lut=G.lut(adjusted,b.cfg.options);v.lut=lut;
    if(lut.state!=='ready')return result('cube_refused',lut.reason,{kind:'revise_declared_cube_or_chart'});
    const bytes=tool.cubeText(lut),rows=new Float64Array(lut.size**3*3);
    let at=0;
    do{
      const p=G.lutRows(lut,{from:at,count:48});
      for(let j=0;j<p.rows.length;j++)rows.set(p.rows[j],(at+j)*3);
      at=p.next;
    }while(at!==null);
    const mapped=rgbMap(rows,lut.size,b.cfg.sampling);
    v.recipe={format:'auteur.grade-lut/1',fit,options:b.cfg.options};
    v.cubeSha256=sha(bytes);v.cubeBytes=Buffer.byteLength(bytes);
    // Only the already locked exact table reaches these separate frames.
    for(const f of b.pairs){
      const o=compose(b,f,mapped),a=audit(b,f,o);
      v.audits.push(a);v.composites.set(f.id,{o,a});
    }
    const fail=v.audits.find(a=>a.state!=='checked');
    return fail?result('heldout_raster_refused',fail.reason,{kind:'diagnose_locked_grade_or_reacquire_new_heldout_plates',
      pair:fail.id,firstFailure:fail.firstFailure,note:'No LUT was refitted or reselected using held-out picture results.'}):
      result('graded_sample_proof_ready',null,null);
  }
  function png(v,key){
    const q=v.composites.get(key);need(v.b.pairs.some(x=>x.id===key),'choose an original plate pair');
    if(!q)return null;
    const bytes=encodeSdrProofRgb(v.b.w,v.b.h,q.o.output);
    return {bytes,a:q.a,sha256:sha(bytes)};
  }
  function packetOf(v){
    if(v.summary.state!=='graded_sample_proof_ready')return null;
    if(v.portable)return v.portable;
    const {b}=v;
    const body={format:packet,state:v.summary.state,viewport:[b.w,b.h],interpolation:b.cfg.sampling,
      cube:{sha256:v.cubeSha256,bytes:v.cubeBytes,recipe:v.recipe,
        localCommand:['node','tools/export/export-sdr-lut.mjs','--spec','PROVED-GRADE.json','--out','LOOK.cube']},
      shotScope:{authorization:'apply rectangle minus supplied protected candidate rectangles; cube alone carries no spatial mask',
        source:'explicit paired source and reference plates; do not relabel as a camera or track match'},
      thresholds:b.policy,calibration:v.gradeReport.calibration,trainingEvidence:v.chart.traces,
      pairs:v.audits.map(x=>({...x,compositeSha256:png(v,x.id).sha256})),limits,...meta()};
    v.portable={...body,sha256:digest(body)};return v.portable;
  }
  function schema(){return {format,brief:{required:['format','transfer','title','viewport','pairs','grade'],optional:['limits'],
    transfer:'srgb; exact opaque RGB(A)8 PNG data or original MCP image attachments only. 32–1280 × 32–720, six million decoded pixels across fitting and held-out pairs, no resizing.',
    pair:'{id,role:"fit"|"withheld",candidate:{png OR image},reference:{png OR image},apply:[L,T,R,B],charts?,checks?,controls}. Rectangles are integer half-open. Unequal candidate/reference positions are fine, but corresponding rects must have equal pixel extents; no camera/registration is inferred.',
    charts:'Fit pairs only. 3+ train and 2+ disjoint chartProbe entries over all fit pairs, {id,use,candidate:[...],reference:[...]}. Chart medians must come from sufficiently flat actual rectangles.',
    checks:'Withheld pairs only, {id,candidate:[...],reference:[...]}. These never select a grade. Require separately provided textured paired regions, enough post-quantization pixels within tolerance and a real measured gain over the untouched input.',
    controls:'1–8 same-size textured source/reference paired controls on every pair. Must already agree before applying a grade; always preserved byte-for-byte, even inside apply.',
    grade:'{domain:{min:[r,g,b],max:[r,g,b]},mode?,fitTol8?,probeTol8?,size?:17|33,guardFade8?,maxInterpolationError8?,sampling?:"tetrahedral"|"trilinear"}. Existing Grade fitted on measured RGB8 chart medians. Existing cube bake; only the declared interpolation is used per picture.',
    limits:'{chartSpread8?,controlMax8?,controlTexture8?,holdoutTexture8?,holdoutTol8?,holdoutPermille?,minGain8?}. All are encoded-channel evidence, not aesthetic or perceptual standards.'},
    workflow:['gradeDailies.plan','gradeDailies.inspect','gradeDailies.render','gradeDailies.handoff','gradeDailies.wirePage','gradeDailies.check'],limits,...meta()};}
  function plan(raw){
    const v=calculation(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,key){
    const v=get(o);need(v.b.pairs.some(x=>x.id===key),'choose an original plate pair');
    const info=v.audits.find(x=>x.id===key);
    return {...meta(),state:info?.state??'not_evaluated_without_a_locked_cube',audit:info?structuredClone(info):null,
      calibration:v.gradeReport?.calibration?structuredClone(v.gradeReport.calibration):null,
      chartRows:structuredClone(v.chart.traces.filter(x=>x.pair===key)),limits};
  }
  function render(o,key){
    const v=get(o),x=png(v,key);
    if(!x)return {state:'blocked',reason:'no_locked_cube_available',image:null,...meta()};
    const data=x.bytes.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,z)=>n+(z.data?.length??0),0)+data.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    const diagnosticOnly=v.summary.state!=='graded_sample_proof_ready';
    images.push({data,mimeType:'image/png',via:'supplied-sdr-cube',note:diagnosticOnly?
      'Candidate SDR grade diagnostic; failed or incomplete external plate proof.':'Sampled SDR dailies proof; not camera provenance or release approval.'});
    return {state:x.a.state,image:images.length,sha256:x.sha256,bytes:x.bytes.length,diagnosticOnly,audit:structuredClone(x.a),limits,...meta()};
  }
  function handoff(o){
    const a=packetOf(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'locked_grade_and_independent_raster_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=packetOf(get(o));
    if(!a)return {state:'blocked',reason:'locked_grade_and_independent_raster_proof_required',...meta()};
    const {offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range'),b=Buffer.from(canonical(a),'utf8');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=packetOf(calculation(raw)),p=data(portable,need);
    return a&&p?.format===packet&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'grade_proof_does_not_match_exact_raster_replay':'locked_grade_and_independent_raster_proof_required',...meta()};
  }
  return {globals:{gradeDailies:{schema,plan,inspect,render,handoff,wirePage,check}}};
}
