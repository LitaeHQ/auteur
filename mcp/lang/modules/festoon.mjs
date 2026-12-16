// Authored static catenary geometry. Nothing is physically rigged, moved or supported.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal,toWorld} from './spatial.mjs';

const ex='const p=festoon.plan({anchors:{arch:[0,0,4],tower:[8,2,4.5]},assets:{lantern:{model:"lantern_model",source:"model",box:{min:[-.18,-.18,-.34],max:[.18,.18,.04]}}},spans:[{id:"market",from:"arch",to:"tower",slackM:.45,hang:{counts:[5,4],pattern:[{asset:"lantern",dropM:.18}]}}],floorZ:0}); ';
const tags=['stage','scenery','festoon','string lights','hanging set','lantern','drape','catenary','curve','arc length','scenography','props'];
export const api=[{name:'festoon.plan',sig:'festoon.plan({anchors, assets, spans, floorZ?, floorGapM?, keepOut?, clearanceM?, cableClearanceM?, maxProps?, maxChecks?})',
  returns:'{state:"planned"|"blocked",source:"supplied",spans,marks,spec,diagnostics,loadVerdict:null,visualConfirmed:null,worldClearance:null,executed:false}',tags,
  summary:'Offline. Design non-level, hanging decoration rows by exact catenary arc length and nominal attachment/socket marks. Search prop counts, spacing and shifts with continuous cable-floor/keep-out checks, branch-safe placement, and independent setLayout export geometry. No actual rope, attachment, power, loads or appearance established. See docs/festoon.md.',example:ex+'return p',
},{name:'festoon.sample',sig:'festoon.sample(plan, span, arcDistancesM)',
  returns:'{state:"sampled_model",span,samples,visualConfirmed:null,loadVerdict:null}',tags,
  summary:'Scrub the analytic authored cable at 1–12 exact metres of cable length from its first support, not XY distance. No actual position read. Original same-run plan required.',example:ex+'return festoon.sample(p,"market",[0,2,4,6,8])',
},{name:'festoon.proxies',sig:'festoon.proxies(plan, span, {chords = 6} = {})',
  returns:'{state:"proxy",span,boxes,maxDeviationBoundM,visualConfirmed:null,loadVerdict:null}',tags,
  summary:'Generate 2–10 straight, pitched box chords for offline playblast review of an authored hanging span. A visual approximation only, not a physical rig, collision mesh or audit witness.',example:ex+'return festoon.proxies(p,"market")',
}];

const E=1e-8, D=Math.PI/180;
const num=(x,l,h)=>Number.isFinite(x)&&l<=x&&x<=h;
const int=(x,l,h)=>Number.isInteger(x)&&l<=x&&x<=h;
const arr=(v,k,cap=1e5)=>Array.isArray(v)&&v.length===k&&v.every(x=>num(x,-cap,cap));
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const id=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const add=(a,b)=>a.map((x,k)=>x+b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));

function copy(v,need) {
  let left=4200;
  function read(x,k) {
    need(--left>0&&k<=9,'bounded acyclic data required');
    if (typeof x==='string'||typeof x==='number') return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if (ar) need(keys.pop()==='length'&&keys.length===x.length&&x.length<=32,'expected a dense bounded array');
    const out=ar?[]:Object.create(null);
    for (const [i,key] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,key);
      need(typeof key==='string'&&key.length<=32&&(!ar||key===String(i))&&p.enumerable&&'value' in p,
        'expected own enumerable data, not getters');
      out[key]=read(p.value,k+1);
    }
    return out;
  }
  return read(v,0);
}

// Mid-angle v fixes signed endpoint height; u controls the excess length.
// Integrate ds/dx=cosh(t), then invert with asinh for exact stations in arc metres.
function cable(first,last,L) {
  const [dx,dy,dz]=sub(last,first), width=Math.hypot(dx,dy), simple=Math.hypot(width,dz);
  const forward=[dx/width,dy/width,0];
  const taut=L-simple<1e-7;
  let a=Infinity,t0=0,low=dz>=0?0:width;
  if (!taut) {
    const h=Math.sqrt((L-dz)*(L+dz)), ratio=h/width;
    let x=0,y=20;
    for (let i=0;i<64;i++) {const u=(x+y)/2;if(Math.sinh(u)/u<ratio) x=u;else y=u;}
    const u=(x+y)/2;
    a=width/(2*u); t0=Math.asinh(dz/h)-u;low=clamp(-a*t0,0,width);
  }
  // 2*sinh((t+t0)/2)*sinh((t-t0)/2) avoids subtracting similar cosh values.
  const point=x=>{
    const z=taut?dz*x/width:2*a*Math.sinh(t0+x/(2*a))*Math.sinh(x/(2*a));
    return add(first,[x*forward[0],x*forward[1],z]);
  };
  const arcAt=x=>x===0?0:x===width?L:taut?L*x/width:2*a*Math.cosh(t0+x/(2*a))*Math.sinh(x/(2*a));
  function at(s) {
    const x=s===0?0:s===L?width:clamp(taut?width*s/L:a*(Math.asinh(s/a+Math.sinh(t0))-t0),0,width);
    const tangent=taut?dz/width:Math.sinh(t0+x/a), div=Math.hypot(1,tangent);
    return {arcM:s,horizontalM:x,pos:s===0?first:s===L?last:point(x),tangent:[forward[0]/div,forward[1]/div,tangent/div]};
  }
  return {first,last,forward,width,L,point,at,arcAt,low,taut,curvatureMax:taut?0:1/(a*Math.cosh(t0+low/a)**2)};
}

function shape(key,pos,yawDeg,b,scale=1) {
  return {key,frame:{pos,...axesFromRotation([0,0,yawDeg])},min:mul(b.min,scale),max:mul(b.max,scale)};
}
// Axis-aligned inflation in each obstacle's chart is conservative for a round
// cable. Its horizontal projection is a straight line. The vertical curve
// has one analytic minimum, so no collision can hide between samples here.
function intrusion(c,b,pad) {
  const first=toLocal(b.frame,c.first), step=[dot(b.frame.right,c.forward),dot(b.frame.forward,c.forward)];
  let l=0,r=c.width;
  for(let k=0;k<2;k++) {
    const lo=b.min[k]-pad,hi=b.max[k]+pad;
    if (step[k]===0) {if(first[k]<lo||first[k]>hi)return null;continue;}
    const a=(lo-first[k])/step[k],q=(hi-first[k])/step[k];
    l=Math.max(l,Math.min(a,q));r=Math.min(r,Math.max(a,q));if(l>r)return null;
  }
  const min=c.point(clamp(c.low,l,r))[2]-b.frame.pos[2];
  const max=Math.max(c.point(l)[2],c.point(r)[2])-b.frame.pos[2];
  return max>=b.min[2]-pad-E&&min<=b.max[2]+pad+E?[c.arcAt(l),c.arcAt(r)]:null;
}
function dropHit(m,b,pad) {
  const p=toLocal(b.frame,m.socket), q=toLocal(b.frame,m.cablePoint);
  return [0,1].every(k=>num(p[k],b.min[k]-pad,b.max[k]+pad))&&q[2]>=b.min[2]-pad&&p[2]<=b.max[2]+pad;
}

export function install({GtaError,globals}) {
  const plans=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('festoon: '+why);};
  const fields=(o,ks,where)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const map=(m,lo,hi,what)=>{
    need(obj(m)&&int(Object.keys(m).length,lo,hi)&&Object.keys(m).every(id)&&
      new Set(Object.keys(m).map(x=>x.toLowerCase())).size===Object.keys(m).length,'invalid '+what+' names/count');return Object.entries(m);
  };
  const box=q=>{fields(q,['min','max'],'box');need(arr(q.min,3,60)&&arr(q.max,3,60)&&q.min.every((x,k)=>q.max[k]-x>=.005),'invalid unscaled box');return q;};
  const common={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null,loadVerdict:null};
  function plan(input) {
    const s=copy(input,need);
    fields(s,['anchors','assets','spans','floorZ','floorGapM','keepOut','clearanceM','cableClearanceM','maxProps','maxChecks'],'plan');
    const {anchors,assets,spans,floorZ,floorGapM=.12,keepOut={},clearanceM=.035,cableClearanceM=.035,maxProps=24,maxChecks=500}=s;
    need((floorZ===undefined||num(floorZ,-1e5,1e5))&&num(floorGapM,0,10)&&num(clearanceM,0,2)&&num(cableClearanceM,0,3)&&int(maxProps,1,32)&&int(maxChecks,64,2000),'invalid floor, clearance, count or check budget');
    need(typeof globals.setLayout?.plan==='function','missing setLayout planner');
    const pins=new Map(map(anchors,2,12,'anchor').map(([k,p])=>{need(arr(p,3),'expected world anchor XYZ');return [k,p];}));
    const models=new Map(map(assets,1,12,'asset').map(([k,a])=>{
      fields(a,['model','source','box','socket'],'asset');
      const b=box(a.box), socket=a.socket??[(b.min[0]+b.max[0])/2,(b.min[1]+b.max[1])/2,b.max[2]];
      need(typeof a.model==='string'&&/^[\w-]{1,128}$/.test(a.model)&&(!/^0x/i.test(a.model)||/^0x[\da-f]{1,16}$/i.test(a.model)&&BigInt(a.model)!==0n)&&['model','estimate'].includes(a.source),'asset needs an explicit model label/hash and geometry source');
      need(arr(socket,3,60)&&[0,1].every(k=>num(socket[k],b.min[k],b.max[k]))&&Math.abs(socket[2]-b.max[2])<E,
        'socket must be on the top face of its local box');
      return [k,{socket,asset:{model:a.model,source:a.source,box:b}}];
    }));
    const obstacles=map(keepOut,0,12,'keep-out').map(([k,q])=>{
      fields(q,['pos','yawDeg','box'],'keep-out');need(arr(q.pos,3)&&num(q.yawDeg??0,-360,360),'expected keep-out world pose');
      return shape(k,q.pos,q.yawDeg??0,box(q.box));
    });
    need(Array.isArray(spans)&&int(spans.length,1,6),'use 1–6 spans');
    const names=new Set();
    const rows=spans.map(row=>{
      fields(row,['id','from','to','lengthM','slackM','radiusM','hang'],'span');
      const {id:name,from,to,lengthM,slackM,radiusM=.024,hang}=row;
      need(id(name)&&name.length<=23&&!names.has(name.toLowerCase())&&pins.has(from)&&pins.has(to)&&from!==to&&num(radiusM,.003,.2)&&
        !(lengthM!==undefined&&slackM!==undefined),'invalid or duplicate span, supports, or cable specification');
      names.add(name.toLowerCase());
      const a=pins.get(from),b=pins.get(to),delta=sub(b,a),dd=Math.hypot(...delta),width=Math.hypot(delta[0],delta[1]);
      need(num(width,.25,160)&&dd<=200,'span needs .25–160 m of horizontal run and no more than 200 m between anchors');
      const L=lengthM??dd+(slackM??.30);
      need((slackM===undefined||num(slackM,0,.8*dd))&&num(L,dd,1.8*dd+E),'cable length must be between straight distance and 1.8 times that distance');
      const c=cable(a,b,L), yaw=Math.atan2(-delta[0],delta[1])/D;
      if(hang===undefined) return {name,from,to,c,radiusM,yaw,options:[{marks:[],cost:0}]};
      fields(hang,['pattern','counts','preferredCount','spacingM','preferredSpacingM','edgeM','shiftsM'],'hang');
      const {pattern,counts=[3,4,5],spacingM=[.55,5],preferredSpacingM=1.6,
        edgeM=[.45,.45],shiftsM=[0,-.25,.25]}=hang;
      const preferredCount=hang.preferredCount??(Array.isArray(counts)?Math.max(...counts):null);
      need(Array.isArray(counts)&&int(counts.length,1,6)&&counts.every(x=>int(x,1,12))&&new Set(counts).size===counts.length&&
        counts.includes(preferredCount)&&arr(spacingM,2,25)&&num(spacingM[0],.1,spacingM[1])&&num(preferredSpacingM,.1,25)&&
        arr(edgeM,2,50)&&edgeM.every(x=>x>=0)&&Array.isArray(shiftsM)&&int(shiftsM.length,1,7)&&shiftsM.every(x=>num(x,-10,10)),
        'invalid hanging counts, gaps, margins or shifts');
      need(Array.isArray(pattern)&&int(pattern.length,1,4),'need 1–4 repeating prop declarations');
      const cycle=pattern.map(p=>{
        fields(p,['asset','scale','dropM','yaw','yawOffsetDeg'],'pattern');
        const {asset,scale=1,dropM=.18,yaw='along',yawOffsetDeg=0}=p;
        need(models.has(asset)&&num(scale,.01,1.99)&&num(dropM,.025,5)&&['along','across'].includes(yaw)&&num(yawOffsetDeg,-180,180),'invalid prop, scale, heading or hanging drop');
        return {asset,scale,dropM,yawDeg:(yaw==='across'?90:0)+yawOffsetDeg};
      });
      const options=[];
      const used=new Set();
      for(const count of counts)for(const shift of [...new Set(shiftsM)]) {
        const centre=(edgeM[0]+L-edgeM[1])/2+shift, free=L-edgeM[0]-edgeM[1]-2*Math.abs(shift), max=Math.min(spacingM[1],free/(count-1));
        if(free<0||count>1&&max<spacingM[0]) continue;
        const ds=count===1?[0]:[...new Set([clamp(preferredSpacingM,spacingM[0],max),max,spacingM[0],(spacingM[0]+max)/2])];
        for(const step of ds) {
          const ks=count+'|'+shift+'|'+step;if(used.has(ks))continue;used.add(ks);
          const marks=Array.from({length:count},(_,i)=>{
            const p=cycle[i%cycle.length], asset=models.get(p.asset), arcM=clamp(centre+(i-(count-1)/2)*step,0,L), cablePoint=c.at(arcM).pos;
            const socket=add(cablePoint,[0,0,-p.dropM]);
            const base={pos:socket,...axesFromRotation([0,0,yaw+p.yawDeg])};
            const pos=toWorld(base,mul(asset.socket,-p.scale)),key=`${name}-${i+1}`;
            return {key,asset:p.asset,scale:p.scale,arcM,socket,cablePoint,pos,yawDeg:yaw+p.yawDeg,shape:shape(key,pos,yaw+p.yawDeg,asset.asset.box,p.scale)};
          });
          options.push({marks,count,spacingM:count===1?null:step,shiftM:shift,cost:12*Math.abs(preferredCount-count)+Math.abs(shift)+(count===1?0:Math.abs(step-preferredSpacingM))});
        }
      }
      return {name,from,to,c,radiusM,yaw,options:options.sort((a,b)=>a.cost-b.cost)};
    });
    const diagnostics={layoutChecks:0,nodes:0,counts:{},examples:[],searchTruncated:false};
    const report=(why,details)=>{
      diagnostics.counts[why]=(diagnostics.counts[why]??0)+1;
      if(diagnostics.examples.length<10&&!diagnostics.examples.some(p=>p.why===why))diagnostics.examples.push({why,...details});
    };
    const outline=rows.map(({name,from,to,c,radiusM})=>({id:name,from,to,lengthM:c.L,horizontalM:c.width,radiusM,taut:c.taut,
      lowPoint:c.point(c.low),lowArcM:c.arcAt(c.low)}));
    const notice=['Analytic hanging curve through supplied supports. Real loads, elasticity, support strength, sag from decorations, sway and cable crossings are not verified.',
      'Cable-radius and clearance inflate supplied boxes conservatively; prop fit uses static artwork bounds. No game model or actual world contact checked.',
      'Export contains decoration pivots only; cables and vertical hanger lines are visual/design geometry, not built or attached.',
      'Search is exact only over bounded spacing and shift alternatives attempted. No hidden or dynamic world geometry inferred.'];
    const block=reason=>({...common,state:'blocked',reason,spec:null,marks:null,spans:outline,diagnostics,limits:notice});
    for(const r of rows) {
      if(floorZ!==undefined&&r.c.point(r.c.low)[2]-r.radiusM<floorZ+floorGapM-E) {
        report('cableFloor',{span:r.name,actualBottom:r.c.point(r.c.low)[2]-r.radiusM,requiredZ:floorZ+floorGapM});return block('cable low point is below the supplied floor buffer');
      }
      for(const b of obstacles) {
        const conflict=intrusion(r.c,b,r.radiusM+cableClearanceM);
        if(conflict) {report('cableKeepOut',{span:r.name,keepOut:b.key,arcBandM:conflict});return block('continuous cable enters a supplied protected volume');}
      }
      if(!r.options.length) {report('hangingFit',{span:r.name});return block('no requested spacing or count fits a cable span');}
    }
    const root=pins.values().next().value;
    const layout=marks=>({anchors:{festoonOrigin:{pos:root,yawDeg:0}},assets:Object.fromEntries([...models].map(([k,m])=>[k,m.asset])),
      props:Object.fromEntries(marks.map(m=>[m.key,{asset:m.asset,anchor:'festoonOrigin',offset:sub(m.pos,root),yawDeg:m.yawDeg,scale:m.scale}])),keepOut,clearanceM});
    const min=[0];for(let i=rows.length-1;i>=0;i--)min.unshift(min[0]+rows[i].options[0].cost);
    let best=null;
    function search(i,marks,chosen,score) {
      if(diagnostics.searchTruncated||best&&score+min[i]>=best.cost-E)return;
      if(i===rows.length) {best={marks,chosen,cost:score};return;}
      for(const a of rows[i].options) {
        if(diagnostics.nodes>=maxChecks) {diagnostics.searchTruncated=true;return;}
        diagnostics.nodes++;
        if(best&&score+a.cost+min[i+1]>=best.cost-E)continue;
        if(marks.length+a.marks.length>maxProps){report('partBudget',{span:rows[i].name,count:marks.length+a.marks.length});continue;}
        const next=marks.concat(a.marks), fresh=new Set(a.marks.map(m=>m.key));let bump=null;
        for(const m of a.marks) {
          if(floorZ!==undefined&&m.pos[2]+m.shape.min[2]<floorZ+floorGapM-E){bump={why:'propFloor',mark:m.key};break;}
          const cross=rows.find(p=>intrusion(p.c,m.shape,p.radiusM+cableClearanceM));
          if(cross){bump={why:'cableProp',span:cross.name,mark:m.key};break;}
        }
        if (!bump) {
          for (const m of next) {
            const b=[...obstacles,...next.filter(x=>x.key!==m.key&&(fresh.has(x.key)||fresh.has(m.key))).map(x=>x.shape)].find(b=>dropHit(m,b,cableClearanceM));
            if(b){bump={why:'hangerCrossing',mark:m.key,by:b.key};break;}
          }
        }
        if(bump){report(bump.why,bump);continue;}
        if(next.length&&a.marks.length){
          diagnostics.layoutChecks++;
          const l=globals.setLayout.plan(layout(next));
          if(!l.ok){report('layout',{span:rows[i].name,conflict:l.conflicts[0]});continue;}
        }
        search(i+1,next,[...chosen,a],score+a.cost);
        if(diagnostics.searchTruncated)return;
      }
    }
    search(0,[],[],0);
    if(!best)return block(diagnostics.searchTruncated?'layout search exhausted its explicit budget':'no checked hanging layout meets the supplied controls');
    const out={...common,state:'planned',spans:outline.map((r,i)=>({...r,count:best.chosen[i].marks.length,
      spacingM:best.chosen[i].spacingM??null,shiftM:best.chosen[i].shiftM??null})),
      marks:Object.fromEntries(best.marks.map(({shape,key,...m})=>[key,m])),spec:best.marks.length?layout(best.marks):null,diagnostics,limits:notice};
    plans.set(out,new Map(rows.map(r=>[r.name,r])));return out;
  }
  function get(p,span){const r=plans.get(p)?.get(span);need(r,'requires a named span from an original planned result in this run');return r;}
  function sample(p,span,distances){
    const r=get(p,span),xs=copy(distances,need);
    need(Array.isArray(xs)&&int(xs.length,1,12)&&xs.every(x=>num(x,0,r.c.L)),'sample 1–12 arc metres within the span');
    return {...common,state:'sampled_model',span,samples:xs.map(x=>r.c.at(x))};
  }
  function proxies(p,span,input={}){
    const r=get(p,span), opts=copy(input,need);fields(opts,['chords'],'proxy');
    const {chords=6}=opts;need(int(chords,2,10),'use 2–10 proxy chords');
    const boxes={};const len=r.c.L/chords, w=r.radiusM;
    for(let i=0;i<chords;i++) {
      const a=r.c.at(r.c.L*i/chords).pos,b=r.c.at(r.c.L*(i+1)/chords).pos, [x,y,z]=sub(b,a), half=Math.hypot(x,y,z)/2;
      boxes[`${span}-c${i+1}`]={pos:mul(add(a,b),.5),rotDeg:[0,-Math.atan2(z,Math.hypot(x,y))/D,Math.atan2(y,x)/D],
        min:[-half,-w,-w],max:[half,w,w]};
    }
    // Linear interpolation error for a C² unit-speed curve: h² sup|r''|/8.
    return {...common,state:'proxy',span,boxes,maxDeviationBoundM:r.c.curvatureMax*len*len/8};
  }
  return {globals:{festoon:{plan,sample,proxies}}};
}
