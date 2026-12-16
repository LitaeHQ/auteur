// Ray-cast authored opaque limb proxies; never reads captures or uses game
// geometry. Pixel samples measure this schematic, not perceived pose meaning.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';

const tags=['readable pose','silhouette','foreground limbs','gesture visibility','jointed proxy','focus framing','occlusion'];
const example='return poseRead.plan({\n'+
  ' pieces:{torso:{a:"hip",b:"chest",radiusM:.28},hand:{a:"hand",b:"hand",radiusM:.13,colour:"#ffc06a"}},\n'+
  ' frames:[{atMs:0,points:{hip:[0,0,.8],chest:[0,0,1.55],hand:[0,-.48,1.4]}}],\n'+
  ' views:[{id:"front",pos:[0,-4,1.3],target:[0,0,1.3],fov:48},\n'+
  ' {id:"side",pos:[4,0,1.3],target:[0,0,1.3],fov:48}],\n'+
  ' focus:[{part:"hand",apart:["torso"],minGapPx:1}]\n'+
  '});';
const flags={source:'supplied-proxy',executed:false,visualConfirmed:null,runtimeVisibility:null,semanticVerdict:null};
export const api=[{
  name:'poseRead.plan',tags,
  sig:'poseRead.plan({pieces,frames,views,focus,boxes?,width?,height?,attach?})',
  returns:'{state:"planned"|"blocked",picked?,choices,renderedView,frames,image,source,executed:false,visualConfirmed:null,runtimeVisibility:null}',
  required:['state','choices','frames','source','visualConfirmed'],
  example,
  summary:'Offline. Ray-render articulated capsule/sphere parts and opaque stage boxes on supplied pose samples. Choose a view preserving minimum visible part pixels and negative space from named silhouettes even when the target is painted in front. Optionally attach a permanently labelled proxy PNG. No game, actual visibility or gesture recognition. See docs/pose-read.md.',
}];
export const checks=[{name:'poseRead: the visible hand still overlaps the torso until the view moves sideways',
  code:example.replace('return poseRead.plan', 'const p=poseRead.plan').replace('focus:[','attach:false,focus:[')+
  '\nreturn p.state==="planned"&&p.picked==="side"&&p.choices[0].witness.why==="screen-gap";'}];

const NEAR=.05,FAR=200,TIE=1e-6,LABEL=13;
const palette=[[97,181,238],[233,160,103],[133,217,163],[223,144,210],[236,205,111],[101,205,212],[165,148,240]];
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const colour=x=>[1,3,5].map(i=>parseInt(x.slice(i,i+2),16));
function png(w,h,rgb) {
  function chunk(type,bytes) {
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);
    b.write(type,4);
    bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
    return b;
  }
  const header=Buffer.alloc(13),tight=w*3,scan=Buffer.alloc((tight+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(tight+1)+1,y*tight,(y+1)*tight);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('tEXt',Buffer.from('Comment\x00AUTEUR OFFLINE POSE PROXY; NOT GAME CAPTURE')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const chars={P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],O:[14,17,17,17,17,17,14],X:[17,17,10,4,10,17,17],Y:[17,17,10,4,4,4,4]};
function banner(pix,w,tileX,tileY) {
  for(const [j,c] of [...'PROXY'].entries())for(const [y,row] of chars[c].entries())for(let x=0;x<5;x++) {
    if(!(row&(16>>x)))continue;
    pix.set([243,240,211],((tileY+y+2)*w+tileX+2+j*6+x)*3);
  }
}
function capsule(o,a,b,r) {
  const edge=sub(b,a),len=norm(edge),v=len>1e-10?mul(edge,1/len):[1,0,0],ca=sub(o,a),cb=sub(o,b);
  const av=dot(ca,v),r2=r*r;
  const near=av<0?ca:av>len?cb:sub(ca,mul(v,av));
  return {kind:'capsule',v,len,ca,cb,av,aa:dot(ca,ca)-r2,bb:dot(cb,cb)-r2,
    perpC:dot(ca,ca)-av*av-r2,inside:dot(near,near)<r2};
}
function hitCaps(q,x,y,z,dd) {
  const {v,len,ca,cb,av,aa,bb,perpC}=q,vv=x*v[0]+y*v[1]+z*v[2],
    da=x*ca[0]+y*ca[1]+z*ca[2],db=x*cb[0]+y*cb[1]+z*cb[2];
  let hit=Infinity;
  // Spherical caps: ignore intersections on internal hemispheres.
  let s=da*da-dd*aa;
  if(s>=0) {
    s=Math.sqrt(s);
    const a=(-da-s)/dd,b=(-da+s)/dd;
    if(a>=NEAR&&a<=FAR&&(len<=1e-10||av+a*vv<=TIE))hit=a;
    if(b>=NEAR&&b<=FAR&&b<hit&&(len<=1e-10||av+b*vv<=TIE))hit=b;
  }
  if(len<=1e-10)return hit;
  s=db*db-dd*bb;
  if(s>=0) {
    s=Math.sqrt(s);
    const a=(-db-s)/dd,b=(-db+s)/dd;
    if(a>=NEAR&&a<=FAR&&a<hit&&av+a*vv>=len-TIE)hit=a;
    if(b>=NEAR&&b<=FAR&&b<hit&&av+b*vv>=len-TIE)hit=b;
  }
  // Hull of the two sphere centers: perpendicular ray coefficients.
  const A=dd-vv*vv,B=da-av*vv;
  s=B*B-A*perpC;
  if(A>1e-12&&s>=0) {
    s=Math.sqrt(s);
    const a=(-B-s)/A,b=(-B+s)/A,pa=av+a*vv,pb=av+b*vv;
    if(a>=NEAR&&a<=FAR&&a<hit&&pa>=-TIE&&pa<=len+TIE)hit=a;
    if(b>=NEAR&&b<=FAR&&b<hit&&pb>=-TIE&&pb<=len+TIE)hit=b;
  }
  return hit;
}
function hitBox(q,d) {
  let lo=-Infinity,hi=Infinity;
  for(let i=0;i<3;i++) {
    if(Math.abs(d[i])<1e-12) {
      if(q.min[i]>0||q.max[i]<0)return Infinity;
    } else {
      const t=q.min[i]/d[i],u=q.max[i]/d[i];
      lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
      if(lo>hi)return Infinity;
    }
  }
  if(lo>=NEAR&&lo<=FAR)return lo;
  return lo<NEAR&&hi>=NEAR&&hi<=FAR?hi:Infinity;
}

function gap(targetMask,otherMasks,W,H) {
  // 1-D lower envelope of parabolas, run across rows then columns,
  // so every resulting value is the exact squared pixel-center gap.
  const N=W*H,M=Math.max(W,H),v=new Int32Array(M),z=new Float64Array(M+1),
    f=new Float64Array(M),result=new Float64Array(N),input=new Uint8Array(N);
  let nearest=Infinity,otherCount=0;
  for(const mask of otherMasks)for(let i=0;i<N;i++)input[i]|=mask[i];
  for(let i=0;i<N;i++) {
    if(input[i]&&targetMask[i])return 0;
    otherCount+=input[i];
  }
  if(!otherCount)return null;
  const envelope=len=>{
    let k=0;
    v[0]=0;z[0]=-Infinity;z[1]=Infinity;
    for(let i=1;i<len;i++) {
      let j=v[k],s=((f[i]+i*i)-(f[j]+j*j))/(2*(i-j));
      while(s<=z[k]){j=v[--k];s=((f[i]+i*i)-(f[j]+j*j))/(2*(i-j));}
      v[++k]=i;z[k]=s;z[k+1]=Infinity;
    }
  };
  for(let y=0;y<H;y++) {
    for(let x=0;x<W;x++)f[x]=input[y*W+x]?0:1e8;
    envelope(W);
    for(let x=0,k=0;x<W;x++) {
      while(z[k+1]<x)k++;
      result[y*W+x]=(x-v[k])**2+f[v[k]];
    }
  }
  for(let x=0;x<W;x++) {
    for(let y=0;y<H;y++)f[y]=result[y*W+x];
    envelope(H);
    for(let y=0,k=0;y<H;y++) {
      while(z[k+1]<y)k++;
      if(targetMask[y*W+x])nearest=Math.min(nearest,(y-v[k])**2+f[v[k]]);
    }
  }
  return nearest===Infinity?null:Math.sqrt(nearest);
}

export function install({s,GtaError}) {
  const need=(ok,why)=>{if(!ok)throw new GtaError('poseRead: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function names(x,min,max,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x),what+' must be a named map');
    const ns=Object.keys(x);
    need(list(ns,min,max)&&ns.every(id)&&new Set(ns.map(k=>k.toLowerCase())).size===ns.length,what+' needs distinct short names');
    return ns;
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=4800,'input too large or deeply nested');
      if(['number','string','boolean'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }

  function parse(input) {
    fields(input,['pieces','frames','views','focus','boxes','width','height','attach'],'plan');
    const {pieces,frames,views,focus,boxes={},width=128,height=84,attach=true}=input;
    need(whole(width,64,160)&&whole(height,48,100)&&typeof attach==='boolean','invalid viewport size or attachment choice');
    need(list(frames,1,4)&&list(views,1,6)&&list(focus,1,4),'use 1..4 pose times, 1..6 cameras and 1..4 focus parts');
    const readRGB=(val,index)=>{
      need(val===undefined||typeof val==='string'&&/^#[a-f0-9]{6}$/i.test(val),'colour must be #RRGGBB');
      return val===undefined?palette[index%palette.length]:colour(val);
    };
    const ks=names(pieces,1,16,'pieces').sort(),points=new Set();
    const parts=ks.map((k,i)=>{
      const p=pieces[k];
      fields(p,['a','b','radiusM','colour'],k);
      need(id(p.a)&&id(p.b)&&n(p.radiusM,.005,3),'pieces need two known point names and a positive radius');
      points.add(p.a);points.add(p.b);
      return {id:k,...p,rgb:readRGB(p.colour,i)};
    });
    const blocks=names(boxes,0,8,'boxes').sort().map((k,i)=>{
      const b=boxes[k];
      need(!ks.some(x=>x.toLowerCase()===k.toLowerCase()),'box name collides with part');
      fields(b,['min','max','colour'],k);
      need(vec(b.min,3,-250,250)&&vec(b.max,3,-250,250)&&b.min.every((x,j)=>x<b.max[j]),'boxes need ordered world bounds');
      return {id:k,...b,rgb:readRGB(b.colour,ks.length+i)};
    });
    need(parts.length+blocks.length<=18,'use at most 18 combined pieces and boxes');
    let t=-1;
    const pn=[...points];
    for(const f of frames) {
      fields(f,['atMs','points'],'sample');
      fields(f.points,pn,'sample points');
      need(whole(f.atMs,t+1,30000)&&pn.every(k=>vec(f.points[k],3,-250,250)),'each sample needs increasing integer milliseconds and all marked XYZ points');
      t=f.atMs;
    }
    const seen=new Set(),cameras=views.map(v=>{
      fields(v,['id','pos','target','fov','up'],'camera');
      const {id:name,pos,target,fov,up=[0,0,1]}=v;
      need(id(name)&&!seen.has(name.toLowerCase())&&vec(pos,3,-250,250)&&vec(target,3,-250,250)&&vec(up,3,-5,5)&&
        n(fov,10,130)&&norm(sub(target,pos))>.01&&norm(up)>.01,'camera needs distinct id, valid view and FOV');
      seen.add(name.toLowerCase());
      const f=unit(sub(target,pos)),r0=cross(f,unit(up));
      need(norm(r0)>1e-4,'vertical or near-parallel up needs another authored up vector');
      const r=unit(r0),u=cross(r,f),slope=Math.tan(fov*Math.PI/360);
      return {id:name,pos,f,r,u,slope};
    });
    const all=[...ks,...blocks.map(x=>x.id)],checks=[],used=new Set();
    for(const q of focus) {
      fields(q,['part','minPixels','minVisible','apart','minGapPx'],'focus entry');
      const {part,minPixels=8,minVisible=.62,apart=[],minGapPx=2}=q;
      need(ks.includes(part)&&!used.has(part)&&whole(minPixels,1,width*height)&&n(minVisible,0,1)&&n(minGapPx,0,20)&&
        list(apart,0,4)&&new Set(apart).size===apart.length&&apart.every(k=>all.includes(k)&&k!==part),
        'focus needs a unique modeled part, valid pixel/fraction limits and named comparison pieces');
      used.add(part);checks.push({part,i:all.indexOf(part),minPixels,minVisible,apart:apart.map(k=>all.indexOf(k)),minGapPx});
    }
    return {parts,blocks,frames,cameras,checks,width,height,attach};
  }

  function imageFrame(m,cam,f,render=false) {
    const {parts,blocks,checks,width:W,height:H}=m,N=W*H;
    const shapes=parts.map(p=>({id:p.id,rgb:p.rgb,...capsule(cam.pos,f.points[p.a],f.points[p.b],p.radiusM)}))
      .concat(blocks.map(b=>({id:b.id,rgb:b.rgb,kind:'box',min:sub(b.min,cam.pos),max:sub(b.max,cam.pos),
        inside:cam.pos.every((x,i)=>x>b.min[i]&&x<b.max[i])})));
    const isolate=shapes.map(()=>new Uint8Array(N)),visible=shapes.map(()=>new Uint8Array(N)),
      counts=shapes.map(()=>({projected:0,seen:0,tied:0})),hits=new Float64Array(shapes.length),d=[0,0,0];
    const rgb=render?Buffer.alloc(N*3):null;
    const {f:forward,r,u,slope}=cam,aspect=W/H;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++) {
      const sy=(1-2*(y+.5)/H)*slope,sx=(2*(x+.5)/W-1)*slope*aspect,j=y*W+x;
      for(let k=0;k<3;k++)d[k]=forward[k]+r[k]*sx+u[k]*sy;
      const dd=dot(d,d);
      let best=Infinity,first=-1;
      for(const [k,q] of shapes.entries()) {
        const h=q.kind==='box'?hitBox(q,d):hitCaps(q,d[0],d[1],d[2],dd);
        hits[k]=h;
        if(h!==Infinity){counts[k].projected++;isolate[k][j]=1;}
        if(h<best){best=h;first=k;}
      }
      let ties=0;
      if(first>=0)for(let k=0;k<hits.length;k++)if(Math.abs(hits[k]-best)<=TIE)ties++;
      if(ties===1){counts[first].seen++;visible[first][j]=1;}
      if(ties>1)for(let k=0;k<hits.length;k++)if(Math.abs(hits[k]-best)<=TIE)counts[k].tied++;
      if(render)rgb.set(ties>1?[248,83,207]:first>=0?shapes[first].rgb:[31,29,44],j*3);
    }
    const inside=shapes.filter(x=>x.inside).map(x=>x.id);
    let witness=inside.length?{why:'camera-inside-proxy',atMs:f.atMs,part:inside[0]}:null;
    const focus=checks.map(c=>{
      const q=counts[c.i],fraction=q.projected?q.seen/q.projected:null,
        dist=q.seen&&c.apart.length?gap(visible[c.i],c.apart.map(j=>isolate[j]),W,H):null;
      const reason=q.seen<c.minPixels?['insufficient-visible-pixels',q.seen,c.minPixels]:
        fraction<c.minVisible?['insufficient-visible-fraction',fraction,c.minVisible]:
        dist!==null&&dist<c.minGapPx?['screen-gap',dist,c.minGapPx]:null;
      if(!witness&&reason)witness={why:reason[0],atMs:f.atMs,part:c.part,actual:reason[1],limit:reason[2]};
      return {part:c.part,projected:q.projected,visible:q.seen,behind:q.projected-q.seen-q.tied,tied:q.tied,
        visibleFraction:fraction,gapPx:dist};
    });
    return {report:{atMs:f.atMs,focus,cameraInside:inside},witness,rgb};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{frames,cameras,width,height,attach}=m;
    const candidates=cameras.map(cam=>{
      const rows=frames.map(f=>imageFrame(m,cam,f));
      const witness=rows.find(x=>x.witness)?.witness;
      return {id:cam.id,state:witness?'blocked':'compatible',witness,rows};
    });
    const result=candidates.find(x=>x.state==='compatible'),chosen=result??candidates[0];
    const chosenCamera=cameras.find(x=>x.id===chosen.id);
    let image=null,issue=null,sheet=null;
    if(attach) {
      need(s&&Array.isArray(s.images),'image attachments unavailable');
      const size=s.images.reduce((n,x)=>n+(x.data?.length??0),0);
      if(s.images.length>=12)issue='attachment_count_budget';
      else {
        const columns=Math.min(2,frames.length),w=width*columns,h=(height+LABEL)*Math.ceil(frames.length/columns);
        const pic=Buffer.alloc(w*h*3,24);
        for(const [i,f] of frames.entries()) {
          const ox=(i%columns)*width,oy=Math.floor(i/columns)*(height+LABEL);
          const rgb=imageFrame(m,chosenCamera,f,true).rgb;
          for(let y=0;y<height;y++)rgb.copy(pic,((oy+y+LABEL)*w+ox)*3,y*width*3,(y+1)*width*3);
          banner(pic,w,ox,oy);
        }
        const data=png(w,h,pic).toString('base64');
        if(size+data.length>8*1024*1024)issue='attachment_size_budget';
        else {
          s.images.push({data,mimeType:'image/png',via:'supplied-proxy',title:'Auteur offline pose proxy, not game capture'});
          image=s.images.length;sheet={width:w,height:h,columns};
        }
      }
    }
    return {...flags,state:result?'planned':'blocked',...(result?{picked:result.id}:{}),renderedView:chosen.id,
      viewport:{width,height},image,issue,sheet,choices:candidates.map(({id,state,witness})=>({id,state,...(witness?{witness}:{})})),
      frames:chosen.rows.map(x=>x.report)};
  }
  return {globals:{poseRead:{plan}}};
}
