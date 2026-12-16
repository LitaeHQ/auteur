// Authored 2D stabilization / moving-target alignment with a continuous crop proof.
import {isProxy} from 'node:util/types';

const tags=['picture stabilization','crop reserve','moving target','plate alignment','parallax checks','roll','similarity warp'];
const ex=`const marks={top:"fit",left:"fit",right:"fit",low:"check",check:"check"};
const goal={top:[480,260],left:[270,500],right:[730,530],low:[550,730],check:[380,350]};
const p=imageStabilize.plan({size:[1000,1000],marks,keys:[
  {frame:0,source:goal,target:goal},
  {frame:16,source:Object.fromEntries(Object.entries(goal).map(([k,[x,y]])=>[k,[x+70,y+40]])),
    target:Object.fromEntries(Object.entries(goal).map(([k,[x,y]])=>[k,[x+30,y]]))}
],output:{aspect:1,minRetained:.88}});`;
export const api=[{
  name:'imageStabilize.plan',sig:'imageStabilize.plan({size,marks,keys,output?,maxFitPx=.75,maxCheckPx=.75,scaleRange=[.5,2]})',
  returns:'{state:"planned"|"blocked",reason?,crop?,keys?,witness?,visualConfirmed:null,executed:false}',
  required:['state','source','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Fit one non-reflecting 2D similarity per authored key, then check independent marks and certify a common crop through all interpolated transforms. Desired marks can retain deliberate camera motion. Reports possible exposed source edges, not actual image stabilization or game evidence. See docs/image-stabilize.md.',
},{
  name:'imageStabilize.frame',sig:'imageStabilize.frame(originalPlan,atFrame)',
  returns:'{state:"modeled",matrix,inverse,crop,atFrame,visualConfirmed:null,executed:false}',
  required:['state','matrix','inverse','crop','visualConfirmed'],tags,example:ex+'return imageStabilize.frame(p,8)',
  summary:'Offline. Scrub the original authored similarity in native continuous pixel coordinates, with exact inverse and shared certified crop. Pixel rows are not read or rendered.',
}];

const flags={source:'authored-image-similarity',visualConfirmed:null,executed:false,runtimeCamera:null,
  limits:'A 2D similarity on supplied marks and declared interpolation only. No footage, lens change, occlusion, parallax correction, pixel operation or live camera.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const norm=x=>Math.hypot(...x),rad=Math.PI/180,edgeTol=1e-8,fix=[1e9,1e9,1e6,1e6];
const mul=([a,b],[c,d])=>[a*c,a*d+b*c,b*d];
const sum=(a,b,scale=1)=>a.map((v,i)=>v+b[i]*scale);
const evalAt=([a,b,c],t)=>a+t*(b+t*c);
function extremum(q,sign=1) {
  const z=-q[1]/(2*q[2]),rows=[{t:0,v:q[0]},{t:1,v:evalAt(q,1)}];
  if(sign*q[2]>0&&z>0&&z<1)rows.push({t:z,v:evalAt(q,z)});
  return rows.reduce((a,b)=>sign*b.v<sign*a.v?b:a);
}
function native([a,b,tx,ty],[x,y]){return [a*x-b*y+tx,b*x+a*y+ty];}
function den(a,b){return sum(mul(a,a),mul(b,b));}
function pairs(a,b){return a.map((v,i)=>[v,b[i]-v]);}

// A fixed crop corner transformed back to any interpolated source is
// rational quadratic in time. Positive determinant lets us multiply its
// four rectangle inequalities through and check exact polynomial extrema.
function cropProof(seg,half,centre,width,height) {
  let worst=Infinity,witness;
  for(const s of seg){
    const [[a,da],[b,db],tx,ty]=pairs(s.from.M,s.to.M),A=[a,da],B=[b,db],D=den(A,B);
    for(const sx of [-1,1])for(const sy of [-1,1]){
      const x=[centre[0]+width/2*sx-tx[0],-tx[1]],y=[centre[1]+height/2*sy-ty[0],-ty[1]],
        X=sum(mul(A,x),mul(B,y)),Y=sum(mul(A,y),mul(B,x),-1);
      for(const [edge,n,p,sign] of [
        ['left',X,half[0],1],['right',X,half[0],-1],['top',Y,half[1],1],['bottom',Y,half[1],-1],
      ]){
        const q=sum(D.map(v=>v*p),n,sign),z=extremum(q);
        const em=z.v/evalAt(D,z.t);
        if(em<worst){
          worst=em;witness={edge,corner:[sx<0?'left':'right',sy<0?'top':'bottom'],
            segment:[s.from.frame,s.to.frame],atFrame:s.from.frame+(s.to.frame-s.from.frame)*z.t,marginPx:em};
        }
      }
    }
  }
  return {ok:worst>=-edgeTol,witness};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('imageStabilize: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function fit(ids,source,target,half){
    const avg=(o,k)=>ids.reduce((sum,id)=>sum+o[id][k],0)/ids.length;
    const C=[avg(source,0),avg(source,1)],T=[avg(target,0),avg(target,1)];
    let xx=0,yy=0,xy=0,xx2=0,yy2=0,xy2=0,A=0,B=0;
    for(const id of ids){
      const [x,y]=sub(source[id],C),[u,v]=sub(target[id],T);
      xx+=x*x;yy+=y*y;xy+=x*y;xx2+=u*u;yy2+=v*v;xy2+=u*v;
      A+=x*u+y*v;B+=x*v-y*u;
    }
    const quality=(x,y,z)=>Math.sqrt(Math.max(0,(x+y-Math.hypot(x-y,2*z))/(2*ids.length)));
    const spread=[quality(xx,yy,xy),quality(xx2,yy2,xy2)];
    if(Math.min(...spread)<8)return {reason:'insufficient-two-axis-mark-spread',spread};
    const a=A/(xx+yy),b=B/(xx+yy),[x,y]=sub(C,half),[u,v]=sub(T,half);
    return {M:[a,b,u-a*x+b*y,v-b*x-a*y],spread};
  }

  function plan(input) {
    const {size,marks,keys,output={},maxFitPx=.75,maxCheckPx=.75,scaleRange=[.5,2]}=
      fields(input,['size','marks','keys','output','maxFitPx','maxCheckPx','scaleRange'],'plan');
    need(tuple(size,2,64,8192)&&copy(size).every(Number.isInteger),'size must be integer native dimensions 64..8192');
    need(num(maxFitPx,.001,50)&&num(maxCheckPx,.001,50)&&tuple(scaleRange,2,.1,5),'need bounded residuals and transform scale range');
    const [minScale,maxScale]=copy(scaleRange);need(minScale<=maxScale,'scaleRange must be ordered');
    const dims=copy(size),half=dims.map(v=>v/2),M=fields(marks,null,'marks'),ids=Object.keys(M).sort();
    need(num(ids.length,5,24)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length&&
      ids.every(k=>M[k]==='fit'||M[k]==='check'),'marks need 5..24 distinct simple names with fit/check use');
    const fitted=ids.filter(k=>M[k]==='fit'),checks=ids.filter(k=>M[k]==='check');
    need(fitted.length>=3&&checks.length>=2,'need at least three fit and two distinct check marks');
    const {aspect:d=dims[0]/dims[1],center=[.5,.5],minRetained=.7}=fields(output,['aspect','center','minRetained'],'output');
    need(num(d,.4,4)&&tuple(center,2,.02,.98)&&num(minRetained,.02,1),'output needs aspect .4..4, near-interior center and minRetained .02..1');
    const centre=copy(center).map((v,i)=>(v-.5)*dims[i]);
    const H=Math.min(2*(half[0]-Math.abs(centre[0]))/d,2*(half[1]-Math.abs(centre[1]))),W=H*d;
    need(range(keys,1,16),'need 1..16 keys');
    let last=-1;
    const accepted=[];
    const block=(reason,extra)=>({...flags,state:'blocked',reason,...extra});
    function points(v,label) {
      const o=fields(v,ids,label);
      const p=values(ids,id=>{
        need(tuple(o[id],2,0,8192),id+' needs a supplied pixel in '+label);
        const r=copy(o[id]);need(r.every((v,k)=>v<=dims[k]),id+' lies outside the declared image');return r;
      });
      for(let i=0;i<ids.length;i++)for(let j=0;j<i;j++)
        need(norm(sub(p[ids[i]],p[ids[j]]))>=.05,label+' duplicates a mark');
      return p;
    }
    for(const k of copy(keys)){
      const {frame,source,target}=fields(k,['frame','source','target'],'key');
      need(Number.isInteger(frame)&&num(frame,0,100000)&&(last<0?frame===0:frame>last),'key frames must start at zero and strictly increase');
      last=frame;
      const A=points(source,'source marks'),B=points(target,'target marks'),q=fit(fitted,A,B,half);
      if(!q.M)return block(q.reason,{frame,spreadPx:q.spread});
      const fixed=q.M.map((v,i)=>Math.round(v*fix[i])),Mprecise=fixed.map((n,i)=>n/fix[i]);
      const errors=ids.map(id=>{
        const target=sub(B[id],half),source=sub(A[id],half),
          residual=norm(sub(native(Mprecise,source),target));
        return {id,use:M[id],residualPx:residual};
      });
      const worst=use=>errors.filter(r=>r.use===use).reduce((a,b)=>b.residualPx>a.residualPx?b:a);
      const fitError=worst('fit'),checkError=worst('check');
      if(fitError.residualPx>maxFitPx+edgeTol||checkError.residualPx>maxCheckPx+edgeTol)
        return block(fitError.residualPx>maxFitPx+edgeTol?'fit-residual':'withheld-residual',{frame,fitError,checkError});
      accepted.push({frame,M:Mprecise,fixed,scale:Math.hypot(Mprecise[0],Mprecise[1]),angleDeg:Math.atan2(Mprecise[1],Mprecise[0])/rad,
        spreadPx:q.spread,fitError,checkError});
    }
    const seg=accepted.length<2?[{from:accepted[0],to:accepted[0]}]:
      accepted.slice(1).map((to,i)=>({from:accepted[i],to}));
    for(const s of seg){
      const [a,b]=pairs(s.from.M,s.to.M),q=den(a,b),
        lo=extremum(q),hi=extremum(q,-1);
      const bad=lo.v<minScale**2-edgeTol?lo:hi.v>maxScale**2+edgeTol?hi:null;
      if(bad)return block('continuous-scale-limit',{
        witness:{segment:[s.from.frame,s.to.frame],atFrame:s.from.frame+(s.to.frame-s.from.frame)*bad.t,
          scale:Math.sqrt(Math.max(0,bad.v)),scaleRange:[minScale,maxScale]}});
    }
    const check=k=>cropProof(seg,half,centre,k*W,k*H),requested=check(minRetained);
    let lo=0,hi=1;
    if(check(1).ok)lo=1;
    else if(check(0).ok)for(let i=0;i<44;i++){
      const m=(lo+hi)/2;
      if(check(m).ok)lo=m;
      else hi=m;
    }
    if(!requested.ok)return block('exposed-source-edge',{minimum:minRetained,maxRetained:lo,witness:requested.witness});
    const keep=Math.max(lo,minRetained),w=W*keep,h=H*keep,crop={
      x:centre[0]+half[0]-w/2,y:centre[1]+half[1]-h/2,width:w,height:h,aspect:d,retained:keep,
    };
    const safeMicroPx=[Math.ceil(crop.x*1e6+.1),Math.ceil(crop.y*1e6+.1),
      Math.floor((crop.x+crop.width)*1e6-.1),Math.floor((crop.y+crop.height)*1e6-.1)];
    const out={...flags,state:'planned',size:[...dims],crop:{...crop},safeMicroPx,
      keyDivisors:[...fix],keys:structuredClone(accepted),witness:check(keep).witness};
    saved.set(out,{keys:accepted,crop,half});return out;
  }

  function frame(original,atFrame) {
    const s=saved.get(original);need(s,'frame needs the original successful imageStabilize plan');
    need(num(atFrame,0,s.keys.at(-1).frame),'atFrame outside the modeled interval');
    const i=s.keys.findIndex(k=>k.frame>=atFrame),b=s.keys[i],a=s.keys[Math.max(0,i-1)],f=i===0?0:(atFrame-a.frame)/(b.frame-a.frame);
    const [u,v,tx,ty]=mix(a.M,b.M,f),w=u*u+v*v,[x,y]=s.half;
    const p=tx+x-u*x+v*y,q=ty+y-v*x-u*y;
    const matrix=[u,-v,p,v,u,q,0,0,1],
      inverse=[u/w,v/w,(-u*p-v*q)/w,-v/w,u/w,(v*p-u*q)/w,0,0,1];
    const clean=x=>x===0?0:x;
    return {...flags,state:'modeled',atFrame,matrix:matrix.map(clean),inverse:inverse.map(clean),crop:{...s.crop}};
  }
  return {globals:{imageStabilize:{plan,frame}}};
}
