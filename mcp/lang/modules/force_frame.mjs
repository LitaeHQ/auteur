// Match authored foreground/background marks over a continuous translation rail.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const tags=['forced perspective','miniature alignment','matched scenic layers','rail camera','in-camera illusion','pixel tolerance','depth-separated match'];
const demo=`const align=[1.1,-.8,1.3];
const pair=(n,k)=>({near:n,far:n.map((x,i)=>align[i]+k*(x-align[i]))});
const p=forceFrame.solve({
  rail:{start:[-.4,-1.7,1.3],end:[2.6,.1,1.3]},
  camera:{rotDeg:[0,0,0],fov:48,raster:[1920,1080]},
  pairs:{
    sill:pair([.5,4.2,1.2],3),
    lintel:pair([-.3,4.3,1.7],3),
    flag:pair([1.5,4.6,2.1],2.65)
  },tolerancePx:[1.5,1.5]
});`;
export const api=[
  {name:'forceFrame.solve',sig:'forceFrame.solve({rail,camera,pairs,protect?,tolerancePx?,minLayerGapM?,depthM?,preferT?})',
    returns:'{state:"planned"|"blocked",reason?,validRail?,matchingRail?,best?,executed:false,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo+'return p',
    summary:'Offline. Solve continuous camera rail intervals that superimpose several authored near/far screen marks while preserving framing and real depth order. Returns best minimax eye even when a pixel tolerance cannot be met. See docs/force-frame.md.'},
  {name:'forceFrame.frame',sig:'forceFrame.frame(originalSolve,t=best.t)',
    returns:'{state:"modeled",view,pairs,t,score,visualConfirmed:null}',
    required:['state','view','pairs','visualConfirmed'],tags,example:demo+'return forceFrame.frame(p)',
    summary:'Offline. Inspect pixel offsets, separate near/far projections and depth order for an eye within the original structurally safe rail.'},
  {name:'forceFrame.preview',sig:'forceFrame.preview(originalSolve,{pair?,referenceT?,width?,height?,attach?}={})',
    returns:'{state:"proxy_rendered",review,order,pair,visualConfirmed:null}',
    required:['state','review','order','visualConfirmed'],tags,example:demo+'return forceFrame.preview(p,{pair:"lintel"})',
    summary:'Offline. Render four isolated proxy mark tiles: near/far at a reference eye and near/far at the solution. A match is model alignment, not an occlusion, composited film image or game result.'}
];
const flags={source:'authored-forced-perspective',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Static declared marks/boxes, ideal pinhole, fixed camera orientation and straight translation. No lighting, surface continuity, occlusion, rig clearance, dynamic scene, real framing or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,edge=2e-12,hard=[0,0,1,1],clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const sub=(a,b)=>a.map((x,i)=>x-b[i]),blend=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
const trace=(a,d,t)=>a.map((x,i)=>x-d[i]*t);
const evaluate=([a,b,c],t)=>(a*t+b)*t+c;
const joined=rows=>{
  const out=[];
  for(const [a,b] of rows.sort((a,b)=>a[0]-b[0])){
    if(a>b+edge)continue;
    if(out.length&&a<=out.at(-1)[1]+edge)out.at(-1)[1]=Math.max(out.at(-1)[1],b);
    else out.push([a,Math.max(a,b)]);
  }
  return out;
};
function roots(poly){
  const [a,b,c]=poly;
  if(Math.abs(a)<=1e-16)return Math.abs(b)<=1e-16?[]:[-c/b];
  const d=b*b-4*a*c;
  if(d<-(b*b+Math.abs(4*a*c))*1e-15)return [];
  const s=Math.sqrt(Math.max(0,d)),q=-(b+Math.sign(b||1)*s)/2;
  return q===0?[-b/(2*a)]:[q/a,c/q];
}
function narrow(intervals,poly){
  const m=Math.max(...poly.map(Math.abs));
  if(m===0)return intervals;
  const normalized=poly.map(x=>x/m),all=roots(normalized);
  return joined(intervals.flatMap(([l,h])=>{
    const cut=[l,...all.filter(t=>t>l&&t<h).sort((a,b)=>a-b),h],pass=[];
    for(const t of cut)if(evaluate(normalized,t)<=edge)pass.push([t,t]);
    for(let i=1;i<cut.length;i++)if(evaluate(normalized,(cut[i-1]+cut[i])/2)<=0)
      pass.push([cut[i-1],cut[i]]);
    return pass;
  }));
}
function safe(rail,points,d,g,clip,rect){
  let r=rail;
  for(const p of points){
    const den0=p[2],den1=-d[2];
    r=narrow(r,[0,-den1,clip[0]-den0]);r=narrow(r,[0,den1,den0-clip[1]]);
    for(let i=0;i<2;i++){
      const lo=rect[i]-.5,hi=rect[i+2]-.5;
      r=narrow(r,[0,lo*den1+d[i]*g[i],lo*den0-p[i]*g[i]]);
      r=narrow(r,[0,-d[i]*g[i]-hi*den1,p[i]*g[i]-hi*den0]);
    }
    if(!r.length)break;
  }
  return r;
}
function affine(a,b,d,i){
  return [a[i]*b[2]-b[i]*a[2],d[2]*(b[i]-a[i])+d[i]*(a[2]-b[2])];
}
function congruent(m,level){
  let ranges=m.valid;
  for(const p of m.pairs){
    const [a,b]=[p.nearLocal[2],p.farLocal[2]],dz=m.delta[2];
    const denom=[dz*dz,-(a+b)*dz,a*b];
    for(let i=0;i<2;i++){
      const [x,y]=p.affine[i],weight=m.pixel[i],lim=level*p.tol[i];
      ranges=narrow(ranges,[-lim*denom[0],y*weight-lim*denom[1],x*weight-lim*denom[2]]);
      ranges=narrow(ranges,[-lim*denom[0],-y*weight-lim*denom[1],-x*weight-lim*denom[2]]);
      if(!ranges.length)return ranges;
    }
  }
  return ranges;
}
const nearest=(xs,t)=>xs.reduce((best,[l,h])=>{
  const u=clamp(t,l,h);return best===null||Math.abs(u-t)<Math.abs(best-t)?u:best;
},null);
const contains=(xs,t)=>xs.some(([a,b])=>t>=a-edge&&t<=b+edge);
function measure(m,t){
  const points=Object.fromEntries(m.pairs.map(row=>{
    const a=trace(row.nearLocal,m.delta,t),b=trace(row.farLocal,m.delta,t),
      g=m.g,uv=v=>v.slice(0,2).map((x,i)=>.5+g[i]*x/v[2]);
    const na=uv(a),fa=uv(b),offsetPx=na.map((x,i)=>(x-fa[i])*m.raster[i]);
    return [row.id,{nearUV:na,farUV:fa,offsetPx,depthM:[a[2],b[2]],tolerancePx:row.tol,
      score:Math.max(...offsetPx.map((x,i)=>Math.abs(x)/row.tol[i]))}];
  }));
  const ranking=Object.keys(points).sort((a,b)=>points[b].score-points[a].score||(a<b?-1:1));
  return {points,score:points[ranking[0]].score,witness:ranking[0]};
}

export function install({GtaError,globals}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('forceFrame: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  function named(x,lo,hi,label){
    const row=fields(x,null,label),ids=Object.keys(row).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple IDs');
    return ids.map(id=>[id,row[id]]);
  }
  function rectangle(x,label){
    const r=vector(x??hard,4,0,1,label);need(r[0]<r[2]&&r[1]<r[3],label+' needs positive area');return r;
  }
  const xyz=(v,label)=>vector(v,3,-10000,10000,label);
  function solve(input){
    const x=fields(input,['rail','camera','pairs','protect','tolerancePx','minLayerGapM','depthM','preferT'],'solve'),
      rail=fields(x.rail,['start','end','allowed'],'rail'),cam=fields(x.camera,['rotDeg','fov','raster'],'camera');
    const start=xyz(rail.start,'rail start'),end=xyz(rail.end,'rail end'),lengthM=Math.hypot(...sub(start,end));
    need(num(lengthM,.001,500),'rail length must be .001..500 m');
    const rotDeg=vector(cam.rotDeg,3,-360,360,'camera rotation'),raster=vector(cam.raster,2,64,16000,'raster'),
      {fov}=cam,aspect=raster[0]/raster[1],prefer=x.preferT??.5,minGap=x.minLayerGapM??.1;
    need(raster.every(Number.isInteger)&&num(aspect,.4,4)&&num(fov,10,130)&&num(prefer,0,1)&&num(minGap,.005,500),
      'invalid camera geometry, preferred t or minLayerGapM');
    const depth=vector(x.depthM??[.05,500],2,.05,500,'depthM');
    need(depth[0]<depth[1],'depthM must increase');
    const allowed=joined(list(rail.allowed??[[0,1]],1,24,'allowed rail spans').map(v=>{
      const r=vector(v,2,0,1,'allowed span');need(r[0]<=r[1],'allowed span must be ordered');return r;
    }));
    const g=[1/aspect,1].map(a=>a/(2*Math.tan(fov*rad/2))),pixel=g.map((a,i)=>a*raster[i]),
      basis={pos:start,...axesFromRotation(rotDeg)},local=w=>{const [r,d,z]=toLocal(basis,w);return [r,-z,d];},
      delta=local(end),common=vector(x.tolerancePx??[1,1],2,.02,1000,'tolerancePx');
    const pairs=named(x.pairs,1,16,'pairs').map(([id,v])=>{
      const q=fields(v,['near','far','safe','tolerancePx'],id);
      const near=xyz(q.near,id+' near'),far=xyz(q.far,id+' far'),nearLocal=local(near),farLocal=local(far);
      return {id,near,far,nearLocal,farLocal,safe:rectangle(q.safe,id+' safe'),
        tol:vector(q.tolerancePx??common,2,.02,1000,id+' tolerancePx'),
        affine:[affine(nearLocal,farLocal,delta,0),affine(nearLocal,farLocal,delta,1)]};
    });
    let valid=allowed;
    for(const q of pairs){
      const gap=q.farLocal[2]-q.nearLocal[2];
      if(gap<minGap-edge)return {...flags,state:'blocked',reason:'layer-depth-order',witness:q.id,depthGapM:gap};
      valid=safe(valid,[q.nearLocal,q.farLocal],delta,g,depth,q.safe);
      if(!valid.length)return {...flags,state:'blocked',reason:'marker-safe-frame-or-depth',witness:q.id};
    }
    if(x.protect!==undefined) for(const [k,v] of named(x.protect,0,12,'protect')){
      const q=fields(v,['pos','min','max','rotDeg','safe'],k);
      const frame={pos:xyz(q.pos,k+' center'),...axesFromRotation(vector(q.rotDeg??[0,0,0],3,-360,360,k+' box rotation'))},
        a=vector(q.min,3,-100,100,k+' min'),b=vector(q.max,3,-100,100,k+' max');
      need(a.every((v,i)=>v<=b[i]),k+' bounds must be ordered');
      valid=safe(valid,obbCorners(frame,a,b).map(local),delta,g,depth,rectangle(q.safe,k+' safe'));
      if(!valid.length)return {...flags,state:'blocked',reason:'protected-box-safe-frame-or-depth',witness:k};
    }
    const model={valid,delta,g,pixel,raster,pairs,start,end,rotDeg,fov,aspect,basis};
    const matching=congruent(model,1),t0=nearest(valid,prefer);
    let hi=measure(model,t0).score,lo=0;
    for(let j=0;j<52;j++){
      const mid=(lo+hi)/2;if(congruent(model,mid).length)hi=mid;else lo=mid;
    }
    const nearOptimal=congruent(model,hi+1e-9);
    const t=nearest(nearOptimal,prefer)??t0,chosen=measure(model,t),state=matching.length&&chosen.score<=1+1e-7?'planned':'blocked';
    const out=structuredClone({...flags,state,reason:state==='planned'?null:'pixel-tolerances-do-not-intersect',
      validRail:valid,matchingRail:matching,railLengthM:lengthM,best:{t,pos:blend(start,end,t),score:chosen.score,witness:chosen.witness}});
    saved.set(out,{...model,best:t,prefer});
    return out;
  }
  function original(p){
    const r=saved.get(p);need(r,'expected original solve with a structurally safe rail');return r;
  }
  function frame(p,t){
    const m=original(p),u=t??m.best;
    need(num(u,0,1)&&contains(m.valid,u),'t is outside the structurally safe modeled rail');
    const q=measure(m,u);
    return structuredClone({...flags,state:'modeled',t:u,view:{pos:blend(m.start,m.end,u),rotDeg:m.rotDeg,fov:m.fov},
      pairs:q.points,score:q.score,witness:q.witness});
  }
  function preview(p,options={}){
    const m=original(p),o=fields(options,['pair','referenceT','width','height','attach'],'preview'),
      {pair=m.pairs[0].id,width=256,height=144,attach=true}=o,row=m.pairs.find(k=>k.id===pair);
    need(row&&typeof attach==='boolean','preview needs an authored pair and boolean attach');
    need(Number.isInteger(width)&&num(width,96,320)&&Number.isInteger(height)&&num(height,64,180)&&
      Math.abs(width/height-m.aspect)<edge,'preview viewport aspect must equal source raster');
    const boundaries=m.valid.flat(),away=boundaries.reduce((a,b)=>Math.abs(b-m.best)>Math.abs(a-m.best)?b:a),
      first=frame(p,o.referenceT??away),last=frame(p);
    const marks=last.pairs[pair],radii=marks.depthM.map(d=>clamp(d*Math.tan(m.fov*rad/2)*.025,.002,2));
    const boxes=Object.fromEntries(['near','far'].map((k,i)=>[k,{pos:row[k],min:[-radii[i],-.001,-radii[i]],
      max:[radii[i],.001,radii[i]],rotDeg:m.rotDeg,colour:i?'#ef9f51':'#56b2f6'}]));
    const frames=[first,last].flatMap(f=>{
      const behind=f.view.pos.map((v,i)=>v-m.basis.forward[i]*3);
      return [{view:f.view,poses:{far:{pos:behind}}},{view:f.view,poses:{near:{pos:behind}}}];
    }).map((q,i)=>({...q,atS:i}));
    const review=globals.playblast.sheet({boxes,frames,width,height,columns:2,focus:['near','far'],attach});
    return {...flags,state:'proxy_rendered',pair,t:[first.t,last.t],order:['reference near','reference far','solved near','solved far'],review};
  }
  return {globals:{forceFrame:{solve,frame,preview}}};
}
