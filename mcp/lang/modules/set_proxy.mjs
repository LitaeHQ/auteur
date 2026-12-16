// Connect checked set geometry/reset drafts to the existing GLB compiler.
// No new GLB encoder, game assets, installation access or live scene edits.
import { install as layoutInstall } from './set_layout.mjs';
import { install as swapInstall } from './set_swap.mjs';
import { install as proxyInstall } from './proxy_glb.mjs';

const tags=['glTF','Blender','set layout','reset animation','scene handoff','prop tracks','offline'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:90}},assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},props:{left:{asset:"rack",anchor:"deck",offset:[-1,0,0]},right:{asset:"rack",anchor:"deck",offset:[1,0,0]}}}; const b={anchor:"deck",targets:{left:[1,0],right:[-1,0]},parking:{bay:[0,1.8]},floor:{min:[-2,-1],max:[2,2.5]}}; ';
export const api=[
  {name:'setProxy.plan',sig:'setProxy.plan(layout,{anchor,name?,only?,colours={},cameras=[],reset?})',tags,
    returns:'{state:"planned"|"blocked",encoding,roles,schedule,omitted,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: bridge authored setLayout marks and an optional checked setSwap reset/reverse into actual editable proxyGlb tracks. Bakes supplied scale into box variants, preserves supported stacks and hold times, and converts independently authored camera marks. No game assets or motion in GTA.',
    example:demo+'return setProxy.plan(s,{anchor:"deck",reset:{brief:b,reverse:true}})'},
  {name:'setProxy.spec',sig:'setProxy.spec(originalPlan)',tags,
    returns:'{format:"auteur.proxy-scene/1",assets,props,cameras}',
    summary:'Offline: retrieve the exact portable input to the existing export-proxy-glb CLI. Needs the original in-session plan receipt; its re-serialized summary is not a trusted plan.',
    example:demo+'const p=setProxy.plan(s,{anchor:"deck",reset:{brief:b}}); return setProxy.spec(p)'},
  {name:'setProxy.at',sig:'setProxy.at(originalPlan,atS)',tags,
    returns:'{atS,roles,source,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: sample authored prop centre pivots at an exact time between GLB keys; verify an untouched prop stays still while another glides. This does not read a 3D editor, pixels, or a live game.',
    example:demo+'const p=setProxy.plan(s,{anchor:"deck",reset:{brief:b}}); return setProxy.at(p,p.schedule[0].endS/2)'},
];

const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const rad=Math.PI/180,EPS=1e-8;
const norm=d=>(d%360+360)%360;
const near=(a,b)=>Math.abs(a-b)<=EPS;
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const own=(o,k)=>Object.hasOwn(o,k);
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const idOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const defaults={model:'#507ab2',estimate:'#d48743',placeholder:'#888888'};

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const setSwap=swapInstall({GtaError}).globals.setSwap;
  const encoder=proxyInstall({GtaError}),glb=encoder.globals.proxyGlb;
  const need=(valid,message)=>{if(!valid)throw new GtaError('setProxy: '+message);};
  const plans=new WeakMap();
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function vec(v,what){
    need(Array.isArray(v)&&v.length===3,what+' needs a world XYZ point');
    return [...v].map(x=>num(x,-100000,100000,what));
  }
  function markAt(pos,frame){
    return [...spin(sub(pos,frame.pos),-frame.yawDeg),pos[2]-frame.pos[2]];
  }
  function blocked(kind,extra={}){
    return {...evidence,state:'blocked',reason:{kind,...extra},encoding:null,roles:[],schedule:[],omitted:null};
  }
  function plan(layout,o){
    fields(o,['anchor','name','only','colours','cameras','reset'],'options');
    const {anchor,name='Auteur set handoff',only,colours={},cameras=[],reset}=o;
    const source=setLayout.plan(layout);
    need(typeof anchor==='string'&&own(source.anchors,anchor),'choose a named export anchor');
    if(!source.ok)return blocked('sourceLayout',{first:source.conflicts[0],count:source.conflictCount});
    const frame=source.anchors[anchor], names=Object.keys(source.marks);
    const chosen=only===undefined?names:only;
    need(Array.isArray(chosen)&&chosen.length>=1&&chosen.length<=24&&new Set(chosen).size===chosen.length&&
      [...chosen].every(n=>idOK(n)&&own(source.marks,n)),'choose up to 24 distinct existing roles in only');
    const selected=new Set(chosen);
    need(dict(colours)&&Object.entries(colours).every(([k,c])=>own(layout.assets,k)&&
      typeof c==='string'&&/^#[a-f\d]{6}$/i.test(c)),'colours must map stock names to hex SDR RGB');
    need(Array.isArray(cameras)&&cameras.length<=8,'use at most eight camera marks');
    const cameraIds=new Set(chosen.map(n=>n.toLowerCase()));
    const cameraSpec=[...cameras].map(c=>{
      fields(c,['id','pos','target','fov','aspect','near','far','rollDeg'],'camera');
      need(idOK(c.id)&&!cameraIds.has(c.id.toLowerCase()),'camera needs a unique ID');
      cameraIds.add(c.id.toLowerCase());
      const pos=markAt(vec(c.pos,'camera pos'),frame),target=markAt(vec(c.target,'camera target'),frame);
      need(Math.hypot(...sub(pos,target))>EPS,'camera target must not be vertical or coincident');
      const key={atS:0,pos,target,...(c.rollDeg===undefined?{}:{rollDeg:c.rollDeg})};
      return {id:c.id,fov:c.fov,...(c.aspect===undefined?{}:{aspect:c.aspect}),
        ...(c.near===undefined?{}:{near:c.near}),...(c.far===undefined?{}:{far:c.far}),keys:[key]};
    });
    let planned=null,resetFrame=null,replay=[],speedMps=1,holdS=.25,turnaroundS=.5,reverse=false;
    const schedule=[];
    if(reset!==undefined){
      fields(reset,['brief','speedMps','holdS','turnaroundS','reverse'],'reset');
      speedMps=num(reset.speedMps===undefined?1:reset.speedMps,.1,10,'speedMps');
      holdS=num(reset.holdS===undefined?.25:reset.holdS,0,15,'holdS');
      turnaroundS=num(reset.turnaroundS===undefined?.5:reset.turnaroundS,0,15,'turnaroundS');
      reverse=reset.reverse===undefined?false:reset.reverse;
      need(typeof reverse==='boolean','reverse must be boolean');
      planned=setSwap.plan(layout,reset.brief);
      if(!planned.ok)return blocked('reset',{state:planned.state,first:planned.first});
      resetFrame=source.anchors[reset.brief.anchor];
      const outward=setSwap.check(layout,reset.brief,planned.steps);
      const back=setSwap.check(planned.spec,{...reset.brief,targets:planned.initial},planned.reverse);
      if(!outward.ok||!back.ok)return blocked('resetRecheck',{forward:outward.first,reverse:back.first});
      replay=planned.steps.map(s=>({...s,phase:'forward'}));
      if(reverse)replay.push(...planned.reverse.map(s=>({...s,phase:'reverse'})));
    }

    const tracks={},assets={},byVariant=new Map(),reports={},initial={},current={},rootOf={};
    for(const n of names){
      let r=n;
      while(source.marks[r].on!==undefined)r=source.marks[r].on;
      rootOf[n]=r;
      const m=source.marks[n],pos=markAt(m.pos,frame);
      initial[n]=pos;current[n]=pos;
      if(!selected.has(n))continue;
      const colour=(colours[m.asset]??defaults[m.source]).toLowerCase();
      const bounds={min:[...m.box.min],max:[...m.box.max],colour};
      const token=JSON.stringify([m.asset,m.scale,colour]);
      if(!byVariant.has(token)){
        if(byVariant.size===16)return blocked('proxyAssetLimit',{limit:16});
        const key='stock'+(byVariant.size+1);
        byVariant.set(token,key);assets[key]=bounds;
      }
      const variant=byVariant.get(token),rotDeg=[0,0,norm(m.headingDeg-frame.yawDeg)];
      tracks[n]={id:n,asset:variant,keys:[{atS:0,pos:[...pos],rotDeg}]};
      reports[n]={id:n,sourceAsset:m.asset,boxVariant:variant,source:m.source,uniformScale:m.scale,root:r,
        ...(m.on===undefined?{}:{restOn:m.on})};
    }

    function key(n,t){
      if(!own(tracks,n))return;
      const tr=tracks[n],last=tr.keys.at(-1),atS=Math.fround(t);
      if(atS===last.atS){
        need(distance(current[n],last.pos)<=EPS,'proxy float clock collapsed distinct positions');
        return;
      }
      need(atS>last.atS,'proxy float clock moved backward');
      tr.keys.push({atS,pos:[...current[n]],rotDeg:[...last.rotDeg]});
    }
    function endpoint(expected){
      return names.find(n=>distance(current[n],markAt(expected.marks[n].pos,frame))>1e-6);
    }

    let t=0,passedForward=false,invalid=null;
    for(const move of replay){
      if(move.phase==='reverse'&&!passedForward){
        invalid=endpoint(setLayout.plan(planned.spec));
        if(invalid)return blocked('destinationMismatch',{role:invalid});
        passedForward=true;
        t=Math.fround(t+turnaroundS);
      }
      const a=Math.fround(t),delta=spin(sub(move.to,move.from),resetFrame.yawDeg-frame.yawDeg);
      const duration=distance(move.from,move.to)/speedMps, b=Math.fround(a+duration);
      if(!(b>a))return blocked('clockResolution',{role:move.role});
      if(b+holdS>180)return blocked('proxyDurationLimit',{limitS:180});
      const affected=names.filter(n=>rootOf[n]===move.role);
      for(const n of affected){
        key(n,a);
        current[n]=[...add(current[n],delta),current[n][2]];
        key(n,b);
      }
      t=Math.fround(b+holdS);
      // The public report describes authored key intervals only; all omitted
      // roles were still included in reset clearance and endpoint checks.
      schedule.push({phase:move.phase,root:move.role,from:[...move.from],to:[...move.to],startS:a,endS:b,affected});
    }
    if(planned){
      invalid=endpoint(reverse?source:setLayout.plan(planned.spec));
      if(invalid)return blocked('destinationMismatch',{role:invalid});
    }
    const moving=Object.values(tracks).filter(p=>p.keys.length>1);
    // If all movement is intentionally excluded from the artifact, its
    // ordinary static duration is zero. Report that instead of a ghost track.
    const durationS=moving.length?t:0;
    for(const tr of moving)key(tr.id,durationS);
    const keyCount=Object.values(tracks).reduce((n,p)=>n+p.keys.length,cameraSpec.length);
    if(keyCount>400||Object.values(tracks).some(p=>p.keys.length>32))
      return blocked('proxyTrackLimit',{keys:keyCount,totalLimit:400,perTrackLimit:32});
    const input={format:'auteur.proxy-scene/1',name,assets,props:Object.values(tracks),cameras:cameraSpec};
    const encoded=glb.plan(input);
    const report={...evidence,state:'planned',frame:{anchor,pos:[...frame.pos],yawDeg:frame.yawDeg},
      encoding:encoded,roles:Object.values(reports),schedule,durationS,omitted:{roles:names.filter(n=>!selected.has(n)),
        keepOut:Object.keys(layout.keepOut??{})},forwardChecked:!!planned,reverseChecked:!!planned&&reverse,
      authoredTiming:true};
    plans.set(report,{input,encoded,durationS});
    return report;
  }

  function stored(o){const out=plans.get(o);need(out,'use the original setProxy plan receipt');return out;}
  function spec(o){return structuredClone(stored(o).input);}
  function binary(o){return encoder.binary(stored(o).encoded);}
  function at(o,t){
    const p=stored(o);
    num(t,0,p.durationS,'proxy sample time');
    const roles=p.input.props.map(tr=>{
      const i=tr.keys.findIndex(k=>k.atS>=t);
      const a=i===-1?tr.keys.at(-1):tr.keys[Math.max(0,i-1)], b=i===-1?a:tr.keys[i];
      const f=near(a.atS,b.atS)?0:(t-a.atS)/(b.atS-a.atS);
      return {id:tr.id,pos:a.pos.map((v,j)=>v+f*(b.pos[j]-v)),rotDeg:[...b.rotDeg]};
    });
    return {...evidence,atS:t,roles};
  }

  return {globals:{setProxy:{plan,spec,at}},binary};
}
