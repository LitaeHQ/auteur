// A bounded offline control loop over authored proxy scenes. No add-on, world,
// capture, callbacks, generated code, media paths, file I/O or live authority.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { inflateSync, crc32 } from 'node:zlib';
import { install as makePlayblast } from './playblast.mjs';

const version='auteur.first-take/1';
const tags=['offline','first take','proxy review','repair','control witness','artifact custody'];
export const api=[
  {name:'firstTake.schema',tags,sig:'firstTake.schema()',
    returns:'{format,fields:[{path,required,optional,rule}],methodOrder,archive,source,executed:false}',
    summary:'Offline. Read the complete authorable FirstTake JSON contract, including exact nested fields, units and bounds. It also exposes the review/archive command, allowed choices, seal and the evidence boundary. No game or files are read.',
    example:'return firstTake.schema()'},
  {name:'firstTake.rehearse',tags,sig:'firstTake.rehearse(spec,{attach=true}={})',
    returns:'{state,source,specSha256,attempt,repairOptions,media,visualConfirmed:null,executed:false}',
    summary:'Offline. Read firstTake.schema() for the complete input. Render a first author-specified shot at every supplied integer frame. Distinguish missing projection, occlusion, ambiguous depth and insufficient sampled bounds for the target and controls. List only authored correction options. See docs/first-take.md.',
    example:'return firstTake.rehearse(spec)'},
  {name:'firstTake.options',tags,sig:'firstTake.options(original)',
    returns:'{state,specSha256,options:[{choice,verdict,firstFailure,regressions}],visualConfirmed:null,executed:false}',
    summary:'Offline. Compare bounded authorized view options to the original rehearsal without attaching or saving images. An option must pass every hard requirement; an already passing target/control check cannot regress.',
    example:'const first=firstTake.rehearse(spec);return firstTake.options(first)'},
  {name:'firstTake.repair',tags,sig:'firstTake.repair(original,choice,{attach=true}={})',
    returns:'{state,specSha256,attempt,baseline,regressions,media,visualConfirmed:null,executed:false}',
    summary:'Offline. Inspect and render one explicit authorized replacement view against the same immutable authored scene, sample clock and constraints. Preserve the baseline; no actor, set, camera or file changes. The model review is not an export or a live verdict.',
    example:'const first=firstTake.rehearse(spec);return firstTake.repair(first,"clear")'},
  {name:'firstTake.inspect',tags,sig:'firstTake.inspect(original,{role?,frame?}={})',
    returns:'{state,attemptSha256,rows,visualConfirmed:null,executed:false}',
    summary:'Offline. Inspect bounded sampled witnesses for the original first-take or correction report. The output is evidence about the proxy raster only; a detached or edited receipt cannot drive a correction.',
    example:'const first=firstTake.rehearse(spec);return firstTake.inspect(first,{role:"lead",frame:12})'},
  {name:'firstTake.archivePlan',tags,sig:'firstTake.archivePlan(original)',
    returns:'{state,reason?,specSha256,attemptSha256,command?,members?,promoted:false,visualConfirmed:null,executed:false}',
    summary:'Offline. Get the exact local argv template and expected files for a sampled accepted proxy rehearsal. Replace SPEC.json with the unchanged authored JSON and REVIEW.tar with a new destination. A rejected or copied result cannot produce the archive command. This does not read or write files.',
    example:'return firstTake.archivePlan(acceptedOriginal)'},
];

const scope=()=>({source:'authored-proxy-pixels',runtime:'disconnected-model',executed:false,
  visualConfirmed:null,worldGeometryConfirmed:null,liveConfirmed:null,betweenFrames:null,
  limits:'Finite sampled integer edit frames of opaque proxy boxes; no actual scene, optical focus, footage, game state, motion, cleanup of world resources, or human visual review is established.'});
const manifestFields=[
  {path:'spec',required:['format','title','scene','clock','views','initial','repairs','checks'],optional:['size'],
    rule:'format auteur.first-take/1; title 1–80 printable ASCII characters from letters, numbers, spaces and . , ( ) _ -; initial names a view; repairs is an explicit array of up to 5 distinct candidate view IDs (may be empty); size defaults to [128,80], width 96–320 × height 64–180.'},
  {path:'clock',required:['source','num','den'],optional:[],rule:'source is a short ID; num/den are positive integers in lowest terms, 6–120 fps. Frame zero belongs to the authored source, never a game clock.'},
  {path:'scene',required:['boxes','frames'],optional:[],rule:'boxes is a map of 1–12 role IDs; frames is an array of 2–6 consecutive integer-frame records.'},
  {path:'scene.boxes.<role>',required:['pos','min','max'],optional:['rotDeg','colour'],rule:'World pos and box-local min/max are XYZ triples in metres; each local extent strictly increases; optional rotDeg is pitch/roll/yaw degrees and colour is #RRGGBB.'},
  {path:'scene.frames[]',required:['frame'],optional:['poses'],rule:'frame is the integer edit address. Optional poses maps already defined box role IDs to {pos,rotDeg?} for that sample only. Adjacent integer frames must all be supplied.'},
  {path:'views.<id> (aimed)',required:['pos','fov','target'],optional:['rollDeg','opticalCenter'],rule:'World XYZ eye/target in metres, vertical field of view 10–130°; optional opticalCenter [u,v] in [0,1]. Cannot also give rotDeg.'},
  {path:'views.<id> (rotated)',required:['pos','fov','rotDeg'],optional:['opticalCenter'],rule:'World XYZ eye, vertical field of view 10–130°, pitch/roll/yaw in degrees. Use explicit rotation for a vertical aim.'},
  {path:'checks[]',required:['id','role','type','from','to','minPixels','minVisiblePermille'],optional:['safe'],
    rule:'2–8 checks; type target or control; role names a scene box. Every integer sample needs both a target and a distinct control. from inclusive, to exclusive. minPixels positive integer, minVisiblePermille 1–1000; optional safe is normalized [left,top,right,bottom] for visible samples.'},
];
const archiveContract={
  tool:'firstTake.archivePlan',location:'local CLI, not an MCP file write',
  command:['node','tools/post/archive-first-take.mjs','--spec','SPEC.json','--expect','ATTEMPT_SHA256','--out','REVIEW.tar'],
  choiceFlags:['--choose','AUTHORED_VIEW_ID'],
  notes:['Use the rejected/accepted model evidence before selecting a candidate.',
    'The JSON file must be the same authored spec used for rehearsal. Use exactly the accepted attemptSha256.',
    'Optional --choose is necessary when a replacement view was selected. A blocked or stale result writes nothing.',
    'Output is a new BagIt offline proxy-review draft, never release approval or game evidence.'],
};
const namedOptions=()=>({
  format:version,fields:manifestFields,identifier:'starts with a letter, then up to 27 letters, digits, underscores or hyphens; prototype names are reserved.',
  methodOrder:['firstTake.rehearse','firstTake.inspect','firstTake.options','firstTake.repair','firstTake.archivePlan'],
  archive:archiveContract,...scope(),
});
const own=(a,k)=>Object.hasOwn(a,k), finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,27}$/i.test(x)&&!own(Object.prototype,x)&&x!=='prototype'&&x!=='then';
const hashBytes=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>hashBytes(JSON.stringify(x));
const gcd=(a,b)=>b?gcd(b,a%b):a;
const tuple=(x,n,a,b)=>Array.isArray(x)&&x.length===n&&x.every(v=>finite(v,a,b));
const point=(x,n,b)=>tuple(x,n,-b,b);
const gid=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const PNG=Buffer.from('89504e470d0a1a0a','hex');

// Canonicalise injected authoring data without invoking accessors, proxies,
// object coercion hooks or a user-selected interpretation of its own receipt.
function data(x,need){
  let nodes=9000, chars=96000;
  function go(v,d){
    need(--nodes>=0&&d<=12,'authoring data exceeds size/depth cap');
    if(v===null||typeof v==='boolean'||Number.isFinite(v))return v;
    if(typeof v==='string'){need(v.length<=200&&(chars-=v.length)>=0,'text cap exceeded');return v;}
    need(typeof v==='object'&&v!==null&&!isProxy(v),'inert JSON data only');
    const arr=Array.isArray(v),proto=Object.getPrototypeOf(v),ks=Reflect.ownKeys(v);
    need(arr||proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null&&
      typeof Object.getOwnPropertyDescriptor(proto,'constructor')?.value==='function','plain JSON records only');
    need(ks.length<=96&&(!arr||ks.length===v.length+1),'data must be dense and bounded');
    if(arr)return Array.from({length:v.length},(_,i)=>{
      const q=Object.getOwnPropertyDescriptor(v,String(i));
      need(q?.enumerable&&own(q,'value'),'plain own data fields only');
      return go(q.value,d+1);
    });
    const out=Object.create(null);
    need(ks.every(k=>typeof k==='string'&&k.length<=42&&!own(Object.prototype,k)&&k!=='prototype'&&(chars-=k.length)>=0),'invalid data key');
    for(const k of ks.sort()){
      const q=Object.getOwnPropertyDescriptor(v,k);need(q?.enumerable&&own(q,'value'),'plain own data fields only');
      out[k]=go(q.value,d+1);
    }
    return out;
  }
  return go(x,0);
}
function fields(x,keys,need,label,required=[]){
  need(x&&typeof x==='object'&&!Array.isArray(x),label+' must be an object; expected fields: '+keys.join(', '));
  const unknown=Object.keys(x).filter(k=>!keys.includes(k));
  need(!unknown.length,label+' has unknown '+(unknown.length===1?'field: ':'fields: ')+unknown.slice(0,8).join(', ')+'; accepted fields: '+keys.join(', '));
  const missing=required.filter(k=>!own(x,k));
  need(!missing.length,label+' is missing required '+(missing.length===1?'field: ':'fields: ')+missing.join(', '));
}
function named(x,min,max,need,label){
  need(x&&typeof x==='object'&&!Array.isArray(x),'use named '+label+' records');
  const a=Object.keys(x);
  need(int(a.length,min,max)&&a.every(id)&&new Set(a.map(k=>k.toLowerCase())).size===a.length,'invalid or duplicate '+label+' names');
  return a;
}
function cameraView(v,need){
  fields(v,['pos','target','rotDeg','rollDeg','fov','opticalCenter'],need,'camera view',['pos','fov']);
  need(point(v.pos,3,100000)&&finite(v.fov,10,130)&&(v.opticalCenter===undefined||
    tuple(v.opticalCenter,2,0,1)),'invalid camera position, FOV or optical centre');
  if(own(v,'target')){
    need(!own(v,'rotDeg')&&point(v.target,3,100000)&&finite(v.rollDeg??0,-180,180)&&
      Math.hypot(v.target[0]-v.pos[0],v.target[1]-v.pos[1])>1e-7,'invalid authored camera aim');
  }else need(!own(v,'rollDeg')&&point(v.rotDeg,3,360),'expected explicit camera rotation');
}
function parse(raw,need){
  const q=data(raw,need);
  fields(q,['format','title','scene','clock','views','initial','repairs','checks','size'],need,'first-take spec',manifestFields[0].required);
  need(q.format===version,'spec.format must be '+version);
  need(typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .,()_-]{0,79}$/.test(q.title),'spec.title needs a short ASCII name; start with a letter or digit');
  fields(q.clock,['source','num','den'],need,'spec.clock',manifestFields[1].required);
  const c=q.clock;
  need(id(c.source)&&int(c.num,1,120000)&&int(c.den,1,2000)&&gcd(c.num,c.den)===1&&finite(c.num/c.den,6,120),'a reduced exact edit rate and authored source ID are required');
  fields(q.scene,['boxes','frames'],need,'spec.scene',manifestFields[2].required);
  const roles=named(q.scene.boxes,1,12,need,'box');
  for(const [name,x] of Object.entries(q.scene.boxes)){
    fields(x,['pos','min','max','rotDeg','colour'],need,'spec.scene.boxes.'+name,manifestFields[3].required);
    need(point(x.pos,3,100000)&&point(x.min,3,100)&&point(x.max,3,100)&&x.min.every((v,i)=>x.max[i]-v>=.001)&&
      (x.rotDeg===undefined||point(x.rotDeg,3,360))&&(x.colour===undefined||typeof x.colour==='string'&&/^#[a-fA-F0-9]{6}$/.test(x.colour)),
      'invalid box geometry or colour: '+name);
  }
  const numbers=[];
  need(Array.isArray(q.scene.frames)&&int(q.scene.frames.length,2,6),'supply 2–6 consecutive integer edit frames');
  for(const x of q.scene.frames){
    fields(x,['frame','poses'],need,'spec.scene.frames['+numbers.length+']',['frame']);
    need(int(x.frame,0,Math.floor(600*c.num/c.den))&&(!numbers.length||x.frame===numbers.at(-1)+1),'edit frame samples must be consecutive and in scope');
    numbers.push(x.frame);
    if(x.poses!==undefined){
      fields(x.poses,roles,need,'frame poses');
      for(const v of Object.values(x.poses)){
        fields(v,['pos','rotDeg'],need,'authored frame pose',['pos']);
        need(point(v.pos,3,100000)&&(v.rotDeg===undefined||point(v.rotDeg,3,360)),'invalid authored box pose');
      }
    }
  }
  const views=named(q.views,1,6,need,'view');
  for(const v of Object.values(q.views))cameraView(v,need);
  need(id(q.initial)&&views.includes(q.initial)&&Array.isArray(q.repairs)&&q.repairs.length<=5&&
    q.repairs.every(k=>views.includes(k)&&k!==q.initial)&&new Set(q.repairs).size===q.repairs.length,
    'declare an initial view and a distinct authorized list of replacements');
  const size=q.size??[128,80];
  need(Array.isArray(size)&&size.length===2&&int(size[0],96,320)&&int(size[1],64,180)&&
    roles.length*q.scene.frames.length*size[0]*size[1]*(q.repairs.length+1)<=7000000,'authoring viewport or total ray budget exceeded');
  need(Array.isArray(q.checks)&&int(q.checks.length,2,8),'supply 2–8 hard target/control checks');
  const ids=new Set(),focus=new Set(),targetRoles=new Set(),controlRoles=new Set();
  for(const k of q.checks){
    fields(k,['id','role','type','from','to','minPixels','minVisiblePermille','safe'],need,'spec.checks['+ids.size+']',manifestFields[7].required);
    need(id(k.id)&&!ids.has(k.id)&&roles.includes(k.role)&&['target','control'].includes(k.type)&&
      int(k.from,numbers[0],numbers.at(-1))&&int(k.to,k.from+1,numbers.at(-1)+1)&&
      int(k.minPixels,1,size[0]*size[1])&&int(k.minVisiblePermille,1,1000)&&
      (k.safe===undefined||tuple(k.safe,4,0,1)&&k.safe[0]<k.safe[2]&&k.safe[1]<k.safe[3]),'invalid or repeated sampled requirement');
    ids.add(k.id);focus.add(k.role);(k.type==='target'?targetRoles:controlRoles).add(k.role);
  }
  need(focus.size<=4&&targetRoles.size>=1&&controlRoles.size>=1&&[...targetRoles].every(x=>!controlRoles.has(x)),
    'use separate target and control roles, at most four focus roles');
  // At least one target and one separate control are required at every sample:
  // a behind-the-scenes gap may not silently inherit the last checked frame.
  for(const i of numbers)for(const kind of ['target','control'])
    need(q.checks.some(x=>x.type===kind&&x.from<=i&&i<x.to),'every edit frame needs a target and separate control check');
  return {q,clock:{...c,firstFrame:numbers[0],exclusiveEnd:numbers.at(-1)+1},focus:[...focus],size,specSha256:digest(q)};
}

// Read back the renderer's actual bytes before declaring them archiveable.
// CRC, decoded row size, labels and dimensions are independent of stats.
// The artifact check does not claim that RGB values independently identify
// objects: object labels and visibility counts are the renderer's model rows.
function pngProof(b,w,h,need){
  need(Buffer.isBuffer(b)&&b.length>=80&&b.length<5*1024*1024&&b.subarray(0,8).equals(PNG),'missing or invalid proxy PNG');
  let i=8,header=false,end=false,label=false;
  const compressed=[];
  while(i+12<=b.length){
    const len=b.readUInt32BE(i),j=i+8+len;
    need(j+4<=b.length&&crc32(b.subarray(i+4,j))===b.readUInt32BE(j),'proxy PNG CRC/length mismatch');
    const k=b.toString('ascii',i+4,i+8),p=b.subarray(i+8,j);
    if(k==='IHDR'){
      need(i===8&&len===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===8&&p[9]===2&&
        p[10]===0&&p[11]===0&&p[12]===0,'proxy raster format/shape mismatch');
      header=true;
    }else if(k==='IDAT')compressed.push(p);
    else if(k==='tEXt'&&p.includes('AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE'))label=true;
    else if(k==='IEND'){need(len===0&&j+4===b.length,'invalid proxy PNG ending');end=true;i=j+4;break;}
    i=j+4;
  }
  need(header&&end&&label&&compressed.length,'proxy raster missing labels or image data');
  let decoded;
  try{decoded=inflateSync(Buffer.concat(compressed),{maxOutputLength:(1+w*3)*h});}
  catch{need(false,'cannot decode proxy raster');}
  need(decoded.length===(1+w*3)*h,'decoded proxy size mismatch');
  for(let y=0;y<h;y++)need(decoded[y*(w*3+1)]===0,'unsupported proxy scanline filter');
  return {sha256:hashBytes(b),bytes:b.length,width:w,height:h,payloadDecoded:true,scope:'opaque-authored-proxy-raster'};
}

export function inspectFirstTake(raw,need){
  const m=parse(raw,need),cache=new Map();
  function evaluate(choice){
    if(cache.has(choice))return cache.get(choice);
    const privateSession={images:[]},p=makePlayblast({globals:{},s:privateSession,GtaError:Error}).globals.playblast;
    const r=p.sheet({boxes:m.q.scene.boxes,view:m.q.views[choice],width:m.size[0],height:m.size[1],focus:m.focus,
      frames:m.q.scene.frames.map(f=>({atS:f.frame*m.clock.den/m.clock.num,poses:f.poses??{}}))});
    need(r.image===1&&privateSession.images.length===1&&r.frames.length===m.q.scene.frames.length,'proxy artifact/clock missing');
    const bytes=Buffer.from(privateSession.images[0].data,'base64'),artifact=pngProof(bytes,r.sheet.width,r.sheet.height,need);
    const roleIndex=new Map(r.palette.map(([k],i)=>[k,i]));
    const rows=[];
    for(const [i,view] of r.frames.entries()){
      const frame=m.q.scene.frames[i].frame;
      for(const c of m.q.checks){
        if(frame<c.from||frame>=c.to)continue;
        const [projected,visible,behind,tied]=view.stats[roleIndex.get(c.role)],
          rect=view.focusRects[m.focus.indexOf(c.role)],fraction=projected?Math.floor(visible*1000/projected):0;
        const reason=view.cameraInside.length?'camera-inside-proxy':!projected?'not-projected':tied?'ambiguous-depth':
          visible<c.minPixels||fraction<c.minVisiblePermille?(behind?'occluded':'not-enough-visible-samples'):
          c.safe&&(!rect||rect[0]<c.safe[0]||rect[1]<c.safe[1]||rect[2]>c.safe[2]||rect[3]>c.safe[3])?'outside-sampled-safe-region':null;
        rows.push({check:c.id,type:c.type,role:c.role,frame,projected,visible,behind,tied,
          visiblePermille:fraction,rect,reason,pass:reason===null});
      }
    }
    const seals={format:'auteur.first-take-attempt/1',specSha256:m.specSha256,clock:m.clock,choice,artifact,rows};
    const out={choice,attemptSha256:digest(seals),artifact,rows,bytes,pass:rows.length>0&&rows.every(i=>i.pass)};
    cache.set(choice,out);return out;
  }
  const baseline=evaluate(m.q.initial);
  const allow=choice=>need(m.q.repairs.includes(choice),'replacement view not authorized by the authored specification');
  function alternative(choice){
    allow(choice);
    const attempt=evaluate(choice);
    const regressions=attempt.rows.filter((r,i)=>!r.pass&&baseline.rows[i]?.pass)
      .map(({check,role,frame,reason})=>({check,role,frame,reason}));
    return {baseline,attempt,regressions};
  }
  return {m,baseline,alternative,
    options:()=>m.q.repairs.map(choice=>{
      const {attempt,regressions}=alternative(choice);
      return {choice,attemptSha256:attempt.attemptSha256,verdict:attempt.pass&&!regressions.length?'accepted-for-offline-review':'blocked',
        firstFailure:attempt.rows.find(q=>!q.pass)??null,regressions};
    })
  };
}

const short=a=>({choice:a.choice,attemptSha256:a.attemptSha256,artifact:a.artifact,
  checked:a.rows.length,failed:a.rows.filter(q=>!q.pass).length,
  firstFailure:a.rows.find(q=>!q.pass)??null});
const outcome=x=>x?'accepted-for-offline-review':'proxy-rejected';

export function firstTakeArchiveDraft(input,{choice=null,expectAttempt=null}={},GtaError=Error){
  const need=(x,msg)=>{if(!x)throw new GtaError('firstTake: '+msg+'. See firstTake.schema() for the authored input contract.');};
  need(expectAttempt===null||gid(expectAttempt),'expected attempt SHA-256 must be lowercase hex');
  const v=inspectFirstTake(input,need),a=choice===null?{baseline:v.baseline,attempt:v.baseline,regressions:[]}:v.alternative(choice);
  const {baseline,attempt,regressions}=a,ready=attempt.pass&&!regressions.length&&
    (expectAttempt===null||expectAttempt===attempt.attemptSha256);
  const reason=expectAttempt!==null&&expectAttempt!==attempt.attemptSha256?'attempt-seal-mismatch':
    regressions.length?'passing-witness-regressed':!attempt.pass?'hard-witness-rejected':null;
  const report={format:'auteur.first-take-review/1',title:v.m.q.title,state:ready?'sampled-proxy-review-draft':'blocked',
    reason,specSha256:v.m.specSha256,clock:v.m.clock,baseline:short(baseline),accepted:ready?short(attempt):null,
    candidate:short(attempt),preservedBaseline:baseline.attemptSha256,baselineRows:baseline.rows,reviewRows:attempt.rows,
    regressions,repairOptions:ready?[]:v.options(),humanReview:null, promoted:false,...scope()};
  return {report,baseline:Buffer.from(baseline.bytes),selected:ready?Buffer.from(attempt.bytes):null,
    ready,distinct:baseline.attemptSha256!==attempt.attemptSha256};
}

export function install({GtaError,E,s}){
  const need=(x,msg)=>{if(!x)throw new GtaError('firstTake: '+msg+'. See firstTake.schema() for the authored input contract.');};
  const kept=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function lookup(p){
    const x=kept.get(p);need(x&&x.session===session(),'use the original first-take result in this script');
    return x;
  }
  function setting(raw){
    const v=data(raw,need);
    fields(v,['attach'],need,'media');
    need(v.attach===undefined||typeof v.attach==='boolean','attach must be boolean');
    return v.attach??true;
  }
  function media(a,attach){
    if(!attach)return {image:null,issue:'attachment-not-requested',artifact:a.artifact};
    const t=session();need(Array.isArray(t?.images),'image attachment unavailable');
    const data=a.bytes.toString('base64');
    if(t.images.length>=12||t.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)
      return {image:null,issue:'attachment-budget',artifact:a.artifact};
    t.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE FIRST-TAKE REVIEW; authored proxy only, not game capture.'});
    return {image:t.images.length,issue:null,artifact:a.artifact};
  }
  function publish(v,a,baseline,regressions,attach){
    const r={state:outcome(a.pass&&!regressions.length),specSha256:v.m.specSha256,clock:v.m.clock,
      attempt:short(a),...(baseline&&{baseline:short(baseline),regressions}),
      repairOptions:[...v.m.q.repairs],media:media(a,attach),humanReview:null,...scope()};
    const result=structuredClone(r);kept.set(result,{v,a,session:session()});return result;
  }
  function rehearse(raw,rawOptions={}){
    const attach=setting(rawOptions),v=inspectFirstTake(raw,need);
    return publish(v,v.baseline,null,[],attach);
  }
  function options(p){
    const {v}=lookup(p);
    return structuredClone({state:'modeled-correction-options',specSha256:v.m.specSha256,options:v.options(),...scope()});
  }
  function repair(p,choice,rawOptions={}){
    const attach=setting(rawOptions),{v,a}=lookup(p);
    need(a===v.baseline,'compare replacements against the original unchanged first take');
    need(id(choice),'replacement choice must be a named authored option');
    const {baseline,attempt,regressions}=v.alternative(choice);
    return publish(v,attempt,baseline,regressions,attach);
  }
  function inspect(p,raw={}){
    const q=data(raw,need);fields(q,['role','frame'],need,'witness filter');
    const {v,a}=lookup(p);
    need((q.role===undefined||v.m.focus.includes(q.role))&&(q.frame===undefined||
      int(q.frame,v.m.clock.firstFrame,v.m.clock.exclusiveEnd-1)),'witness filter outside authored coverage');
    return structuredClone({state:'sampled-proxy-audit',attemptSha256:a.attemptSha256,
      rows:a.rows.filter(x=>(q.role===undefined||q.role===x.role)&&(q.frame===undefined||q.frame===x.frame)),...scope()});
  }
  function schema(){return structuredClone(namedOptions());}
  function archivePlan(p){
    const {v,a}=lookup(p);
    if(!a.pass)return {state:'blocked',reason:'resolve-all-hard-witnesses-before-archive',
      specSha256:v.m.specSha256,attemptSha256:a.attemptSha256,promoted:false,...scope()};
    const replaced=a!==v.baseline;
    const command=['node','tools/post/archive-first-take.mjs','--spec','SPEC.json',
      ...(replaced?['--choose',a.choice]:[]),'--expect',a.attemptSha256,'--out','REVIEW.tar'];
    return structuredClone({state:'ready-for-offline-draft-archive',specSha256:v.m.specSha256,
      attemptSha256:a.attemptSha256,command,members:['initial-proxy.png',...(replaced?['selected-proxy.png']:[]),'first-take-review.json'],
      requires:'The same original authored spec JSON and an absent output path; the CLI independently replays the attempt.',
      humanReview:null,promoted:false,...scope()});
  }
  return {globals:{firstTake:{schema,rehearse,options,repair,inspect,archivePlan}}};
}
