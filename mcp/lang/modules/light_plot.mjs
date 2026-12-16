// Finite rectangular emitters and point receivers, on two authored ray grids.
// This models diffuse transfer only. No game, meter, file or camera calls.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['light plot','softbox','lighting design','key fill','fixture placement','light spill','matte reflectance','cue handoff'];
const ex=`const p=lightPlot.plan({
  patches:{
    face:{pos:[0,0,1.3],normal:[0,-1,0],albedo:[.8,.7,.6],ambient:[.03,.03,.03]},
    wall:{pos:[2,0,1.3],normal:[0,-1,0],albedo:[.7,.7,.7],ambient:[.03,.03,.03]}
  },
  fixtures:{key:{draw:1,levels:[0,.5,1],options:{
    frontal:{center:[0,-2,1.3],normal:[0,1,0],right:[1,0,0],sizeM:[1,1],rgb:[1,.9,.75]},
    high:{center:[-.5,-2,3],normal:[0,1,0],right:[1,0,0],sizeM:[1,1],rgb:[1,.9,.75]}
  }}},
  targets:{face:{min:[.12,.10,.08],max:[.24,.22,.20]},wall:{min:[0,0,0],max:[.09,.09,.09]}},
  contrast:[{bright:"face",dark:"wall",ratio:[1.6,4.0]}],
});`;
export const api=[{
  name:'lightPlot.plan',sig:'lightPlot.plan({patches,fixtures,blockers?,targets?,contrast?,maxDraw?,samples=3})',
  returns:'{state:"planned"|"blocked",source,choice?,patches?,cueModel?,rejections,executed:false,visualConfirmed:null}',
  required:['state','source','rejections','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Rank authored rectangular fixture options and discrete dimmers against RGB bands, luminance ratios and a draw budget. Model emitter and receiver orientation, oriented blockers and a coarse/fine emitter grid. Export a linear patch response to lightCue. No actual photometry, image appearance, game lighting or fixture control. See docs/light-plot.md.',
},{
  name:'lightPlot.response',sig:'lightPlot.response(originalPlan,fixture,option,patch)',
  returns:'{state:"modeled"|"excluded",full?,samples?,source,executed:false,visualConfirmed:null}',
  required:['state','source','visualConfirmed'],tags,
  example:ex+'return lightPlot.response(p,"key","frontal","face")',
  summary:'Offline. Inspect one sampled full-output fixture response (both grids and occlusion counts) from the original plan, even when no arrangement passed. Does not read real light or promise a continuous penumbra.',
}];
const flags={source:'authored-diffuse-light-plot',visualConfirmed:null,runtimeLights:null,executed:false,
  limits:'Direct diffuse responses on supplied points from sampled rectangular emitters and opaque model boxes. No indirect light, material/view response, physical luminance, game or real measurement.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const map=(keys,fn)=>Object.fromEntries(keys.map((k,i)=>[k,fn(k,i)]));
const norm=x=>Math.hypot(...x);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scale=(a,k)=>a.map(v=>v*k),delta=(a,b)=>a.map((v,i)=>v-b[i]);
const Y=[.2126,.7152,.0722],eps=1e-10,refCap=2,comboCap=50000;
const rounded=v=>+v.toFixed(7);

function segmentHits(from,end,box) {
  const local=toLocal(box.frame,from),p=toLocal(box.frame,end),d=delta(p,local);
  let lo=1e-7,hi=1-1e-7;
  for(let i=0;i<3;i++){
    if(Math.abs(d[i])<1e-11){
      if(local[i]<box.min[i]||local[i]>box.max[i])return false;
    }else{
      const a=(box.min[i]-local[i])/d[i],b=(box.max[i]-local[i])/d[i];
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
      if(lo>hi)return false;
    }
  }
  return true;
}
function integrate(light,receiver,boxes,n) {
  const {center,right,up,normal,sizeM,rgb}=light,area=sizeM[0]*sizeM[1]/(n*n);
  let transport=0,shadowed=0,backfacing=0,clear=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const u=((i+.5)/n-.5)*sizeM[0],v=((j+.5)/n-.5)*sizeM[1],
      p=center.map((a,k)=>a+right[k]*u+up[k]*v),r=delta(p,receiver.pos),d=norm(r);
    if(d<.05)return {reason:'quadrature-point-too-close'};
    const cosineR=dot(r,receiver.normal)/d,cosineE=-dot(r,normal)/d;
    if(cosineR<=0||cosineE<=0){backfacing++;continue;}
    if(boxes.some(b=>segmentHits(receiver.pos,p,b))){shadowed++;continue;}
    clear++;
    transport+=area*cosineR*cosineE/(d*d);
  }
  return {rgb:rgb.map((v,k)=>receiver.albedo[k]*v*transport),clear,shadowed,backfacing,side:n};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('lightPlot: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function names(x,lo,hi,label){
    const o=fields(x,null,label),ids=Object.keys(o).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple names');
    return {o,ids};
  }
  function triple(x,lo,hi,label){
    need(tuple(x,3,lo,hi),label+' needs three bounded coordinates');return copy(x);
  }
  function unit(x,label){
    const a=triple(x,-100,100,label),n=norm(a);need(n>1e-7,label+' must be nonzero');return scale(a,1/n);
  }
  function plan(input) {
    const {patches,fixtures,blockers={},targets={},contrast=[],samples=3,maxDraw:cap}=
      fields(input,['patches','fixtures','blockers','targets','contrast','samples','maxDraw'],'plan');
    need(Number.isInteger(samples)&&num(samples,2,7),'samples must be 2..7 per emitter side');
    const {o:P,ids:roles}=names(patches,1,6,'patches'),{o:F,ids:lanes}=names(fixtures,1,5,'fixtures');
    const surf=map(roles,id=>{
      const {pos,normal,albedo,ambient=[0,0,0]}=fields(P[id],['pos','normal','albedo','ambient'],id+' patch');
      return {pos:triple(pos,-10000,10000,id+' pos'),normal:unit(normal,id+' normal'),
        albedo:triple(albedo,0,1,id+' albedo'),ambient:triple(ambient,0,2,id+' ambient')};
    });
    const bb=names(blockers,0,12,'blockers');
    const boxes=bb.ids.map(id=>{
      const b=fields(bb.o[id],['min','max','frame'],id+' blocker'),f=fields(b.frame,['pos','rot'],id+' frame');
      const min=triple(b.min,-100,100,id+' min'),max=triple(b.max,-100,100,id+' max');
      need(min.every((v,k)=>max[k]-v>=.001),id+' needs increasing local box extents');
      const frame={pos:triple(f.pos,-10000,10000,id+' position'),...axesFromRotation(triple(f.rot,-360,360,id+' rotation'))};
      for(const p of roles){
        const q=toLocal(frame,surf[p].pos);
        need(q.some((v,i)=>v<=min[i]||v>=max[i]),p+' patch lies inside blocker '+id);
      }
      return {min,max,frame};
    });
    const T=names(targets,0,6,'targets'),bands=T.ids.map(id=>{
      need(roles.includes(id),id+' target needs a declared patch');
      const t=fields(T.o[id],['min','max'],id+' band'),
        min=triple(t.min,0,12,id+' lower band'),max=triple(t.max,0,12,id+' upper band');
      need(min.every((v,i)=>v<=max[i]),id+' target band is reversed');
      return {id,min,max};
    });
    need(range(contrast,0,8),'contrast needs 0..8 constraints');
    const C=copy(contrast).map(r=>{
      const {bright,dark,ratio}=fields(r,['bright','dark','ratio'],'contrast');
      need(roles.includes(bright)&&roles.includes(dark)&&bright!==dark,'contrast needs distinct supplied patches');
      need(tuple(ratio,2,0,100)&&own(ratio,0).value<=own(ratio,1).value,'ratio needs ordered 0..100 bounds');
      return {bright,dark,ratio:copy(ratio)};
    });
    need(bands.length+C.length>0,'supply at least one target or contrast');
    let combinations=1,cueCombinations=1;
    const excluded=[],record=new Map();
    const groups=lanes.map(id=>{
      const {draw,levels,options}=fields(F[id],['draw','levels','options'],id+' fixture');
      need(num(draw,.01,100)&&range(levels,1,5),'draw .01..100 and 1..5 levels required');
      const values=copy(levels);
      need(values[0]===0&&values.every((v,i)=>num(v,0,1)&&(!i||v-values[i-1]>1e-6)),
        id+' levels must start at zero and strictly increase in 0..1');
      cueCombinations*=values.length;
      const O=names(options,1,4,id+' options'),out=[];
      for(const k of O.ids) {
        const {center,normal,right,sizeM,rgb}=fields(O.o[k],['center','normal','right','sizeM','rgb'],id+'.'+k);
        const n=unit(normal,k+' normal'),a=unit(right,k+' right');
        need(Math.abs(dot(n,a))<1e-7&&tuple(sizeM,2,.02,20),k+' requires perpendicular axes and sizeM .02..20 m');
        const q={center:triple(center,-10000,10000,k+' center'),normal:n,right:a,up:cross(a,n),
          sizeM:copy(sizeM),rgb:triple(rgb,0,100,k+' relative radiance')};
        const responses=map(roles,r=>{
          const p=surf[r],d=delta(p.pos,q.center),close=Math.hypot(dot(d,n),
            Math.max(0,Math.abs(dot(d,a))-q.sizeM[0]/2),Math.max(0,Math.abs(dot(d,q.up))-q.sizeM[1]/2));
          if(close<.05)return {state:'excluded',reason:'receiver-too-close-to-emitter'};
          const c=integrate(q,p,boxes,samples),f=integrate(q,p,boxes,samples*2+1);
          if(c.reason||f.reason)return {state:'excluded',reason:c.reason??f.reason};
          const min=f.rgb.map((v,j)=>Math.min(v,c.rgb[j])),max=f.rgb.map((v,j)=>Math.max(v,c.rgb[j]));
          if(max.some(v=>v>refCap))return {state:'excluded',reason:'response-outside-cue-range',coarse:c,fine:f};
          return {state:'modeled',full:[min,max],coarse:c,fine:f};
        });
        record.set(id+'|'+k,responses);
        const fail=roles.find(r=>responses[r].state!=='modeled');
        if(fail){excluded.push({fixture:id,option:k,patch:fail,why:responses[fail].reason});continue;}
        out.push({id:k,fixture:id,center:[...q.center],response:responses});
      }
      combinations*=out.length*values.length;
      return {id,draw,levels:values,options:out};
    });
    need(cueCombinations<=1024,'fixture level combinations may not exceed lightCue limit 1024');
    need(combinations<=comboCap,'more than '+comboCap+' candidate dimmer combinations; narrow option lists');
    const maxDraw=cap??groups.reduce((sum,g)=>sum+g.draw,0);
    need(num(maxDraw,0,500),'maxDraw must be 0..500 modeled units');
    const rejections={draw:0,'rgb-low':0,'rgb-high':0,'contrast-undefined':0,'contrast-low':0,'contrast-high':0};
    let checked=0,best=null,nearest=null;
    const codes=[],ambient=map(roles,r=>surf[r].ambient);
    function judge(draw){
      checked++;
      const bounds=map(roles,r=>[[...ambient[r]],[...ambient[r]]]),fine=map(roles,r=>[...ambient[r]]);
      for(const {option:o,level:l} of codes)for(const r of roles){
        const a=o.response[r];
        for(let i=0;i<3;i++){
          bounds[r][0][i]+=l*a.full[0][i];bounds[r][1][i]+=l*a.full[1][i];
          fine[r][i]+=l*a.fine.rgb[i];
        }
      }
      let margin=Infinity,fail=null;
      const check=(gap,what,extra)=>{
        if(gap<margin){margin=gap;fail={why:what,...extra};}
      };
      for(const {id,min,max} of bands) for(let j=0;j<3;j++){
        check(bounds[id][0][j]-min[j],'rgb-low',{patch:id,channel:j});
        check(max[j]-bounds[id][1][j],'rgb-high',{patch:id,channel:j});
      }
      for(const {bright,dark,ratio:[lo,hi]} of C){
        const [p0,p1]=bounds[bright].map(x=>dot(x,Y)),[q0,q1]=bounds[dark].map(x=>dot(x,Y));
        if(q0<1e-8)check(q0-2e-8,'contrast-undefined',{bright,dark});
        else{
          check(p0-lo*q1,'contrast-low',{bright,dark});
          check(hi*q0-p1,'contrast-high',{bright,dark});
        }
      }
      if(margin< -eps){
        rejections[fail.why]++;
        if(!nearest||margin>nearest.margin)nearest={...fail,margin,draw};
      }else if(!best||draw<best.draw-eps||(Math.abs(draw-best.draw)<=eps&&margin>best.margin+eps)){
        best={codes:[...codes],draw,margin,bounds,fine};
      }
    }
    function search(i,draw) {
      if(i===groups.length){judge(draw);return;}
      const g=groups[i];
      for(const o of g.options) for(const level of g.levels){
        const next=draw+level*g.draw;
        if(next>maxDraw+eps){rejections.draw++;continue;}
        codes.push({option:o,level});
        search(i+1,next);codes.pop();
      }
    }
    if(combinations>0)search(0,0);
    const out={...flags,state:best?'planned':'blocked',samples:[samples,samples*2+1],
      combinations,checked,maxDraw,rejections,excluded};
    if(best){
      const choice=map(lanes,(id,i)=>({
        option:best.codes[i].option.id,level:best.codes[i].level,
        center:[...best.codes[i].option.center],
      }));
      const cueModel={base:map(roles,r=>[...ambient[r]]),fixtures:map(lanes,(id,i)=>{
        const o=best.codes[i].option,g=groups[i];
        return {levels:[...g.levels],draw:g.draw,full:map(roles,r=>[...o.response[r].fine.rgb])};
      })};
      out.choice=choice;out.draw=rounded(best.draw);out.margin=rounded(best.margin);
      out.patches=map(roles,r=>({range:best.bounds[r].map(v=>[...v]),fine:[...best.fine[r]]}));
      out.cueModel=cueModel;
    }else out.nearMiss=nearest;
    saved.set(out,record);return out;
  }
  function response(original,fixture,option,patch){
    const r=saved.get(original);need(r,'response needs the original lightPlot.plan from this invocation');
    need([fixture,option,patch].every(nm),'response names must be simple IDs');
    const o=r.get(fixture+'|'+option);
    need(o&&Object.hasOwn(o,patch),'response needs a declared option and patch');
    return {...flags,...structuredClone(o[patch])};
  }
  return {globals:{lightPlot:{plan,response}}};
}
