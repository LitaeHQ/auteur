// Cinematic proxy only. First finite water hit and one specular reflection
// through supplied geometry; never sample a game surface or capture.
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';

const tags=['ripple','water','reflection','puddle','cinematography','render','proxy','offline','bisection'];
const sample=`const p=ripplePreview.plan({
  view:{pos:[0,-6,3],target:[0,1,.6],fov:48,aspect:16/9},
  water:{bounds:[-5,-2,5,8],level:0,tint:"#152f3c",
    waves:[{amplitudeM:.11,wavelengthM:2.6,angleDeg:90,speedMps:.9}]},
  props:{sign:{min:[-1,2,1],max:[1,2.4,2.8],colour:"#f58c54"}},
});`;
export const api=[{
  name:'ripplePreview.plan',sig:'ripplePreview.plan({view,water,props,sky?,farM?})',tags,
  returns:'{state,summary,visualConfirmed:null,executed:false}',
  required:['state','summary','visualConfirmed','executed'],
  summary:'Offline. Supply a camera, finite horizontal water bounds with up to 4 analytic waves, and 0–10 above-water colour boxes. Predict rays only where monotonic wave intersection can be established. No real water, scenery, materials, game or lighting. See docs/ripple-preview.md.',
  example:sample+'\nreturn p',
},{
  name:'ripplePreview.probe',sig:'ripplePreview.probe(original, {atS,points})',tags,
  returns:'{rows,visualConfirmed:null,executed:false}',
  required:['rows','visualConfirmed','executed'],
  summary:'Inspect 1–12 normalized [x,y] screen coordinates of an original ripple plan at a supplied time. Distinguishes direct geometry, first finite water hit, reflected proxy, sky and unresolved grazing paths. Coordinates use top-left origin. No physical appearance or visibility proved.',
  example:sample+'\nreturn ripplePreview.probe(p,{atS:.5,points:[[.5,.67],[.5,.82]]})',
},{
  name:'ripplePreview.sheet',sig:'ripplePreview.sheet(original, {times,width=192,height=108,mask=false})',tags,
  returns:'{state,image,maskImage,frames,visualConfirmed:null,executed:false}',
  required:['state','image','maskImage','frames','visualConfirmed','executed'],
  summary:'Render a static PNG contact sheet of one to four supplied times and optional color-coded path-evidence mask. Amber is unresolved, never an assumed hit or miss. Frame size must match the declared camera aspect approximately. Synthetic RGB proxy only; no footage or gameplay.',
  example:sample+'\nreturn ripplePreview.sheet(p,{times:[0,.5,1.0],mask:true})',
}];

const eps=1e-8, metres=1000, maxPictures=12, maxBytes=8*1024*1024;
const yes=()=>({source:'supplied-ripple-proxy',visualConfirmed:null,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const rec=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,keys)=>rec(v)&&Object.keys(v).every(k=>keys.includes(k));
const arr=(v,a,b)=>Array.isArray(v)&&a<=v.length&&v.length<=b;
const vec=(v,n,c=metres)=>arr(v,n,n)&&v.every(k=>num(k,-c,c));
const label=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const sub=(a,b)=>a.map((v,i)=>v-b[i]), add=(a,b)=>a.map((v,i)=>v+b[i]), mul=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0), len=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/len(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const round=x=>Number(x.toFixed(7))||0;
const rgb=(s,need)=>{
  need(typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s),'colors are #RRGGBB code values');
  return [...Buffer.from(s.slice(1),'hex')];
};
const convert=c=>c<=10.31475?c/3294.6:((c/255+.055)/1.055)**2.4;
const encode=c=>Math.round(255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055));
const blend=(a,b,k)=>a.map((v,i)=>encode(convert(v)*(1-k)+convert(b[i])*k));

function plain(input,need) {
  let left=1000;
  function clone(v,d) {
    need(--left>=0&&d<=8,'oversized, cyclic or nested input');
    if(Number.isFinite(v)||typeof v==='boolean'||typeof v==='string'&&v.length<=80) return v;
    need(v!==null&&typeof v==='object'&&!isProxy(v),'use plain JSON only');
    const a=Array.isArray(v), p=Object.getPrototypeOf(v), keys=Reflect.ownKeys(v);
    need((a||!p||!isProxy(p)&&Object.getPrototypeOf(p)===null&&
      typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function')&&
      keys.length<=140&&(!a||keys.length===v.length+1),'invalid collection');
    const out=a?[]:{};
    for(const k of keys) {
      if(a&&k==='length') continue;
      const item=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string'&&k.length<=40&&!['__proto__','constructor','prototype'].includes(k)&&
        (!a||k===String(out.length))&&item.enumerable&&Object.hasOwn(item,'value'),'no hidden or computed inputs');
      out[k]=clone(item.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

function parse(x,need) {
  need(fields(x,['view','water','props','sky','farM']),'invalid scene fields');
  const {view,water,props,sky={horizon:'#596c80',zenith:'#203348'},farM=80}=x;
  need(fields(view,['pos','target','fov','aspect','up'])&&vec(view.pos,3)&&vec(view.target,3)&&
    num(view.fov,10,110)&&num(view.aspect,.5,3)&&vec(view.up??[0,0,1],3,1e2)&&num(farM,1,400),
    'invalid camera or range (supply a vertical fov and raster aspect)');
  const delta=sub(view.target,view.pos);
  need(len(delta)>=.01,'camera target coincides with the eye');
  const front=unit(delta), xAxis=cross(front,view.up??[0,0,1]);
  need(len(xAxis)>=.001,'camera up is parallel to forward');
  const right=unit(xAxis), up=cross(right,front);
  need(fields(water,['bounds','level','tint','waves','fresnel'])&&vec(water.bounds,4)&&
    water.bounds[2]-water.bounds[0]>=.1&&water.bounds[3]-water.bounds[1]>=.1&&num(water.level,-metres,metres)&&
    arr(water.waves??[],0,4)&&num(water.fresnel??.08,0,.7),'invalid horizontal water patch');
  const waves=(water.waves??[]).map(w=>{
    need(fields(w,['amplitudeM','wavelengthM','angleDeg','speedMps','phaseDeg'])&&num(w.amplitudeM,0,.5)&&
      num(w.wavelengthM,.3,30)&&num(w.angleDeg,-360,360)&&num(w.speedMps??0,0,12)&&num(w.phaseDeg??0,-360,360),
      'invalid wave amplitude, length, direction, phase or speed');
    const a=w.angleDeg*Math.PI/180,k=2*Math.PI/w.wavelengthM;
    return {a:w.amplitudeM,kx:k*Math.cos(a),ky:k*Math.sin(a),
      v:k*(w.speedMps??0),phase:(w.phaseDeg??0)*Math.PI/180,k};
  });
  const aMax=waves.reduce((s,w)=>s+w.a,0), slopeMax=waves.reduce((s,w)=>s+w.a*w.k,0);
  need(aMax<=.75&&slopeMax<=1.5&&view.pos[2]>water.level+aMax+.002,'waves are too steep/tall or camera is not above the wave envelope');
  need(rec(props)&&Object.keys(props).length<=10&&Object.keys(props).every(label),'use up to ten named RGB proxy boxes');
  const b=Object.entries(props).map(([id,q])=>{
    need(fields(q,['min','max','colour'])&&vec(q.min,3)&&vec(q.max,3)&&q.max.every((v,i)=>v-q.min[i]>=.01)&&
      q.min[2]>=water.level+aMax+.002,'props must be finite boxes wholly above the wave envelope');
    need(q.min.some((m,i)=>view.pos[i]<m-1e-5||view.pos[i]>q.max[i]+1e-5),'camera is inside or on '+id);
    return {id,min:q.min,max:q.max,colour:rgb(q.colour,need)};
  });
  need(fields(sky,['horizon','zenith']),'unexpected sky property');
  const [l,t,r,d]=water.bounds;
  return {view,front,right,up,lens:Math.tan(view.fov*Math.PI/360),aMax,slopeMax,
    water:{level:water.level,min:[l,t,water.level-aMax],max:[r,d,water.level+aMax],waves,
      tint:rgb(water.tint,need),fresnel:water.fresnel??.08},
    props:b,farM,sky:[rgb(sky.horizon,need),rgb(sky.zenith,need)]};
}

// Clip a ray segment to the axis-aligned box, including boundary contacts.
function slab(o,d,min,max,lo,hi) {
  for(let i=0;i<3;i++) {
    if(Math.abs(d[i])<eps) {
      if(o[i]<min[i]-eps||o[i]>max[i]+eps) return null;
      continue;
    }
    const a=(min[i]-o[i])/d[i],b=(max[i]-o[i])/d[i];
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi) return null;
  }
  return [lo,hi];
}
const at=(o,d,t)=>[o[0]+d[0]*t,o[1]+d[1]*t,o[2]+d[2]*t];
function boxHit(p,o,d,max) {
  let best=null, nearest=max;
  for(const a of p.props) {
    const s=slab(o,d,a.min,a.max,1e-5,nearest);
    if(s&&(!best||s[0]<nearest)) {nearest=s[0];best={a,distance:s[0]};}
  }
  return best;
}
function slopeAlong(p,d) {
  return p.water.waves.reduce((s,w)=>s+w.a*Math.abs(w.kx*d[0]+w.ky*d[1]),0);
}
function surface(p,x,y,t,wantNormal) {
  let z=p.water.level,dx=0,dy=0;
  for(const w of p.water.waves) {
    const phase=w.kx*x+w.ky*y-w.v*t+w.phase;
    z+=w.a*Math.sin(phase);
    if(wantNormal) {const c=w.a*Math.cos(phase); dx+=w.kx*c;dy+=w.ky*c;}
  }
  return wantNormal?unit([-dx,-dy,1]):z;
}
const sky=(p,d)=>blend(...p.sky,clamp(d[2],0,1));
const amber=[232,161,39];
const kinds=['sky','direct','water_sky','water_prop','unknown'];
const colors={
  sky:[48,63,79],direct:[193,202,210],water_sky:[53,130,206],water_prop:[18,209,182],unknown:amber,
};

function trace(p,x,y,t) {
  const d=unit(add(p.front,add(mul(p.right,(2*x-1)*p.lens*p.view.aspect),mul(p.up,(1-2*y)*p.lens))));
  const eye=p.view.pos, direct=boxHit(p,eye,d,p.farM);
  const bw=slab(eye,d,p.water.min,p.water.max,1e-5,direct?.distance??p.farM);
  const pass=()=>direct?{kind:'direct',id:direct.a.id,at:at(eye,d,direct.distance),colour:direct.a.colour}:
    {kind:'sky',colour:sky(p,d)};
  if(!bw) return pass();
  // dF/ds = ray.z - d(surface)/ds. Bound the second term along
  // this actual ray, not the larger worst slope in all directions.
  if(d[2]+slopeAlong(p,d)>=-1e-7) return {kind:'unknown',why:'incident_grazing',colour:amber};
  const F=s=>{const [x,y,z]=at(eye,d,s);return z-surface(p,x,y,t,false);};
  let [lo,hi]=bw;
  if(p.aMax>0) {
    const f0=F(lo),f1=F(hi);
    if(f0< -eps) return {kind:'unknown',why:'enters_below_surface',colour:amber};
    if(f1>eps) return pass();
    if(f0<0||f1>0) return {kind:'unknown',why:'water_edge_precision',colour:amber};
    for(let i=0;i<34;i++) {
      const mid=(lo+hi)/2;
      if(F(mid)>0) lo=mid; else hi=mid;
    }
  }
  const hit=at(eye,d,(lo+hi)/2),normal=surface(p,hit[0],hit[1],t,true), nDot=dot(d,normal);
  const reflection=sub(d,mul(normal,2*nDot));
  // Positive increasing separation along the whole reflected ray
  // bars a simulated "second splash" or reflection from under water.
  if(reflection[2]-slopeAlong(p,reflection)<=1e-7)
    return {kind:'unknown',why:'reflected_grazing',surface:hit,normal,reflection,colour:amber};
  const b=boxHit(p,hit,reflection,p.farM);
  const factor=p.water.fresnel+(1-p.water.fresnel)*(1-clamp(-nDot,0,1))**5;
  return {kind:b?'water_prop':'water_sky',surface:hit,normal,reflection,
    ...(b&&{id:b.a.id,at:at(hit,reflection,b.distance)}),
    colour:blend(p.water.tint,b?b.a.colour:sky(p,reflection),factor)};
}

const signature=Buffer.from('89504e470d0a1a0a','hex');
function chunk(type,a) {
  const b=Buffer.alloc(a.length+12);
  b.writeUInt32BE(a.length); b.write(type,4,4,'ascii'); a.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
  return b;
}
function png(w,h,raw) {
  const b=Buffer.alloc(13); b.writeUInt32BE(w);b.writeUInt32BE(h,4);b[8]=8;b[9]=2;
  return Buffer.concat([signature,chunk('IHDR',b),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

export function install({GtaError,E,s}) {
  const keep=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  const need=(ok,why)=>{if(!ok) throw new GtaError('ripplePreview: '+why);};
  function plan(input) {
    const p=parse(plain(input,need),need);
    const out={...yes(),state:'planned',summary:{
      waveCount:p.water.waves.length,amplitudeBoundM:round(p.aMax),slopeBound:round(p.slopeMax),
      props:p.props.map(x=>x.id),aspect:p.view.aspect,farM:p.farM,
    },limits:'One ideal bounce, one finite wave height field, supplied boxes, artistic color and a directional slope bound. Unknown is not absence.'};
    keep.set(out,{p,session:session()});
    return out;
  }
  function lookup(original) {
    const data=keep.get(original);
    need(data&&data.session===session(),'keep the original plan in this script');
    return data.p;
  }
  function probe(original,input) {
    const p=lookup(original),v=plain(input,need);
    need(fields(v,['atS','points'])&&num(v.atS,0,60)&&arr(v.points,1,12)&&v.points.every(x=>vec(x,2,1)&&x.every(k=>k>=0)),
      'supply 1–12 [x,y] points in the normalized frame and a time in seconds');
    return {...yes(),atS:v.atS,rows:v.points.map(point=>{
      const r=trace(p,...point,v.atS), out={point,kind:r.kind,colour:r.colour};
      for(const k of ['id','why','at','surface','normal','reflection']) if(r[k]!==undefined)
        out[k]=Array.isArray(r[k])?r[k].map(round):r[k];
      return out;
    })};
  }
  function sheet(original,input) {
    const p=lookup(original),v=plain(input,need);
    need(fields(v,['times','width','height','mask']),'invalid render controls');
    const {times,width=192,height=108,mask=false}=v;
    need(arr(times,1,4)&&times.every((n,i)=>num(n,0,60)&&(!i||n>times[i-1]))&&
      int(width,32,320)&&int(height,32,192)&&Math.abs(width/height/p.view.aspect-1)<=.03&&typeof mask==='boolean',
      'render 1–4 increasing times, width 32–320, height 32–192, within 3% of the camera aspect');
    need(Array.isArray(s.images),'image attachments unavailable');
    const w=width*times.length,stride=w*3+1, raw=Buffer.alloc(stride*height);
    const evidence=mask?Buffer.alloc(stride*height):null;
    const frames=times.map((atS,idx)=>{
      const counts=Object.fromEntries(kinds.map(k=>[k,0])), props=Object.create(null), missing=Object.create(null);
      for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
        const r=trace(p,(x+.5)/width,(y+.5)/height,atS);
        counts[r.kind]++;
        if(r.kind==='water_prop') props[r.id]=(props[r.id]??0)+1;
        if(r.kind==='unknown') missing[r.why]=(missing[r.why]??0)+1;
        const to=y*stride+1+(idx*width+x)*3;
        for(let c=0;c<3;c++) {raw[to+c]=r.colour[c];if(evidence)evidence[to+c]=colors[r.kind][c];}
      }
      return {atS,tile:[idx*width,0,width,height],counts,reflectedProps:props,unknown:missing};
    });
    const data=png(w,height,raw),map=evidence?png(w,height,evidence):null;
    const out={...yes(),state:'rendered',image:null,maskImage:null,frames,sheet:[w,height],
      limits:'Synthetic color boxes only. Amber marks rays not resolved; neither proxy colors nor absent model intersections predict game water.'};
    if(s.images.length+(map?2:1)>maxPictures||
      s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length+(map?.length??0)>maxBytes)
      return {...out,state:'not_attached',reason:'attachment_budget'};
    const attach=(data,note)=>{
      s.images.push({data,mimeType:'image/png',via:'supplied-ripple-proxy',note}); return s.images.length;
    };
    out.image=attach(data,'Offline ripple proxy. Amber means unresolved; no real surfaces, footage or lighting.');
    if(map) {
      out.maskImage=attach(map,'Proxy evidence mask: dark sky, gray direct geometry, blue water/sky, teal water/prop, amber unknown.');
      out.legend=Object.fromEntries(kinds.map(k=>[k,'#'+Buffer.from(colors[k]).toString('hex')]));
    }
    return out;
  }
  return {globals:{ripplePreview:{plan,probe,sheet}}};
}
