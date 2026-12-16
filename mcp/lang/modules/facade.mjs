// Author tiled scenery along a path. This module compiles plans and checks
// supplied boxes only; it has no game requests or assembly lifecycle actions.
const tag=['facade','scenery','set layout','wall','portal','doorway','modules','pattern','sightline'];
const ex='const beam={source:"model",model:"beam_model",box:{min:[-1,-.15,-.2],max:[1,.15,.25]}}; const panel={source:"model",model:"panel_model",box:{min:[-1,-.1,-.2],max:[1,.1,2.2]}}; const s={origin:[100,200,2],path:[[0,0],[10,0],[10,5]],assets:{panel,beam},runs:[{pattern:["panel"],endM:.3,openings:[{name:"entry",fromM:4,widthM:2,heightM:2,lintel:["beam"]}]},{pattern:["panel"],startM:.3}]}; ';
export const api=[{
  name:'facade.plan', sig:'facade.plan({origin,headingDeg=0,path,assets,runs,jointM=0.05,clearanceM=0.02,maxParts=32})', tags:tag,
  returns:'{state:"planned"|"blocked",spec,set,spans,openings,investigated,reason?,visualConfirmed:null,worldClearance:null}',
  summary:'Offline. Tile each run of a bent stage path with repeating named model boxes, reserve rectangular openings, optionally fill a lintel above each. Search integer bay counts and uniform scale per span, preserving pattern phase and a global part limit. Width uses model extents around its pivot. Gap/clearance geometry is rechecked by setLayout. Blocked leaves no executable spec. Planned returns plain input for setLayout.rebase / export, not permission to build, proof of collision, visuals or navigation. See docs/facade.md.',
  example:ex+'const r=facade.plan(s); return {state:r.state, spans:r.spans, openings:r.openings}',
}];

const eps=1e-8;
const within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const coords=(v,n)=>Array.isArray(v)&&v.length===n&&[...v].every(x=>within(x,-1e5,1e5));
const nameOf=s=>typeof s==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const scope={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const beamWidth=a=>a.box.max[0]-a.box.min[0];
const beamHeight=a=>a.box.max[2]-a.box.min[2];

export function install({GtaError,globals}) {
  const need=(x,why)=>{ if(!x) throw new GtaError('facade: '+why); };
  function fields(v,allowed,desc) {
    need(object(v),desc+' needs an object');
    for (const k of Object.keys(v)) need(allowed.includes(k),'unknown '+desc+' field '+k);
  }
  function num(v,a,b,desc) {
    need(within(v,a,b),desc+' must be '+a+'..'+b);
    return v;
  }
  function list(v,a,b,desc) {
    need(Array.isArray(v)&&v.length>=a&&v.length<=b,desc+' needs '+a+'–'+b+' entries');
    return [...v];
  }
  function numberPair(v,min,max,desc) {
    need(Array.isArray(v)&&v.length===2&&within(v[0],min,max)&&within(v[1],v[0],max),desc+' needs [min,max]');
    return [...v];
  }

  function plan(input) {
    fields(input,['origin','headingDeg','path','assets','runs','jointM','clearanceM','maxParts'],'plan');
    const {origin,headingDeg=0,path,assets,runs,jointM=.05,clearanceM=.02,maxParts=32}=input;
    need(coords(origin,3),'origin needs world [x,y,z]');
    num(headingDeg,-1e5,1e5,'headingDeg');
    num(jointM,0,2,'jointM');
    num(clearanceM,0,2,'clearanceM');
    need(jointM>=clearanceM,'jointM must cover clearanceM, including along each run');
    need(Number.isInteger(maxParts)&&within(maxParts,1,32),'maxParts must be 1..32');
    const points=list(path,2,8,'path').map(p=>{need(coords(p,2),'path point needs [right,forward]');return [...p];});
    need(object(assets),'assets must be a named map of setLayout assets');
    const known=list(Object.keys(assets),1,32,'assets');
    need(new Set(known.map(n=>n.toLowerCase())).size===known.length,'case-insensitive asset names must be distinct');
    for(const n of known) {
      need(nameOf(n),'invalid asset name '+n);
      const a=assets[n];
      fields(a,['box','model','label','source'],n);
      need(a.box&&coords(a.box.min,3)&&coords(a.box.max,3)&&[...a.box.min,...a.box.max].every(n=>within(n,-500,500))&&
        a.box.min.every((x,k)=>a.box.max[k]-x>=.001)&&
        !Object.hasOwn(a.box,'scale')&&!Object.hasOwn(a.box,'scaleSource'),n+' needs a nondegenerate unscaled local box');
    }
    const pattern=(v,desc)=>list(v,1,8,desc).map(n=>{need(known.includes(n),'unknown '+desc+' asset '+n);return n;});
    const configs=list(runs,points.length-1,points.length-1,'runs');
    const anchors={facadeOrigin:{pos:[...origin],yawDeg:headingDeg}}, spans=[], portals=[], keepOut={};
    const portalNames=new Set();
    function addSpan(s) {
      if(s.toM-s.fromM<=eps) return;
      spans.push(s);
    }
    for (const [run,cfg] of configs.entries()) {
      fields(cfg,['pattern','openings','startM','endM','baseM','scaleRange','preferredScale','heightBandM','phase','restartAfterOpening'],'run');
      const [x,y]=points[run], [u,v]=points[run+1], dx=u-x,dy=v-y,L=Math.hypot(dx,dy);
      num(L,.1,100,'run length');
      const yawDeg=Math.atan2(dy,dx)*180/Math.PI, anchor='run'+(run+1);
      const {startM=0,endM=0,baseM=0,scaleRange=[.8,1.25],heightBandM,phase=0,
        restartAfterOpening=false,openings=[]}=cfg;
      const loop=pattern(cfg.pattern,'pattern');
      need(Number.isInteger(phase)&&within(phase,0,loop.length-1),'invalid start phase');
      need(typeof restartAfterOpening==='boolean','restartAfterOpening must be true or false');
      num(startM,0,L,'startM setback');
      num(endM,0,L,'endM setback');
      need(L-startM-endM>=.1,'setbacks consume run '+run);
      num(baseM,-100,100,'baseM');
      const range=numberPair(scaleRange,.01,1.99,'scaleRange');
      const preferredScale=cfg.preferredScale===undefined?Math.min(range[1],Math.max(range[0],1)):
        num(cfg.preferredScale,range[0],range[1],'preferredScale');
      const band=heightBandM===undefined?null:numberPair(heightBandM,.001,80,'heightBandM');
      anchors[anchor]={from:'facadeOrigin',offset:[x,y,baseM],yawDeg};
      const meta={run,anchor,scaleRange:range,preferredScale,basePhase:phase,patternLen:loop.length};
      let cursor=startM, initial=true;
      for(const opening of list(openings,0,8,'openings')) {
        fields(opening,['name','fromM','widthM','heightM','depthM','lintel'],'opening');
        const {name,fromM,widthM,heightM,depthM=1,lintel}=opening;
        need(nameOf(name)&&!portalNames.has(name.toLowerCase()),'distinct named openings required');
        portalNames.add(name.toLowerCase());
        need(portals.length<16,'at most 16 openings');
        num(fromM,startM,L-endM,'opening fromM');
        num(widthM,.1,40,'opening widthM');
        num(heightM,.1,30,'opening heightM');
        num(depthM,.1,30,'opening depthM');
        const stop=fromM+widthM;
        need(fromM>=cursor+clearanceM-eps&&stop+clearanceM<=L-endM+eps,'opening spacing or setbacks do not leave the requested clearance: '+name);
        addSpan({...meta,kind:'wall',loop,band,fromM:cursor,toM:fromM-clearanceM,bottomM:0,
          reset:initial||restartAfterOpening});
        const reserved='portal'+(portals.length+1);
        portals.push({name,run,fromM,toM:stop,heightM,depthM,keepOut:reserved,lintel:lintel!==undefined});
        keepOut[reserved]={anchor,offset:[fromM,0,0],box:{min:[0,-depthM/2,0],max:[widthM,depthM/2,heightM]}};
        if(lintel!==undefined) addSpan({...meta,kind:'lintel',loop:pattern(lintel,'lintel'),band:null,
          fromM,toM:stop,bottomM:heightM+clearanceM,portal:name});
        initial=false;
        cursor=stop+clearanceM;
      }
      addSpan({...meta,kind:'wall',loop,band,fromM:cursor,toM:L-endM,bottomM:0,reset:initial||restartAfterOpening});
    }

    const blocked=(phase,reason,detail={})=>({...scope,state:'blocked',phase,reason,spec:null,set:null,
      spans:[],openings:portals,investigated:0,...detail});
    if(!spans.length) return blocked('fill','no span to fill');
    // Keep a small alternate frontier for outer geometry/keep-out checks.
    // Key by total part count and next pattern phase: each future span has
    // identical options from the same key; variants can differ in geometry.
    let frontier=[{n:0,run:-1,phase:0,score:0,previous:null,choice:null}];
    const keep=3, verifyLimit=16;
    let pruned=false;
    for(const [i,s] of spans.entries()) {
      const byPhase=new Map(), buckets=new Map(), length=s.toM-s.fromM;
      function choices(phase) {
        if(byPhase.has(phase)) return byPhase.get(phase);
        const out=[];
        const sequence=[];
        let sum=0,hmin=Infinity,hmax=0;
        for(let n=1;n<=maxParts;n++) {
          const key=s.loop[(phase+n-1)%s.loop.length], asset=assets[key];
          sequence.push(key);
          sum+=beamWidth(asset);
          hmin=Math.min(hmin,beamHeight(asset));
          hmax=Math.max(hmax,beamHeight(asset));
          const scale=(length-(n-1)*jointM)/sum;
          if(scale<s.scaleRange[0]-eps) break;
          if(scale>s.scaleRange[1]+eps) continue;
          if(s.band && (hmin*scale<s.band[0]-eps || hmax*scale>s.band[1]+eps)) continue;
          const safe=Math.min(s.scaleRange[1],Math.max(s.scaleRange[0],scale));
          out.push({n,scale:safe,sequence:[...sequence],score:length*Math.log(safe/s.preferredScale)**2+n*.0001});
        }
        byPhase.set(phase,out);
        return out;
      }
      for(const p of frontier) {
        const runPhase=p.run===s.run?p.phase:s.basePhase;
        const phase=s.kind==='lintel'?0:s.reset?s.basePhase:runPhase;
        for(const v of choices(phase)) {
          const n=p.n+v.n;
          if(n>maxParts) break;
          const nextPhase=s.kind==='lintel'?runPhase:(phase+v.n)%s.patternLen;
          const key=n+':'+nextPhase;
          const row={n,run:s.run,phase:nextPhase,score:p.score+v.score,previous:p,choice:{s,phase,...v}};
          const rows=buckets.get(key)||[];
          rows.push(row);
          rows.sort((a,b)=>a.score-b.score);
          if(rows.length>keep) { rows.pop(); pruned=true; }
          buckets.set(key,rows);
        }
      }
      frontier=[...buckets.values()].flat();
      if(!frontier.length) return blocked('fill','no bay count reaches this span under the scale, height and total part limits',{
        failed:{span:i,run:s.run,kind:s.kind,fromM:s.fromM,toM:s.toM,portal:s.portal??null,
          candidatesByPhase:[...byPhase.entries()].map(([phase,rows])=>({phase,counts:rows.map(r=>r.n)}))}});
    }
    frontier.sort((a,b)=>a.score-b.score || a.n-b.n);
    let first=null,investigated=0;
    for(const pick of frontier.slice(0,verifyLimit)) {
      investigated++;
      const selected=[];
      for(let p=pick;p.choice;p=p.previous) selected.unshift(p.choice);
      const props={}, reports=[];
      let serial=0;
      for(const {s,phase,n,scale,sequence} of selected) {
        let start=s.fromM;
        const bays=[];
        for(const asset of sequence) {
          const {min,max}=assets[asset].box;
          const width=(max[0]-min[0])*scale;
          const name='bay'+(++serial);
          props[name]={asset,anchor:s.anchor,offset:[start-min[0]*scale,-(min[1]+max[1])*scale/2,s.bottomM-min[2]*scale],
            scale};
          bays.push({name,asset,fromM:start,toM:start+width});
          start+=width+jointM;
        }
        reports.push({run:s.run,kind:s.kind,portal:s.portal??null,fromM:s.fromM,toM:s.toM,
          bottomM:s.bottomM,phase,bays,scale,n});
      }
      // Sanitize the portable asset records; active data always comes from
      // the declared unscaled extents, never any embedded spatial wrapper.
      const cleanAssets=Object.fromEntries(known.map(n=>{
        const {box,model,label,source}=assets[n];
        return [n,{source,...(model!==undefined?{model}:{}),...(label!==undefined?{label}:{}),box:{min:[...box.min],max:[...box.max],
          ...(box.model!==undefined?{model:box.model}:{}),...(box.kind!==undefined?{kind:box.kind}:{})}}];
      }));
      const spec={anchors,assets:cleanAssets,props,keepOut,clearanceM};
      const result=globals.setLayout.plan(spec);
      if(result.ok) return {...scope,state:'planned',spec,set:result,spans:reports,openings:portals,
        investigated,partCount:serial};
      first??={set:result,spans:reports};
    }
    return blocked('geometry','tested candidates conflict in the supplied set; inspect corners, intersecting runs and openings',{
      ...first,investigated,searchBound:verifyLimit,alternativesPruned:pruned||frontier.length>investigated});
  }
  return {globals:{facade:{plan}}};
}
