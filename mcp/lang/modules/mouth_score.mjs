// An authored four-coordinate mouth proxy on an audio sample clock. No
// phoneme inference, recording, voice synthesis, avatar or runtime state.
import {isProxy} from 'node:util/types';

const tags=['mouth','lipsync proxy','dialogue timing','speech accents','articulation','closure','expression','viseme'];
const example='const p=mouthScore.plan({sampleRate:24000,frames:36000,roles:{speaker:[\n'+
  ' {id:"open",within:[4500,6500],holdFrames:1200,shapes:["open","small"]},\n'+
  ' {id:"close",within:[8800,11100],holdFrames:720,shapes:["closed"]},\n'+
  ' {id:"round",within:[14500,17000],holdFrames:1200,shapes:["round"]}\n'+
  ']}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeSpeech:null};
export const api=[{
  name:'mouthScore.plan',tags,
  sig:'mouthScore.plan({sampleRate,frames,roles,shapes?,stepFrames?,rates?,accel?,maxBlendFrames?,idleGapFrames?,idleHoldFrames?})',
  returns:'{state:"planned"|"blocked",roles?,frontier?,sampleRate,frames,source,executed:false,runtimeSpeech:null,visualConfirmed:null}',
  required:['state','sampleRate','frames','source','runtimeSpeech'],
  summary:'Offline. Choose hold timings and shape alternatives on an authored sample clock, preserving every required closure. Smooth ramps obey four modeled speed and acceleration bounds. Adds a definite idle hold in long gaps. Not transcription, audio manipulation, identity or a rig. See docs/mouth-score.md.',
  example:example+'\nreturn p',
},{
  name:'mouthScore.at',tags,
  sig:'mouthScore.at(originalPlan,frame)',
  returns:'{state:"modeled",frame,roles:{role:{pose,phase}},source,executed:false,runtimeSpeech:null,visualConfirmed:null}',
  required:['state','frame','roles','source','runtimeSpeech'],
  summary:'Offline. Inspect [opening,spread,purse,bite] at one integer audio sample frame on the original same-run plan.',
  example:example+'\nreturn p.state==="planned"?mouthScore.at(p,p.roles.speaker.holds[1].fromFrame):p',
},{
  name:'mouthScore.curve',tags,
  sig:'mouthScore.curve(originalPlan,role,fromFrame?,toFrame?)',
  returns:'{state:"modeled",format:"auteur.mouth-curve/1",sampleRate,frames,role,segments,source,executed:false,runtimeSpeech:null,visualConfirmed:null}',
  required:['state','sampleRate','segments','source','runtimeSpeech'],
  summary:'Offline. Export authored hold and cubic smoothstep intervals for one role. Optional range selects overlapping full segments (including endpoints), never crops or re-eases them. Receiver must sample the curve on its own clock.',
  example:example+'\nreturn p.state==="planned"?mouthScore.curve(p,"speaker",0,12000):p',
},{
  name:'mouthScore.draw',tags,
  sig:'mouthScore.draw(originalPlan,frame)',
  returns:'{state:"proxy",frame,svg,source,executed:false,runtimeSpeech:null,visualConfirmed:null}',
  required:['state','frame','svg','source','runtimeSpeech'],
  summary:'Offline. Make a tiny vector contact sheet of invented mouth shapes at one sample frame. The SVG is schematic, not a game screenshot, face rig or likeness.',
  example:example+'\nreturn p.state==="planned"?mouthScore.draw(p,9000):p',
}];
export const checks=[{name:'mouthScore holds a required sample-clock closure and produces a schematic SVG',
  code:example+'\nconst t=p.roles.speaker.holds[1].fromFrame;return p.state==="planned"&&mouthScore.at(p,t).roles.speaker.pose[0]===0&&mouthScore.draw(p,t).svg.startsWith("<svg");'}];

const builtins={rest:[.02,.16,.02,0],closed:[0,.27,0,0],open:[.65,.43,.02,0],
  small:[.36,.31,.05,0],wide:[.25,.78,.02,0],round:[.39,.08,.72,0],teeth:[.12,.5,.04,.65]};
const number=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&number(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,lo,hi)=>list(x,4,4)&&x.every(v=>number(v,lo,hi));
const eq=(a,b)=>a.every((x,i)=>x===b[i]);
const restFrame=(frame,rest)=>({fromFrame:frame,toFrame:frame,pose:rest});
const step=(u)=>u*u*(3-2*u);
const sameOrBetter=(l,r)=>!r||l.error<r.error||l.error===r.error&&(l.rank<r.rank||l.rank===r.rank&&l.effort<r.effort);

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('mouthScore: '+why);};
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
      if(['number','string'].includes(typeof x))return x;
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
    fields(input,['sampleRate','frames','roles','shapes','stepFrames','rates','accel','maxBlendFrames','idleGapFrames','idleHoldFrames'],'plan');
    const {sampleRate,frames,roles,shapes={}}=input;
    need(whole(sampleRate,8000,96000)&&whole(frames,Math.ceil(.15*sampleRate),15*sampleRate),'need an 8–96 kHz sample clock and .15–15 s duration');
    const {
      stepFrames=Math.round(sampleRate*.01),rates=[14,11,11,12],accel=[300,240,240,260],
      maxBlendFrames=Math.round(.19*sampleRate),idleGapFrames=Math.round(.43*sampleRate),idleHoldFrames=Math.round(.09*sampleRate),
    }=input;
    need(whole(stepFrames,1,Math.floor(sampleRate*.20))&&whole(maxBlendFrames,1,Math.floor(sampleRate*.6))&&
      whole(idleGapFrames,Math.floor(sampleRate*.04),2*sampleRate)&&whole(idleHoldFrames,1,idleGapFrames),
      'invalid time-grid, blend, or idle constraints');
    need(vec(rates,.1,80)&&vec(accel,1,1200),'need four positive finite modeled speed and acceleration limits');
    const known={...builtins};
    for(const k of names(shapes,0,12,'shapes')) {
      need(!Object.keys(known).some(a=>a.toLowerCase()===k.toLowerCase()),'custom pose collides with existing shape '+k);
      const p=shapes[k];
      need(vec(p,0,1)&&p.every(v=>Math.round(v*1000)/1000===v)&&p[1]+p[2]<=1,
        'each shape needs four 0..1 coordinates at .001 precision and spread+purse <= 1');
      known[k]=p;
    }
    const actors=names(roles,1,4,'roles').sort().map(role=>{
      need(list(roles[role],1,12),role+' needs 1..12 ordered cues');
      let lastFrom=-1;
      const seen=new Set(),cues=roles[role].map(c=>{
        fields(c,['id','within','holdFrames','shapes','preferFrame'],role+' cue');
        const {id:name,within,holdFrames,shapes}=c;
        need(id(name)&&!seen.has(name.toLowerCase()),role+' needs distinct cue names');
        seen.add(name.toLowerCase());
        need(list(within,2,2)&&whole(within[0],lastFrom+1,frames-1)&&whole(within[1],within[0]+1,frames)&&
          whole(holdFrames,1,within[1]-within[0]),name+' needs increasing bounded windows and a positive hold that fits');
        lastFrom=within[0];
        need(list(shapes,1,4)&&shapes.every(k=>typeof k==='string'&&Object.hasOwn(known,k))&&
          new Set(shapes).size===shapes.length,name+' needs 1..4 distinct known shape choices');
        const first=within[0],last=within[1]-holdFrames,preferred=c.preferFrame??Math.round((first+last)/2);
        need(whole(preferred,first,last),'preferFrame must be a feasible start');
        const count=Math.ceil((last-first)/stepFrames)+1;
        need(count<=16,'more than 16 starts for '+name+'; increase stepFrames or narrow the window');
        const alternatives=Array.from({length:count},(_,i)=>Math.min(last,first+i*stepFrames))
          .flatMap(fromFrame=>shapes.map((shape,rank)=>({id:name,shape,rank,fromFrame,toFrame:fromFrame+holdFrames,
            pose:known[shape],error:Math.abs(fromFrame-preferred)})));
        return {id:name,alternatives};
      });
      return {role,cues};
    });
    return {sampleRate,frames,actors,rates,accel,maxBlendFrames,idleGapFrames,idleHoldFrames};
  }

  function solve(actor,m) {
    const {sampleRate,frames,rates,accel,maxBlendFrames,idleGapFrames,idleHoldFrames}=m;
    const rest=builtins.rest;
    const getBlend=(a,b)=>Math.max(0,...a.map((v,i)=>{
      const d=Math.abs(v-b[i]);
      return Math.ceil(sampleRate*Math.max(1.5*d/rates[i], Math.sqrt(6*d/accel[i])));
    }));
    const range=(fromFrame,toFrame,fromPose,toPose,phase)=>
      ({fromFrame,toFrame,fromPose,toPose,phase,ease:eq(fromPose,toPose)?'hold':'smoothstep'});
    function transition(a,b,make=false) {
      const from=a.toFrame,to=b.fromFrame,gap=to-from;
      if(gap<0)return {reason:'holds-overlap',gapFrames:gap};
      // Long unassigned spans must visibly return to the invented rest
      // pose; instead of stretching one ramp across a pause, leave a
      // definite idle interval after both speed-checked transitions.
      if(gap>=idleGapFrames) {
        const out=getBlend(a.pose,rest),back=getBlend(rest,b.pose);
        if(Math.max(out,back)>maxBlendFrames)return {reason:'blend-limit',neededFrames:Math.max(out,back),limitFrames:maxBlendFrames};
        if(out+back+idleHoldFrames>gap)return {reason:'no-idle-room',neededFrames:out+back+idleHoldFrames,gapFrames:gap};
        return {effort:out+back,...(make?{segments:[
          range(from,from+out,a.pose,rest,'release'),range(from+out,to-back,rest,rest,'idle'),
          range(to-back,to,rest,b.pose,'prepare')]}:{})};
      }
      const time=getBlend(a.pose,b.pose);
      if(time>maxBlendFrames)return {reason:'blend-limit',neededFrames:time,limitFrames:maxBlendFrames};
      if(time>gap)return {reason:'transition-too-fast',neededFrames:time,gapFrames:gap};
      const t=from+Math.floor((gap-time)/2);
      return {effort:time,...(make?{segments:[
        range(from,t,a.pose,a.pose,'tail'),range(t,t+time,a.pose,b.pose,'blend'),range(t+time,to,b.pose,b.pose,'lead')]}:{})};
    }

    const start=restFrame(0,rest),end=restFrame(frames,rest);
    let frontier=[{hold:start,error:0,rank:0,effort:0}];
    for(const cue of [...actor.cues,{id:'return-to-rest',alternatives:[{...end,error:0,rank:0}]}]) {
      const reasons={},detail={},ahead=[];
      for(const hold of cue.alternatives) {
        let best;
        for(const p of frontier) {
          const t=transition(p.hold,hold);
          if(t.reason) {
            reasons[t.reason]=(reasons[t.reason]??0)+1;
            detail[t.reason]??={previous:p.hold.id??'rest',previousToFrame:p.hold.toFrame,
              fromFrame:hold.fromFrame,shape:hold.shape??'rest',...t};
          } else {
            const next={hold,back:p,error:p.error+hold.error,rank:p.rank+hold.rank,effort:p.effort+t.effort};
            if(sameOrBetter(next,best))best=next;
          }
        }
        if(best)ahead.push(best);
      }
      if(!ahead.length)return {frontier:{role:actor.role,cue:cue.id,reasons,detail}};
      frontier=ahead;
    }
    const winner=frontier[0],holds=[];
    for(let n=winner;n;n=n.back)holds.push(n.hold);
    holds.reverse();
    const segments=[];
    for(let i=1;i<holds.length;i++) {
      const a=holds[i-1],b=holds[i];
      segments.push(...transition(a,b,true).segments.filter(s=>s.toFrame>s.fromFrame));
      if(b.id)segments.push({...range(b.fromFrame,b.toFrame,b.pose,b.pose,'cue'),cue:b.id,shape:b.shape});
    }
    return {holds:holds.slice(1,-1).map(({id,shape,fromFrame,toFrame})=>({id,shape,fromFrame,toFrame})),
      cost:{timingErrorFrames:winner.error,optionPenalty:winner.rank,blendFrames:winner.effort},segments};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{sampleRate,frames}=m;
    const roles=[],found=[];
    for(const a of m.actors) {
      const result=solve(a,m);
      if(result.frontier)return {...flags,state:'blocked',sampleRate,frames,frontier:result.frontier};
      roles.push([a.role,{holds:result.holds,cost:result.cost}]); found.push([a.role,result.segments]);
    }
    const p={...flags,state:'planned',sampleRate,frames,roles:Object.fromEntries(roles)};
    originals.set(p,{sampleRate,frames,roles:Object.fromEntries(found)});
    return p;
  }
  function original(p){
    const x=originals.get(p);
    need(x,'use the original successful mouthScore.plan in this run');
    return x;
  }
  function at(p,t) {
    const {frames,roles}=original(p);
    need(whole(t,0,frames),'frame must be a sample boundary in the shot');
    return {...flags,state:'modeled',frame:t,roles:Object.fromEntries(Object.entries(roles).map(([role,seg])=>{
      const s=seg.find(x=>t<x.toFrame)??seg.at(-1),u=step((t-s.fromFrame)/(s.toFrame-s.fromFrame));
      return [role,{pose:s.fromPose.map((v,i)=>v+(s.toPose[i]-v)*u),phase:s.phase,...(s.cue?{cue:s.cue}:{})}];
    }))};
  }
  function curve(p,role,fromFrame=0,toFrame) {
    const q=original(p),seg=typeof role==='string'&&Object.hasOwn(q.roles,role)?q.roles[role]:null;
    need(seg,'curve needs a planned role');
    if(toFrame===undefined)toFrame=q.frames;
    need(whole(fromFrame,0,q.frames)&&whole(toFrame,fromFrame,q.frames),'invalid sample range');
    const segments=seg.filter(s=>s.fromFrame<=toFrame&&fromFrame<=s.toFrame).map(s=>
      ({...s,fromPose:s.fromPose.slice(),toPose:s.toPose.slice()}));
    return {...flags,state:'modeled',format:'auteur.mouth-curve/1',role,sampleRate:q.sampleRate,frames:q.frames,segments};
  }
  function draw(p,t) {
    const a=at(p,t),roles=Object.entries(a.roles),height=68,width=108*roles.length;
    const figure=roles.map(([role,r],i)=>{
      const [opening,spread,purse,bite]=r.pose;
      const x=54+i*108,y=29,rx=12+spread*22-purse*5,ry=opening*(13+5*purse);
      const num=v=>v.toFixed(2);
      const interior=opening>0.001?
        '<ellipse cx="'+x+'" cy="'+y+'" rx="'+num(rx)+'" ry="'+num(ry)+'" fill="#36283c" stroke="#dc7485" stroke-width="2"/>'+
        (bite>.04?'<path d="M'+num(x-rx*.65)+' '+num(y-ry*.37)+' H'+num(x+rx*.65)+'" stroke="#ffe8da" stroke-width="'+num(1.5*bite)+'"/>':''):
        '<path d="M'+num(x-rx)+' '+y+' H'+num(x+rx)+'" stroke="#dc7485" stroke-width="2"/>';
      return '<rect x="'+(i*108+3)+'" y="3" width="102" height="62" rx="8" fill="#211e33"/>'+interior+
        '<text x="'+x+'" y="56" fill="#f3deeb" text-anchor="middle" font-family="monospace" font-size="8">'+role+'</text>';
    }).join('');
    return {...flags,state:'proxy',frame:t,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
      '" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Modeled mouth timing">'+figure+'</svg>'};
  }
  return {globals:{mouthScore:{plan,at,curve,draw}}};
}
