// Synthetic light painting: clip the light-centre trajectories against
// static geometry, then accumulate authored color. No camera or game calls.
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';

const tags=['light trail','light painting','long exposure','glow','dynamic lighting','proxy','occlusion','offline'];
const example=`const p=lightPaint.plan({
  view:{pos:[0,0,1.5],target:[0,1,1.5],fov:48,aspect:16/9},
  tracks:{stroke:{colour:"#f6a750",radiusPx:2.5,keys:[
    {atS:0,pos:[-2,6,1.5]}, {atS:2,pos:[2,6,1.5]}
  ]}},
  blockers:{post:{min:[-.18,3,.8],max:[.18,3.3,2.1]}}
});`;
export const api=[{
  name:'lightPaint.plan',sig:'lightPaint.plan({view,tracks,blockers?,nearM?,farM?,background?})',tags,
  returns:'{state, tracks, visualConfirmed:null, executed:false}',
  required:['state','tracks','visualConfirmed','executed'],
  summary:'Offline. Design one long-exposure view of 1–5 authored colored light-centre paths. Uses static camera frustum and finite opaque box shadow volumes to clip each linear motion leg continuously, including short occlusions between keys. No real lighting, exposure, spill, camera, media or gameplay. See docs/light-paint.md.',
  example:example+'\nreturn p',
},{
  name:'lightPaint.inspect',sig:'lightPaint.inspect(original, {track, from = 0, limit = 10})',tags,
  returns:'{track, count, next, windows, visualConfirmed:null, executed:false}',
  required:['track','count','next','windows','visualConfirmed','executed'],
  summary:'Inspect bounded time windows for one track from the original same-script plan. Visible, outside-frustum and modeled box-occluded intervals are separate; report does not imply actual visibility or a continuous renderer.',
  example:example+'\nreturn lightPaint.inspect(p,{track:"stroke"})',
},{
  name:'lightPaint.render',sig:'lightPaint.render(original, {fromS?,toS?,width=192,height=108,stepMs=16,gain=2})',tags,
  returns:'{state,image,samples,size,byTrack,visualConfirmed:null,executed:false}',
  required:['state','image','samples','size','byTrack','visualConfirmed','executed'],
  summary:'Attach a synthetic RGB PNG accumulating controlled linear-color trail samples during one shutter window. Omitted windows never paint. Adapts sample density to projected motion and stops rather than exceed its budget. Shape radius and exposure are artistic, not the game, photometry, lens halation or player playback.',
  example:example+'\nreturn lightPaint.render(p,{fromS:0,toS:2})',
}];

const eps=1e-8, maxCoord=2500, maxPictures=12, maxBytes=8*1024*1024, maxSamples=24000;
const meta=()=>({source:'supplied-light-centre-proxy',visualConfirmed:null,executed:false});
const rec=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,ks)=>rec(v)&&Object.keys(v).every(k=>ks.includes(k));
const arr=(v,lo,hi)=>Array.isArray(v)&&lo<=v.length&&v.length<=hi;
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const vec=(x,cap=maxCoord)=>arr(x,3,3)&&x.every(k=>num(k,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0), len=a=>Math.hypot(...a);
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,k)=>a.map(v=>v*k);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/len(a));
const lerp=(a,b,t)=>a+(b-a)*t;
const round=n=>Number(n.toFixed(7))||0;
const srgbLin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const linSrgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const color=(s,need)=>{
  need(typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s),'colour needs a #RRGGBB code');
  return Array.from(Buffer.from(s.slice(1),'hex'),x=>srgbLin(x/255));
};

function plain(input,need) {
  let cap=3400;
  function clone(v,d) {
    need(--cap>=0&&d<=8,'oversized, cyclic or nested input');
    if(Number.isFinite(v)||typeof v==='string'&&v.length<=80) return v;
    need(v!==null&&typeof v==='object'&&!isProxy(v),'use plain JSON only');
    const arr=Array.isArray(v), p=Object.getPrototypeOf(v), keys=Reflect.ownKeys(v);
    need((arr||!p||!isProxy(p)&&Object.getPrototypeOf(p)===null&&
      typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function')&&
      keys.length<=140&&(!arr||keys.length===v.length+1),'invalid collection');
    const out=arr?[]:{};
    for(const k of keys) {
      if(arr&&k==='length') continue;
      const item=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string'&&k.length<=40&&!['__proto__','constructor','prototype'].includes(k)&&
        (!arr||k===String(out.length))&&item.enumerable&&Object.hasOwn(item,'value'),'no hidden or computed inputs');
      out[k]=clone(item.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

const corners=(mn,mx)=>[0,1].flatMap(x=>[0,1].flatMap(y=>[0,1].map(z=>[x?mx[0]:mn[0],y?mx[1]:mn[1],z?mx[2]:mn[2]])));
// Each shadow is {eye + k*(x-eye) : x in opaque AABB, k >= 1}.
// Its hull uses camera-through-silhouette planes and the eye-facing
// box planes. Cone planes alone would incorrectly cover nearer lights.
function shadow(id,min,max,eye) {
  const relative=corners(min,max).map(a=>sub(a,eye)), planes=[];
  for(let i=0;i<relative.length;i++)for(let j=i+1;j<relative.length;j++) {
    const n=cross(relative[i],relative[j]), q=len(n);
    if(q<eps) continue;
    const u=mul(n,1/q), dis=relative.map(v=>dot(u,v));
    if(Math.min(...dis)<-eps&&Math.max(...dis)>eps) continue;
    const normal=dot(u,relative.reduce(add,[0,0,0]))>=0?u:mul(u,-1);
    if(!planes.some(p=>dot(p.normal,normal)>1-1e-12)) planes.push({normal,offset:0});
  }
  const axes=[[1,0,0],[0,1,0],[0,0,1]];
  for(let i=0;i<3;i++) {
    if(eye[i]<min[i]-eps) planes.push({normal:axes[i],offset:min[i]-eye[i]});
    else if(eye[i]>max[i]+eps) planes.push({normal:mul(axes[i],-1),offset:eye[i]-max[i]});
  }
  return {id,planes};
}

function read(v,need) {
  need(fields(v,['view','tracks','blockers','nearM','farM','background']),'unknown spec field');
  const {view,tracks,blockers={},nearM=.08,farM=120,background='#0d1017'}=v;
  need(fields(view,['pos','target','fov','aspect','up'])&&vec(view.pos)&&vec(view.target)&&
    num(view.fov,12,120)&&num(view.aspect,.5,3)&&vec(view.up??[0,0,1],10)&&num(nearM,.025,2)&&num(farM,1,400)&&nearM<farM,
    'bad camera or frustum limits');
  const delta=sub(view.target,view.pos);
  need(len(delta)>=.01,'camera target coincides with the eye');
  const forward=unit(delta), xAxis=cross(forward,view.up??[0,0,1]);
  need(len(xAxis)>=.001,'camera up must not be parallel to view');
  const right=unit(xAxis), up=cross(right,forward);
  const ty=Math.tan(view.fov*Math.PI/360), tx=ty*view.aspect, e=view.pos;
  const frustum=[
    {normal:forward,offset:nearM},{normal:mul(forward,-1),offset:-farM},
    ...[add(mul(forward,tx),right),sub(mul(forward,tx),right),
      add(mul(forward,ty),up),sub(mul(forward,ty),up)].map(a=>({normal:unit(a),offset:0})),
  ];
  need(rec(blockers)&&Object.keys(blockers).length<=8&&Object.keys(blockers).every(label),'use up to eight named opaque boxes');
  const box=Object.entries(blockers).map(([id,b])=>{
    need(fields(b,['min','max'])&&vec(b.min)&&vec(b.max)&&b.max.every((x,i)=>x-b.min[i]>=.01)&&
      e.some((x,i)=>x<b.min[i]-1e-5||x>b.max[i]+1e-5),'invalid blocker or camera inside/on '+id);
    return shadow(id,b.min,b.max,e);
  });
  need(rec(tracks)&&int(Object.keys(tracks).length,1,5)&&Object.keys(tracks).every(label),'use one to five named light tracks');
  const lights=Object.entries(tracks).map(([id,v])=>{
    need(fields(v,['colour','radiusPx','keys'])&&num(v.radiusPx??2,1,8)&&arr(v.keys,2,16)&&
      v.keys.every((q,i)=>fields(q,['atS','pos','power'])&&num(q.atS,0,60)&&vec(q.pos)&&
        num(q.power??1,0,4)&&(!i||q.atS>v.keys[i-1].atS)),'invalid light track '+id);
    return {id,colour:color(v.colour,need),radius:v.radiusPx??2,keys:v.keys.map(q=>({
      t:q.atS,v:sub(q.pos,e),strength:q.power??1,
    }))};
  });
  return {view,forward,right,up,tx,ty,frustum,box,lights,background:color(background,need)};
}

function clip(a,b,planes) {
  let lo=0,hi=1;
  for(const p of planes) {
    const x=dot(p.normal,a)-p.offset,y=dot(p.normal,b)-p.offset;
    // The small tolerance includes silhouette contacts conservatively.
    if(x<-eps&&y<-eps) return null;
    if(x<-eps) lo=Math.max(lo,(-eps-x)/(y-x));
    else if(y<-eps) hi=Math.min(hi,(-eps-x)/(y-x));
    if(lo>hi) return null;
  }
  return [lo,hi];
}
const contains=(v,q)=>q!==null&&v>=q[0]&&v<=q[1];
function assign(p) {
  for(const tr of p.lights) {
    const windows=[],segments=[], seconds={visible:0,occluded:0,outside:0};
    for(let i=1;i<tr.keys.length;i++) {
      const a=tr.keys[i-1],b=tr.keys[i], keep=clip(a.v,b.v,p.frustum), dur=b.t-a.t;
      const hidden=p.box.flatMap(q=>{
        const i=clip(a.v,b.v,q.planes);
        return i&&keep?[{id:q.id,within:[Math.max(i[0],keep[0]),Math.min(i[1],keep[1])]}]:[];
      }).filter(q=>q.within[1]-q.within[0]>eps);
      const points=[...new Set([0,1,...(keep??[]),...hidden.flatMap(x=>x.within)])].sort((a,b)=>a-b);
      for(let j=1;j<points.length;j++) {
        const lo=points[j-1],hi=points[j];
        if(hi-lo<=eps) continue;
        const mid=(lo+hi)/2, on=contains(mid,keep), blockers=on?
          hidden.filter(q=>contains(mid,q.within)).map(q=>q.id):[];
        const type=!on?'outside':blockers.length?'occluded':'visible';
        const fromS=a.t+lo*dur,toS=a.t+hi*dur;
        seconds[type]+=toS-fromS;
        const last=windows.at(-1);
        if(last&&last.type===type&&last.blockers.join(',')===blockers.join(',')&&Math.abs(last.toS-fromS)<eps)
          last.toS=toS;
        else windows.push({fromS,toS,type,blockers});
        if(type==='visible') segments.push({a,b,fromS,toS});
      }
    }
    tr.windows=windows;tr.segments=segments;tr.seconds=seconds;
  }
}

function toCamera(p,v) {return [dot(p.right,v),dot(p.up,v),dot(p.forward,v)];}
function projection(a,width,height,p) {
  return [.5*width*(1+a[0]/(a[2]*p.tx)),.5*height*(1-a[1]/(a[2]*p.ty))];
}
function sampleJobs(p,w,h,from,to,step) {
  const jobs=[], byTrack={}; let total=0;
  for(const track of p.lights) {
    let count=0,time=0;
    for(const v of track.segments) {
      const lo=Math.max(v.fromS,from), hi=Math.min(v.toS,to), dur=hi-lo;
      if(dur<=eps) continue;
      const d=v.b.t-v.a.t, u0=(lo-v.a.t)/d,u1=(hi-v.a.t)/d;
      const world=u=>add(v.a.v,mul(sub(v.b.v,v.a.v),u)),a=toCamera(p,world(u0)),b=toCamera(p,world(u1));
      const z=Math.min(a[2],b[2]), dC=sub(b,a);
      // Bound the projective pixel delta per unit interval at the smallest
      // endpoint Z, not just endpoint displacement or average speed.
      const derivative=Math.hypot(w*.5/p.tx*(dC[0]*a[2]-a[0]*dC[2]),
        h*.5/p.ty*(dC[1]*a[2]-a[1]*dC[2]))/(z*z);
      const n=Math.max(1,Math.ceil(dur*1000/step),Math.ceil(derivative/(track.radius*.65)));
      total+=n;
      if(total>maxSamples) return {total};
      jobs.push({track,a,b,n,dur,s0:lerp(v.a.strength,v.b.strength,u0),s1:lerp(v.a.strength,v.b.strength,u1)});
      count+=n;time+=dur;
    }
    byTrack[track.id]={samples:count,visibleS:round(time)};
  }
  return {total,jobs,byTrack};
}

const signature=Buffer.from('89504e470d0a1a0a','hex');
function chunk(type,payload) {
  const b=Buffer.alloc(payload.length+12);
  b.writeUInt32BE(payload.length);b.write(type,4,4,'ascii');payload.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(w,h,data) {
  const ih=Buffer.alloc(13),stride=w*3+1,rows=Buffer.alloc(stride*h);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
  for(let y=0;y<h;y++) data.copy(rows,y*stride+1,y*w*3,(y+1)*w*3);
  return Buffer.concat([signature,chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function render(p,w,h,jobs,gain) {
  const energy=new Float64Array(w*h*3);
  for(const j of jobs) {
    const {track,a,b,n,dur}=j,{radius,colour}=track;
    const span=2*radius,r2=radius*radius;
    for(let i=0;i<n;i++) {
      const f=(i+.5)/n,e=gain*dur/n*lerp(j.s0,j.s1,f);
      if(e<=0) continue;
      const [x,y]=projection(a.map((v,k)=>lerp(v,b[k],f)),w,h,p);
      const xmin=Math.max(0,Math.floor(x-span)),xmax=Math.min(w-1,Math.ceil(x+span));
      const ymin=Math.max(0,Math.floor(y-span)),ymax=Math.min(h-1,Math.ceil(y+span));
      for(let yy=ymin;yy<=ymax;yy++)for(let xx=xmin;xx<=xmax;xx++) {
        const d=(xx+.5-x)**2+(yy+.5-y)**2;
        if(d>span*span) continue;
        const add=e*Math.exp(-d/r2),at=(yy*w+xx)*3;
        for(let c=0;c<3;c++) energy[at+c]+=add*colour[c];
      }
    }
  }
  const image=Buffer.alloc(w*h*3);
  for(let i=0;i<image.length;i++) {
    const x=1-(1-p.background[i%3])*Math.exp(-energy[i]);
    image[i]=Math.round(255*linSrgb(x));
  }
  return encode(w,h,image);
}

export function install({GtaError,E,s}) {
  const receipts=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  const need=(ok,why)=>{ if(!ok) throw new GtaError('lightPaint: '+why); };
  function lookup(original) {
    const r=receipts.get(original);
    need(r&&r.session===session(),'keep the original plan in this script');
    return r.p;
  }
  function plan(input) {
    const p=read(plain(input,need),need);
    assign(p);
    const out={...meta(),state:'planned',
      tracks:p.lights.map(t=>({id:t.id,windows:t.windows.length,
        seconds:Object.fromEntries(Object.entries(t.seconds).map(([k,v])=>[k,round(v)]))})),
      limits:'Continuous centre-ray classification for fixed supplied boxes only. Soft spots, sample integration, colors and size are artistic; no opacity of game meshes or display appearance checked.'};
    receipts.set(out,{p,session:session()});
    return out;
  }
  function inspect(original,input) {
    const p=lookup(original),v=plain(input,need);
    need(fields(v,['track','from','limit']),'unknown inspect control');
    const {track,from=0,limit=10}=v, a=p.lights.find(a=>a.id===track);
    need(a&&int(from,0,a.windows.length-1)&&int(limit,1,12),'select a track and page 1–12 windows');
    const count=a.windows.length, stop=Math.min(count,from+limit);
    const windows=a.windows.slice(from,stop).map(q=>({...q,fromS:round(q.fromS),toS:round(q.toS),blockers:[...q.blockers]}));
    return {...meta(),track,count,from,next:stop<count?stop:null,windows};
  }
  function draw(original,input={}) {
    const p=lookup(original),v=plain(input,need);
    need(fields(v,['width','height','fromS','toS','stepMs','gain']),'unknown render parameter');
    const {width:w=192,height:h=108,fromS=0,toS=Math.max(...p.lights.map(x=>x.keys.at(-1).t)),
      stepMs=16,gain=2}=v;
    need(int(w,32,320)&&int(h,32,192)&&Math.abs(w/h/p.view.aspect-1)<=.03&&
      num(fromS,0,60)&&num(toS,0,60)&&fromS<toS&&int(stepMs,2,100)&&num(gain,.01,20),'invalid raster, exposure interval or sample policy');
    need(Array.isArray(s.images),'image attachments unavailable');
    const {total,jobs,byTrack}=sampleJobs(p,w,h,fromS,toS,stepMs);
    const out={...meta(),state:'blocked',image:null,samples:total,size:[w,h],byTrack:byTrack??null};
    if(!jobs) return {...out,reason:'sample_budget'};
    const data=render(p,w,h,jobs,gain);
    if(s.images.length>=maxPictures||s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>maxBytes)
      return {...out,state:'not_attached',reason:'attachment_budget'};
    s.images.push({data,mimeType:'image/png',via:'supplied-light-paint',
      note:'Synthetic moving light centres and declared silhouettes. No actual illumination, spill, footage or game camera.'});
    return {...out,state:'rendered',image:s.images.length};
  }
  return {globals:{lightPaint:{plan,inspect,render:draw}}};
}
