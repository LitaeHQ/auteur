// Plan an editable rigid-body turnover from several separately pinned,
// replayable Motion Witness batches. No model fitting, IO or engine in MCP.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'bodySolve.plan',sig:'bodySolve.plan({format,title,clock,sources,bodies})',
  returns:'{state,inputSha256,clock,bodyIds,expectedReceipts,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan exact-clock position + proper rotation (6DoF) for one or more rigid proxy rigs from replayable actual multiview marker tracks. Use different non-coplanar rigid-body markers as withheld witnesses. See bodySolve.schema().',
  example:'return bodySolve.plan(originalRigidBodyTurnoverSpec);',
  tags:['editable rigid pose','rigid marker constellation','prop matchmove','6dof quaternion','offline'],
},{
  name:'bodySolve.schema',sig:'bodySolve.schema()',returns:'{format,clock,sources,bodies,thresholds,local,scope}',
  summary:'Read the exact Body Solve Desk input, native clocks, body-fit versus independent body-witness markers, expected artifact custody and local commands. No IO.',
  example:'return bodySolve.schema();',
  tags:['rigid body specification','6dof pose schema','source model handoff','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!(x in Object.prototype);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const gcd=(x,y)=>y?gcd(y,x%y):x;
const minus=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),length=v=>Math.hypot(...v);
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
const validChart=(vectors,m,witnesses)=>{
  for(let i=0;i<vectors.length-2;i++)for(let j=i+1;j<vectors.length-1;j++)for(let k=j+1;k<vectors.length;k++){
    const a=vectors[i],b=vectors[j],c=vectors[k],ab=minus(b,a),ac=minus(c,a),
      normal=cross(ab,ac), span=Math.max(length(ab),length(ac),length(minus(c,b))),area=length(normal);
    if(!(area/span>=m))continue;
    const n=normal.map(v=>v/area),w=witnesses?.findIndex(x=>Math.abs(dot(n,minus(x,a)))>=m);
    if(witnesses&&w===-1)continue;
    return {origin:a,normal:n,altitude:area/span,fit:[i,j,k],witness:w??null};
  }
  return null;
};
export function chartOf(vectors,min,witnesses){return validChart(vectors,min,witnesses);}
const scope='Rigid pose at original sampled ticks only, for supplied local geometry and independently replayed calibrated images. Withheld body markers do not fit the pose. No identity, continuous movement, acquisition sync, dynamics, game observation, or release claim.';
const format='auteur.body-solve/1';
const defaults={fitErrorM:.025,witnessErrorM:.04,minAltitudeM:.08,maxStepM:.8,maxStepDeg:80};

export function install({GtaError}){
  const values=new WeakMap(),need=(v,msg)=>{if(!v)throw new GtaError('bodySolve: '+msg);};
  function own(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      where+' must be bounded and dense');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function plan(x){
    const q=rec(x,['format','title','clock','sources','bodies'],'turnover'),c=rec(q.clock,['num','den','firstFrame','frames'],'clock'),
      {num:rn,den:rd,firstFrame,frames}=c;
    need(q.format===format&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .(),_-]{0,63}$/.test(q.title),'need versioned body spec and portable title');
    need(int(rn,12,120000)&&int(rd,1,1001)&&gcd(rn,rd)===1&&num(rn/rd,12,120)&&
      int(firstFrame,0,2160000)&&int(frames,2,32)&&firstFrame+frames-1<=2160000,'need exact reduced source rate and contiguous native window');
    const clock={num:rn,den:rd,firstFrame,frames},paths=new Set(),digests=new Set(),sourceIds=new Set(),bodyIds=new Set(),markerIds=new Set();
    function unique(set,k){const p=k.toLowerCase();if(set.has(p))return false;set.add(p);return true;}
    const sources=list(q.sources,2,4,'source batches').map(e=>{
      const s=rec(e,['id','spec','specSha256','folder','receiptSha256'],'source');
      need(label(s.id)&&unique(sourceIds,s.id)&&portablePath(s.spec)&&/\.json$/i.test(s.spec)&&portablePath(s.folder),
        'source batches need distinct IDs, original spec JSON and output folder');
      need(hex(s.specSha256)&&hex(s.receiptSha256)&&!digests.has(s.receiptSha256)&&unique(paths,s.spec)&&unique(paths,s.folder),
        'source batches need different replay folders and independently pinned original bytes');
      digests.add(s.receiptSha256);
      return {id:s.id,spec:s.spec,specSha256:s.specSha256,folder:s.folder,receiptSha256:s.receiptSha256};
    });
    const bodies=list(q.bodies,1,3,'bodies').map(e=>{
      const b=rec(e,['id','markers','gates'],'body'),g=rec(b.gates??{},Object.keys(defaults),'body gates');
      need(label(b.id)&&unique(bodyIds,b.id),'body IDs must be case-distinct portable names');
      const gates={...defaults,...g};
      need(num(gates.fitErrorM,.001,.12)&&num(gates.witnessErrorM,.001,.12)&&num(gates.minAltitudeM,.025,3)&&
        num(gates.maxStepM,.005,10)&&num(gates.maxStepDeg,1,170),'invalid bounded per-key geometry or motion gates');
      const markers=list(b.markers,4,8,'body markers').map(e=>{
        const m=rec(e,['id','role','localM'],'marker'),localM=list(m.localM,3,3,'local metres');
        need(label(m.id)&&unique(markerIds,m.id)&&['fit','withheld'].includes(m.role)&&
          localM.every(v=>num(v,-12,12)),'each named marker belongs to exactly one body and needs local metres and fit/withheld role');
        return {id:m.id,role:m.role,localM};
      });
      const fit=markers.filter(m=>m.role==='fit'),witness=markers.filter(m=>m.role==='withheld');
      need(fit.length>=3&&witness.length>=1,'need at least three fit marks and a disjoint withheld body witness');
      for(const [i,a] of markers.entries())for(const c of markers.slice(0,i))
        need(length(minus(a.localM,c.localM))>=.025,'body marker local points must be distinct and separated');
      const chart=validChart(fit.map(m=>m.localM),gates.minAltitudeM,witness.map(m=>m.localM));
      need(chart,
        'fit chart must be non-collinear and a disjoint withheld mark must be out of its plane');
      return {id:b.id,markers,gates};
    });
    const m={format,title:q.title,clock,sources,bodies};
    const r={state:'planned',title:q.title,inputSha256:witnessDigest(m),clock,bodyIds:bodies.map(b=>b.id),
      expectedReceipts:sources.map(s=>({id:s.id,receiptSha256:s.receiptSha256})),
      filesRead:false,verified:null,gameVerified:null,scope};
    const out=structuredClone(r);values.set(out,{m,r});return out;
  }
  function schema(){return {format,clock:{num:'reduced native rate numerator',den:'denominator',firstFrame:'original integer frame',frames:'2..32 with no substitutions'},
    sources:[{id:'separate short label',spec:'original Motion Witness JSON under this recipe',specSha256:'expected exact spec file bytes',
      folder:'existing exact Motion Witness output folder',receiptSha256:'expected bytes of world-track.json, separately pinned'}],
    bodies:[{id:'case-distinct body name',markers:[{id:'one previously witnessed marker ID, used by one body',role:'fit or withheld',
      localM:['X','Y','Z']}],gates:defaults}],
    thresholds:'2–4 sources, 1–3 bodies, 4–8 marks/body. At least 3 separate fit points and an off-plane withheld marker for each body; source frame bytes, measured fixed controls and native clocks must all match.',
    local:{build:'node tools/export/export-body-solve.mjs --spec RIG.json --out NEW-directory',
      reopen:'node tools/export/export-body-solve.mjs --spec RIG.json --verify EXISTING-directory'},scope};}
  function local(out){const x=values.get(out);need(x,'use original bodySolve plan');return structuredClone(x);}
  return {globals:{bodySolve:{plan,schema:()=>structuredClone(schema())}},local};
}
