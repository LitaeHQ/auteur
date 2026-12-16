// Finite sparse diffuse lighting proxy from a supplied directional RGB data map.
import {isProxy} from 'node:util/types';
import {crc32,inflateSync} from 'node:zlib';

const tags=['diffuse lighting','environment map','hemisphere','lamp rig','light direction','radiance','held-out lighting','offline'];
export const api=[{
  name:'diffuseRig.fit',
  sig:'diffuseRig.fit({environment,normals,candidates,maxLights?,ambientCap?,intensityCap?,unknownMaxRadiance?,minCoverage?,maxUnknown?,absTol?,relativeTol?,minWitnessAngleDeg?})',
  returns:'{state,rig,fit,witness,search,visualConfirmed:null,worldClearance:null,executed:false}',
  required:['state','rig','fit','witness','visualConfirmed','executed'],
  tags,
  summary:'Offline: convert supplied 2:1 linear angular radiance data into cosine-weighted, interval-bounded diffuse targets. Fit a small nonnegative RGB rig using user-named directions, then check held-out face normals without optimizing on them. Unknown directions are never silently black. See docs/diffuse-rig.md.',
  example:'return diffuseRig.fit({environment:{size:[96,48],mapWhite:4,image:probeData},normals,candidates,maxLights:3,ambientCap:.4})',
},{
  name:'diffuseRig.check',
  sig:'diffuseRig.check(original,[{id,normal},...])',
  returns:'{state,rows,visualConfirmed:null,worldClearance:null,executed:false}',
  required:['state','rows','visualConfirmed','executed'],
  tags,
  summary:'Recheck the original candidate on different authored diffuse normal directions without refitting. Report supported irradiance intervals, missing hemisphere weight and final rounded rig prediction. Does not report light visibility, clearance or runtime.',
  example:'const r=diffuseRig.fit(spec);return diffuseRig.check(r,[{id:"front",normal:[0,-1,0]}])',
}];

const meta=()=>({source:'supplied-discrete-angular-radiance-and-diffuse-proxy',visualConfirmed:null,worldClearance:null,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const pref=Buffer.from('89504e470d0a1a0a','hex'),pi=Math.PI,Q=65535,maxPixels=76800,maxText=2*1024*1024;
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const norm=x=>Math.hypot(...x);
const R=x=>Number(x.toFixed(7));
const RV=a=>a.map(R);
const clip=(x,l,h)=>Math.max(l,Math.min(x,h));
function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function orient(v,need,name) {
  const x=list(v,3,3,need,name);
  need(x.every(a=>num(a,-100,100))&&norm(x)>1e-6,'invalid '+name);
  const n=norm(x);return x.map(q=>q/n);
}
function paeth(a,b,c) {
  const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
  return da<=db&&da<=dc?a:db<=dc?b:c;
}
function unpack(bytes,w,h,need){
  need(bytes.subarray(0,8).equals(pref),'invalid PNG');
  let ended=false,after=false,chunks=0;
  const parts=[];
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,e-4);
    need(++chunks<=2048&&e<=bytes.length&&crc32(bytes.subarray(i+4,e-4))===bytes.readUInt32BE(e-4),'invalid angular PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR'){
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===16&&p[9]===6&&
        p[10]===0&&p[11]===0&&p[12]===0,'need noninterlaced 16-bit RGBA data PNG with declared size');
    }else if(t==='IDAT'){
      need(!after,'noncontiguous PNG data');parts.push(p);
    }else if(t==='IEND'){
      need(n===0&&e===bytes.length,'invalid PNG ending');ended=true;break;
    }else {
      need(['pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'angular data PNG must not have color profile, gamma, palette or animation');
      if(parts.length)after=true;
    }
    i=e;
  }
  need(parts.length&&ended,'incomplete angular PNG');
  const stride=w*8,size=h*(stride+1);
  let rows;
  try { rows=inflateSync(Buffer.concat(parts),{maxOutputLength:size}); }
  catch { need(false,'cannot inflate exact bounded PNG'); }
  need(rows.length===size,'incomplete PNG rows');
  const b=Buffer.alloc(w*h*8);
  for(let y=0,i=0,j=0;y<h;y++){
    const f=rows[i++];need(f<=4,'unsupported PNG row filter');
    for(let x=0;x<stride;x++,j++){
      const left=x>=8?b[j-8]:0,above=y?b[j-stride]:0,corner=y&&x>=8?b[j-stride-8]:0;
      const add=f===0?0:f===1?left:f===2?above:f===3?(left+above)>>1:paeth(left,above,corner);
      b[j]=rows[i++]+add;
    }
  }
  return b;
}
function environment(raw,s,need) {
  const a=rec(raw,['size','mapWhite','rgba16','png','image'],5,need,'environment'),[w,h]=list(a.size,2,2,need,'angular raster size'),
    keys=['rgba16','png','image'].filter(k=>Object.hasOwn(a,k)),k=keys[0];
  need(int(w,16,480)&&int(h,8,240)&&w===2*h&&w*h<=maxPixels&&num(a.mapWhite,.04,64)&&keys.length===1,
    'supply a 2:1 angular raster ≤76800 pixels, positive mapWhite, and one 16-bit source');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const z=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof z==='string'&&z.length&&z.length<=maxText&&z.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(z),
    'invalid base64 or angular raster size budget exceeded');
  const rawData=Buffer.from(z,'base64');
  need(rawData.length&&rawData.toString('base64')===z,'noncanonical angular raster encoding');
  if(k==='rgba16')need(rawData.length===w*h*8,'raw samples do not match big-endian RGBA16 dimensions');
  const bytes=k==='rgba16'?rawData:unpack(rawData,w,h,need),pixels=new Float64Array(w*h*7);
  let known=0,i=0;
  for(let y=0;y<h;y++){
    const lat=pi*(.5-(y+.5)/h),c=Math.cos(lat),s=Math.sin(lat),
      cell=(2*pi/w)*(Math.cos(pi*y/h)-Math.cos(pi*(y+1)/h));
    for(let x=0;x<w;x++,i++){
      const lon=2*pi*((x+.5)/w-.5),t=i*7;
      pixels[t]=Math.sin(lon)*c;pixels[t+1]=Math.cos(lon)*c;pixels[t+2]=s;
      if(bytes.readUInt16BE(i*8+6)===Q){
        pixels[t+3]=cell;known++;
        for(let j=0;j<3;j++)pixels[t+4+j]=bytes.readUInt16BE(i*8+j*2)*a.mapWhite/Q;
      }else pixels[t+3]=-cell;
    }
  }
  return {pixels,known,count:w*h};
}
function integrate(p,normal) {
  const b=p.env.pixels,out=[0,0,0];
  let total=0,missing=0;
  for(let i=0;i<b.length;i+=7){
    const v=b[i]*normal[0]+b[i+1]*normal[1]+b[i+2]*normal[2];
    if(v<=0)continue;
    const weight=v*Math.abs(b[i+3]);
    total+=weight;
    if(b[i+3]<0)missing+=weight;
    else for(let j=0;j<3;j++)out[j]+=weight*b[i+4+j];
  }
  const unseen=Math.min(1,missing/total),known=1-unseen,lo=out.map(x=>x/total);
  if(unseen>1e-12&&p.unknownMax===null)return {available:false,reason:'uncapped_missing_directions',coverage:known,lo,hi:null};
  const tail=unseen*(p.unknownMax??0),hi=lo.map(x=>x+tail);
  if(known+1e-12<p.minCoverage||tail>p.maxUnknown+1e-12)return {available:false,
    reason:known<p.minCoverage?'insufficient_cosine_weight_coverage':'unknown_interval_too_wide',coverage:known,lo,hi};
  return {available:true,coverage:known,lo,hi};
}
function linear(A,b) {
  const n=b.length,M=A.map((row,i)=>[...row,b[i]]);
  for(let k=0;k<n;k++){
    let j=k;
    for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[j][k]))j=i;
    if(Math.abs(M[j][k])<1e-9)return null;
    [M[k],M[j]]=[M[j],M[k]];
    const pivot=M[k][k];
    for(let t=k;t<=n;t++)M[k][t]/=pivot;
    for(let i=0;i<n;i++)if(i!==k){
      const f=M[i][k];
      for(let t=k;t<=n;t++)M[i][t]-=f*M[k][t];
    }
  }
  return M.map(row=>row[n]);
}
// Enumerate lower / free / upper active sets of each ≤4-channel-response basis.
// Any solution with dependent free columns can be represented at a bound on
// another active face of the same objective minimum.
function boundedFit(D,Y,caps){
  const n=caps.length;
  if(!n)return {k:[],cost:dot(Y,Y)};
  const G=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>D.reduce((x,a)=>x+a[i]*a[j],0)));
  const g=Array.from({length:n},(_,i)=>D.reduce((x,a,j)=>x+a[i]*Y[j],0));
  let best=null,estim=Infinity,energy=Infinity;
  for(let code=0;code<3**n;code++){
    let c=code;
    const K=Array(n).fill(0),free=[],upper=[];
    for(let i=0;i<n;i++,c=Math.floor(c/3)){
      if(c%3===1)free.push(i);
      if(c%3===2){K[i]=caps[i];upper.push(i);}
    }
    if(free.length){
      const M=free.map(i=>free.map(j=>G[i][j])),b=free.map(i=>g[i]-upper.reduce((x,j)=>x+G[i][j]*caps[j],0));
      const out=linear(M,b);
      if(!out||out.some((v,i)=>!num(v,-1e-8,caps[free[i]]+1e-8)))continue;
      free.forEach((v,i)=>K[v]=clip(out[i],0,caps[v]));
    }
    const error=D.reduce((x,a,i)=>x+(dot(a,K)-Y[i])**2,0),power=K.reduce((x,v)=>x+v,0);
    if(error<estim-1e-12||Math.abs(error-estim)<=1e-12&&power<energy-1e-12){
      best=K;estim=error;energy=power;
    }
  }
  return {k:best,cost:estim};
}
function candidate(p,rows){
  const goal=rows.map(a=>a.bound.lo.map((v,k)=>(v+a.bound.hi[k])*.5));
  const A=rows.map(a=>p.lights.map(d=>Math.max(0,dot(a.normal,d.dir))));
  let best=null,count=0;
  function fit(indices){
    count++;
    const D=A.map(row=>[...(p.ambientCap>0?[1]:[]),...indices.map(i=>row[i])]),
      caps=[...(p.ambientCap>0?[p.ambientCap]:[]),...indices.map(()=>p.intensityCap)],c=goal[0].length;
    const fit=Array.from({length:c},(_,j)=>boundedFit(D,goal.map(row=>row[j]),caps));
    const ambient=p.ambientCap>0?fit.map(a=>R(a.k[0])):[0,0,0];
    const lights=indices.map((i,j)=>{
      const x=p.lights[i];
      return {id:x.id,direction:RV(x.dir),rgb:fit.map(a=>R(a.k[j+(p.ambientCap>0?1:0)]))};
    }).filter(a=>a.rgb.some(v=>v>0));
    const rig={ambient,lights},cost=fit.reduce((n,q)=>n+q.cost,0),
      power=[...ambient,...lights.flatMap(a=>a.rgb)].reduce((n,x)=>n+x,0);
    if(!best||cost<best.cost-1e-10||Math.abs(cost-best.cost)<=1e-10&&
        (lights.length<best.rig.lights.length||lights.length===best.rig.lights.length&&power<best.power-1e-8))
      best={rig,cost,power};
  }
  function traverse(i,idx){
    fit(idx);
    if(idx.length===p.maxLights)return;
    for(let k=i;k<p.lights.length;k++)traverse(k+1,[...idx,k]);
  }
  traverse(0,[]);
  return {rig:best.rig,fitCost:R(best.cost),candidatesChecked:count};
}
function prediction(rig,n){
  const rgb=[...rig.ambient];
  for(const a of rig.lights){
    const cosine=Math.max(0,dot(a.direction,n));
    for(let k=0;k<3;k++)rgb[k]+=a.rgb[k]*cosine;
  }
  return rgb;
}
function inspect(p,entry,rig){
  const {id,normal,bound}=entry,base={id,coverage:R(bound.coverage),lo:RV(bound.lo),hi:bound.hi?RV(bound.hi):null};
  if(!bound.available)return {...base,state:'unsupported',reason:bound.reason,predicted:null};
  if(!rig)return {...base,state:'not_fitted',predicted:null};
  const predicted=prediction(rig,normal);
  let compatible=true,possible=true,worst=0;
  for(let k=0;k<3;k++){
    const [a,b]=[bound.lo[k],bound.hi[k]],e=p.absTol+p.relativeTol*b;
    const worstError=Math.max(Math.abs(predicted[k]-a),Math.abs(predicted[k]-b));
    worst=Math.max(worst,worstError/(e||1));
    if(worstError>e+1e-10)compatible=false;
    if(predicted[k]<a-e-1e-10||predicted[k]>b+e+1e-10)possible=false;
  }
  return {...base,state:compatible?'matched':possible?'uncertain':'contradicted',predicted:RV(predicted),
    toleranceRatio:R(worst)};
}
function collapse(rows){
  return rows.every(a=>a.state==='matched')?'matched':rows.some(a=>a.state==='contradicted')?'contradicted':'inconclusive';
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('diffuseRig: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function fit(raw){
    const q=rec(raw,['environment','normals','candidates','maxLights','ambientCap','intensityCap','unknownMaxRadiance',
      'minCoverage','maxUnknown','absTol','relativeTol','minWitnessAngleDeg'],12,need,'rig');
    const {maxLights=3,ambientCap=1,intensityCap=4,minCoverage=.93,maxUnknown=.12,absTol=.035,relativeTol=.08,minWitnessAngleDeg=8}=q,
      unknownMax=q.unknownMaxRadiance??null;
    need(int(maxLights,0,3)&&num(ambientCap,0,16)&&num(intensityCap,.01,64)&&num(minCoverage,.4,1)&&num(maxUnknown,0,4)&&
      num(absTol,.002,.25)&&num(relativeTol,0,.4)&&num(minWitnessAngleDeg,3,45)&&(unknownMax===null||num(unknownMax,0,64)),
      'invalid caps, directional coverage or validation guard');
    const env=environment(q.environment,s,need),ids=new Set(),normalIds=new Set(),lights=list(q.candidates,0,7,need,'lamp directions').map(raw=>{
      const r=rec(raw,['id','direction'],2,need,'lamp direction');
      need(id(r.id)&&!ids.has(r.id),'use distinct lamp IDs');ids.add(r.id);
      return {id:r.id,dir:orient(r.direction,need,'lamp direction')};
    });
    need((ambientCap>0||maxLights>0&&lights.length>0)&&lights.every((a,i)=>lights.slice(i+1).every(b=>dot(a.dir,b.dir)<.99996)),
      'need an available rig basis with distinct lamp directions');
    const p={env,lights,maxLights,ambientCap,intensityCap,unknownMax,minCoverage,maxUnknown,absTol,relativeTol};
    const normals=list(q.normals,5,17,need,'normals').map(raw=>{
      const r=rec(raw,['id','normal','role'],3,need,'surface normal');
      need(id(r.id)&&!normalIds.has(r.id)&&(r.role==='fit'||r.role==='witness'),'invalid or repeated normal ID/role');normalIds.add(r.id);
      const n=orient(r.normal,need,'surface normal');return {id:r.id,normal:n,role:r.role,bound:integrate(p,n)};
    });
    const F=normals.filter(a=>a.role==='fit'),W=normals.filter(a=>a.role==='witness'),
      minCos=Math.cos(minWitnessAngleDeg*pi/180);
    need(int(F.length,4,12)&&int(W.length,1,5)&&F.every((a,i)=>F.slice(i+1).every(b=>dot(a.normal,b.normal)<.99999))&&
      W.every((a,i)=>[...F,...W.slice(i+1)].every(b=>dot(a.normal,b.normal)<minCos)),
      'require 4–12 distinct fit and 1–5 angularly distinct withheld normals');
    const report={...meta(),angularPixels:{known:env.known,total:env.count},unknownMaxRadiance:unknownMax};
    if(F.some(a=>!a.bound.available))return {...report,state:'inconclusive',reason:'unsupported_fit_directions',rig:null,
      fit:F.map(q=>inspect(p,q,null)),witness:W.map(q=>inspect(p,q,null)),search:null};
    const {rig,fitCost,candidatesChecked}=candidate(p,F),
      f=F.map(q=>inspect(p,q,rig)),w=W.map(q=>inspect(p,q,rig)),status=collapse([...f,...w]);
    const v={...report,state:status==='matched'?'planned':status==='contradicted'?'blocked':'inconclusive',
      reason:status==='matched'?null:status==='contradicted'?'fit_or_witness_disagrees':'insufficient_interval_support',
      rig:status==='matched'?structuredClone(rig):null,fit:f,witness:w,search:{fitCost,candidatesChecked,selectedOnFitOnly:true,
        candidateLights:rig.lights.map(a=>a.id)}};
    originals.set(v,{p,rig,session:session(),accepted:status==='matched'});
    return v;
  }
  function check(receipt,raw){
    const m=receipt&&originals.get(receipt);
    need(m&&m.session===session(),'check needs the original fitted candidate from this script');
    const seen=new Set(),rows=list(raw,1,8,need,'query normals').map(q=>{
      const a=rec(q,['id','normal'],2,need,'query normal');
      need(id(a.id)&&!seen.has(a.id),'invalid or duplicate query ID');seen.add(a.id);
      const n=orient(a.normal,need,'query normal');return inspect(m.p,{id:a.id,normal:n,bound:integrate(m.p,n)},m.rig);
    });
    return {...meta(),state:collapse(rows),rows,originalRigAccepted:m.accepted};
  }
  return {globals:{diffuseRig:{fit,check}}};
}
