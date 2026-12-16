// Author virtual footfalls on supplied rectangular stage marks. No game or terrain access.
const tags=['footfalls','choreography','gait','walking','stage step','foley cues','footholds','contact'];
const example='const s=gait.plan({durationS:2,supports:{deck:{center:[0,0,0],half:[1,2]}},marks:{l0:{on:"deck",xy:[-.13,0]},r0:{on:"deck",xy:[.13,0]},l1:{on:"deck",xy:[-.13,.45]},r1:{on:"deck",xy:[.13,.64]}},start:{left:"l0",right:"r0"},steps:[{id:"first",landS:[.55,.8],choices:["l1"]},{id:"second",landS:[1.15,1.4],choices:["r1"]}]});';
export const api=[{
  name:'gait.plan',sig:'gait.plan({durationS,tickS=.1,supports,marks,start,first="left",steps,limits={}})',
  returns:'{state:"planned"|"blocked"|"budget",source:"authored-footfall-model",score?,steps?,failure?,searched,executed:false,visualConfirmed:null,runtimeContact:null}',
  required:['state','source','visualConfirmed','runtimeContact'],
  tags,example:example+'return s',
  summary:'Offline. Choose alternating virtual footfall marks and landing times from supplied support rectangles and time windows. Checks sole inset, nonoverlapping left/right stance, stride/rise/yaw, bounded swing speed and periods with both feet planted. Uses a bounded frame-grid search so a locally valid landing cannot hide a later failure. Synthetic foot choreography only; no walk command, balance, world collision, or visual evidence. See docs/gait-design.md.',
},{
  name:'gait.landings',sig:'gait.landings(originalPlan)',
  returns:'{state:"authored",durationS,landings:[{id,side,on,mark,atS,pos}],executed:false,runtimeContact:null}',
  required:['state','durationS','landings','runtimeContact'],
  tags,example:example+'return gait.landings(s)',
  summary:'Offline. Read chosen landing times, surface IDs and world points directly from the original gait-plan receipt. Initial standing marks are not landings. No contact was observed.',
},{
  name:'gait.contacts',sig:'gait.contacts(originalPlan)',
  returns:'{state:"authored",left:[{id,fromS,toS,target}],right:[{id,fromS,toS,target}],executed:false,visualConfirmed:null,runtimeContact:null}',
  required:['state','left','right','runtimeContact'],
  tags,example:example+'return gait.contacts(s)',
  summary:'Offline. Export authored fixed-tip holds in limb.plan input shape, preserving every swing as a gap. Requires the original successful gait.plan in the same invocation. These are targets, not observed contacts, body poses or limb lengths.',
},{
  name:'gait.pose',sig:'gait.pose(originalPlan,[atS,...])',
  returns:'{state:"modeled",frames:[{atS,feet:[{side,state,pos,yawDeg,mark?}]}],executed:false,visualConfirmed:null,runtimeContact:null}',
  required:['state','frames','runtimeContact'],
  tags,example:example+'return gait.pose(s,[0,.6,1.2,2])',
  summary:'Offline. Scrub the authored foot score using linear travel by distance along a two-segment raised swing. No upper body, sole collision, foot roll or rendered evidence.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>valid(x,lo,hi));
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const sub=(a,b)=>a.map((n,i)=>n-b[i]);
const norm=a=>Math.hypot(...a);
const blend=(a,b,t)=>a.map((n,i)=>n+(b[i]-n)*t);
const unit=yaw=>{const a=yaw*Math.PI/180;return {r:[Math.cos(a),Math.sin(a)],f:[-Math.sin(a),Math.cos(a)]};};
const angle=(a,b)=>(b-a+540)%360-180;
const wrap=a=>(a%360+360)%360;
const sides=['left','right'],eps=1e-9, budget=240000;
const flags={source:'authored-footfall-model',executed:false,visualConfirmed:null,runtimeContact:null};
const caveat='Only authored horizontal support rectangles, discrete times, fixed planted poses and modeled swing paths. No terrain, real contact, body balance, mesh/limb collision, skinning, speed in game, surface response, or rendering.';

function axesCorners(p,ax,q) {
  return [-1,1].flatMap(a=>[-1,1].map(b=>p.map((n,i)=>n+a*ax.r[i]*q[0]+b*ax.f[i]*q[1])));
}
function halfOn(axis,ax,size) {
  return Math.abs(dot(axis,ax.r))*size[0]+Math.abs(dot(axis,ax.f))*size[1];
}
function arc(from,to,lift) {
  const x=from.pos,y=to.pos;
  const apex=[x[0]/2+y[0]/2,x[1]/2+y[1]/2,Math.max(x[2],y[2])+lift];
  const a=norm(sub(x,apex)),b=norm(sub(y,apex));
  return {apex,pathM:a+b,ratio:a/(a+b)};
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('gait: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function map(x,max,label) {
    need(plain(x),label+' needs a named map');
    const ns=Object.keys(x);
    need(ns.length>=1&&ns.length<=max&&ns.every(named)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,
      label+' needs 1..'+max+' distinct simple names');
    return ns;
  }

  function plan(input) {
    fields(input,['durationS','tickS','supports','marks','start','first','steps','limits'],'plan');
    const {durationS,tickS=.1,supports,marks,start,first='left',steps,limits={}}=input;
    need(valid(durationS,.2,24)&&valid(tickS,.05,.25)&&durationS/tickS<=240+eps,'choose a 0.2..24 s duration and a 0.05..0.25 s grid, at most 240 intervals');
    need(sides.includes(first),'first must be left or right');
    const d=durationS/tickS,N=Math.round(d);
    need(Math.abs(d-N)<=eps,'durationS must lie on the tickS grid');
    const loTick=t=>Math.ceil(t/tickS-eps),hiTick=t=>Math.floor(t/tickS+eps);
    const seconds=k=>+(k*tickS).toFixed(9);
    // Keep an explicit precision contract so hold ends equal each other through MCP handoff.
    need(tickS===+tickS.toFixed(7)&&durationS===seconds(N),'tickS may have at most seven decimal places');
    fields(limits,['footHalf','edgeM','strideM','maxRiseM','maxDropM','maxTurnDeg',
      'stanceWidthM','maxStaggerM','maxPairYawDeg','maxStanceRiseM','liftM','swingS','maxSwingMps',
      'bothS','finalBothS','cadenceS'],'limits');
    const {
      footHalf=[.065,.13],edgeM=.02,strideM=[.08,1.05],maxRiseM=.32,maxDropM=.32,maxTurnDeg=55,
      stanceWidthM=[.16,.5],maxStaggerM=.8,maxPairYawDeg=65,maxStanceRiseM=.35,liftM=.1,
      swingS=[.2,.7],maxSwingMps=3,bothS=[.1,.85],finalBothS=.25,cadenceS=.6,
    }=limits;
    need(tuple(footHalf,2,.02,.4)&&valid(edgeM,0,.2),'invalid sole half dimensions or support edge margin');
    for(const [v,a,b,label] of [[strideM,.001,4,'strideM'],[stanceWidthM,.02,3,'stanceWidthM'],[swingS,.02,4,'swingS'],[bothS,.02,10,'bothS']])
      need(tuple(v,2,a,b)&&v[0]<=v[1],label+' must be an ordered pair in '+a+'..'+b);
    need(valid(maxRiseM,0,3)&&valid(maxDropM,0,3)&&valid(maxStanceRiseM,0,3)&&valid(maxStaggerM,0,4)
      &&valid(maxTurnDeg,0,179)&&valid(maxPairYawDeg,0,175),'invalid maximum step or stance geometry');
    need(valid(liftM,.005,1)&&valid(maxSwingMps,.05,12)&&valid(finalBothS,.02,6)&&valid(cadenceS,.1,10),'invalid swing or cadence parameters');
    const minBoth=loTick(bothS[0]),maxBoth=hiTick(bothS[1]),minSwing=loTick(swingS[0]),maxSwing=hiTick(swingS[1]);
    need(minBoth<=maxBoth&&minSwing<=maxSwing,'double-support and swing limits need at least one time on tickS');
    const maxLand=N-loTick(finalBothS);
    const S=new Map(map(supports,16,'supports').map(id=>{
      const s=supports[id];
      fields(s,['center','half','yawDeg'],id+' support');
      const {center,half,yawDeg=0}=s;
      need(tuple(center,3,-10000,10000)&&tuple(half,2,.01,100)&&valid(yawDeg,-360,360),'invalid '+id+' support rectangle');
      return [id,{center:[...center],half:[...half],yaw:wrap(yawDeg),ax:unit(yawDeg)}];
    }));
    const M=new Map(map(marks,32,'marks').map(id=>{
      const m=marks[id];
      fields(m,['on','xy','yawDeg'],id+' mark');
      const {on,xy}=m, surface=S.get(on), yaw=m.yawDeg===undefined?surface?.yaw:m.yawDeg;
      need(surface&&tuple(xy,2,-10000,10000)&&valid(yaw,-360,360),'invalid or unbound mark '+id);
      const ax=unit(yaw), silhouette=axesCorners(xy,ax,footHalf);
      const inset=Math.min(...silhouette.flatMap(v=>{
        const p=sub(v,surface.center.slice(0,2));
        return [surface.half[0]-Math.abs(dot(p,surface.ax.r)),surface.half[1]-Math.abs(dot(p,surface.ax.f))];
      }));
      return [id,{id,on,pos:[...xy,surface.center[2]],yaw:wrap(yaw),ax,inset}];
    }));
    fields(start,sides,'start');
    const initial=sides.map(side=>M.get(start[side]));
    need(initial.every(Boolean),'start needs known left and right marks');
    need(count(steps,1,10),'choose 1..10 alternating landing steps');
    const ids=new Set();
    const C=[...steps].map((s,i)=>{
      fields(s,['id','landS','choices'],'step');
      const {id,landS,choices}=s;
      need(named(id)&&!ids.has(id.toLowerCase()),'each step needs a distinct short id');ids.add(id.toLowerCase());
      need(tuple(landS,2,0,durationS)&&landS[0]<=landS[1],id+' needs ordered landS bounds within the shot');
      need(count(choices,1,6)&&[...choices].every(c=>M.has(c))&&new Set(choices).size===choices.length,
        id+' needs 1..6 alternative known distinct marks');
      return {id,side:sides[(sides.indexOf(first)+i)%2],land:[loTick(landS[0]),Math.min(hiTick(landS[1]),maxLand)],choices:[...choices]};
    });

    function stance(left,right) {
      const yawDelta=angle(left.yaw,right.yaw);
      if(Math.abs(yawDelta)>maxPairYawDeg+eps) return 'stance-yaw';
      if(Math.abs(left.pos[2]-right.pos[2])>maxStanceRiseM+eps) return 'stance-level-gap';
      const a=unit(left.yaw+yawDelta/2), gap=sub(right.pos.slice(0,2),left.pos.slice(0,2));
      const width=dot(gap,a.r);
      if(width<stanceWidthM[0]-eps||width>stanceWidthM[1]+eps) return 'stance-width-or-crossed';
      if(Math.abs(dot(gap,a.f))>maxStaggerM+eps) return 'stance-stagger';
      // A separating 2D axis is required even if center width is within its band.
      const separation=[left.ax.r,left.ax.f,right.ax.r,right.ax.f].some(v=>
        Math.abs(dot(gap,v))>halfOn(v,left.ax,footHalf)+halfOn(v,right.ax,footHalf)+eps);
      return separation?null:'sole-overlap';
    }
    const startFail=initial.some(m=>m.inset<edgeM-eps)?'support-edge':stance(...initial);
    if(startFail) return {...flags,state:'blocked',failure:{phase:'start',reason:startFail},searched:0,limits:caveat};

    const transitionCache=new Map();
    function transition(foot,after,other,side) {
      const key=[foot.id,after.id,other.id,side].join('/');
      if(transitionCache.has(key)) return transitionCache.get(key);
      const dz=after.pos[2]-foot.pos[2],xy=norm(sub(after.pos.slice(0,2),foot.pos.slice(0,2)));
      const reason=after.inset<edgeM-eps?'support-edge'
        :xy<strideM[0]-eps||xy>strideM[1]+eps?'stride'
        :dz>maxRiseM+eps||dz< -maxDropM-eps?'step-level'
        :Math.abs(angle(foot.yaw,after.yaw))>maxTurnDeg+eps?'step-yaw'
        :side==='left'?stance(after,other):stance(other,after);
      const path=reason?null:arc(foot,after,liftM);
      const minimum=path?Math.max(minSwing,loTick(path.pathM/maxSwingMps)):null;
      const r={reason:reason||(minimum>maxSwing?'swing-rate':null),path,minimum};
      transitionCache.set(key,r);return r;
    }

    let layer=[{pair:initial,t:0,cost:0}],searched=0;
    for(const c of C) {
      const slot=sides.indexOf(c.side), next=new Map(), failures={};
      const fail=reason=>{failures[reason]=(failures[reason]??0)+1;};
      for(const row of layer) for(const name of c.choices) {
        const after=M.get(name), before=row.pair[slot],other=row.pair[1-slot];
        const move=transition(before,after,other,c.side);
        if(move.reason) {fail(move.reason);continue;}
        const low=Math.max(c.land[0],row.t+minBoth+move.minimum),high=Math.min(c.land[1],row.t+maxBoth+maxSwing);
        if(low>high) {fail('landing-window');continue;}
        for(let t=low;t<=high;t++) {
          if(++searched>budget) return {...flags,state:'budget',failure:{phase:c.id,reason:'search-budget'},searched:budget,limits:caveat};
          const duration=Math.max(move.minimum,t-row.t-maxBoth);
          if(duration>maxSwing||t-duration-row.t<minBoth) continue;
          const pair=[...row.pair];pair[slot]=after;
          const k=pair.map(m=>m.id).join('/')+'/'+t;
          const cost=row.cost+(seconds(t-row.t)-cadenceS)**2+.02*move.path.pathM;
          if(!next.has(k)||cost<next.get(k).cost-1e-12) {
            next.set(k,{pair,t,cost,prev:row,step:{id:c.id,side:c.side,liftS:seconds(t-duration),
              landS:seconds(t),from:before,to:after,...move.path}});
          }
        }
      }
      if(!next.size) return {...flags,state:'blocked',failure:{phase:c.id,reason:'no-modelled-step',rejected:failures},searched,limits:caveat};
      layer=[...next.values()];
    }
    let final=layer.reduce((a,b)=>b.cost<a.cost-1e-12?b:a);
    const cost=final.cost, score=[];
    while(final.step) {score.push(final.step);final=final.prev;}
    score.reverse();
    const out={...flags,state:'planned',durationS,tickS,searched,score:cost,
      steps:score.map(s=>({id:s.id,side:s.side,liftS:s.liftS,landS:s.landS,from:s.from.id,to:s.to.id,
        landingPos:[...s.to.pos],landingYawDeg:s.to.yaw,apex:[...s.apex],pathM:s.pathM})),limits:caveat};
    originals.set(out,{durationS,initial,score});
    return out;
  }

  function original(p) {
    const s=originals.get(p);
    need(s,'use the original successful gait.plan within the same invocation');
    return s;
  }
  function landings(p) {
    const s=original(p);
    return {...flags,state:'authored',durationS:s.durationS,landings:s.score.map(x=>({
      id:x.id,side:x.side,on:x.to.on,mark:x.to.id,atS:x.landS,pos:[...x.to.pos],
    }))};
  }
  function contacts(p) {
    const s=original(p),bySide=sides.map((side,i)=>{
      let mark=s.initial[i],t=0;
      const result=[];
      for(const step of s.score.filter(x=>x.side===side)) {
        result.push({id:'hold'+result.length,fromS:t,toS:step.liftS,target:[...mark.pos]});
        mark=step.to;t=step.landS;
      }
      result.push({id:'hold'+result.length,fromS:t,toS:s.durationS,target:[...mark.pos]});
      return result;
    });
    return {...flags,state:'authored',left:bySide[0],right:bySide[1]};
  }
  function pose(p,at) {
    const s=original(p);
    need(count(at,1,8)&&[...at].every(t=>valid(t,0,s.durationS)),'pose needs 1..8 valid times in the shot');
    return {...flags,state:'modeled',frames:[...at].map(atS=>({atS,feet:sides.map((side,i)=>{
      let mark=s.initial[i];
      for(const x of s.score) {
        if(x.side!==side) continue;
        if(atS<=x.liftS) break;
        if(atS<x.landS) {
          const u=(atS-x.liftS)/(x.landS-x.liftS), pos=u<x.ratio?
            blend(x.from.pos,x.apex,u/x.ratio):blend(x.apex,x.to.pos,(u-x.ratio)/(1-x.ratio));
          return {side,state:'swing',pos,yawDeg:wrap(x.from.yaw+angle(x.from.yaw,x.to.yaw)*u)};
        }
        mark=x.to;
      }
      return {side,state:'planted',mark:mark.id,pos:[...mark.pos],yawDeg:mark.yaw};
    })}))};
  }
  return {globals:{gait:{plan,landings,contacts,pose}}};
}
