// Fit a declared musical grid to authored edit frames, then write an editable SMF.
// No media, audio playback or analysis, live sequencing, hardware MIDI or file access.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';

const tags=['music scoring','tempo conform','picture hit points','MIDI export','composing','edit to picture','tempo map','soundtrack','spotting'];
const example='const s={format:"auteur.score-sync/1",title:"Night arrival",fps:{num:24000,den:1001},anchors:[{id:"start",frame:0,tick:0},{id:"reveal",frame:48,tick:3840},{id:"end",frame:120,tick:7680}],checks:[{id:"door",frame:84,tick:5760}],tracks:[{name:"Keys",channel:1,program:4,notes:[{tick:3840,length:960,pitch:57,velocity:85}]}]}; ';
export const api=[
  {name:'scoreSync.plan',tags,sig:'scoreSync.plan({format,title,fps,anchors,tracks,checks?,meter?,ppqn?,tempoRangeBpm?,maxStepBpm?,anchorToleranceUs?})',
    returns:'{state:"planned"|"blocked",anchors,checks,tempo,tracks,maxAnchorErrorUs,musicalTimingVerified:null,executed:false}',
    summary:'Offline. Fit an editable MIDI tempo map from ordered picture-frame to musical-tick anchors, with bounded tempo and tempo jumps. Verify exact rational encoded timing and independent declared hits before export. Does not detect a beat in media or play any audio. See docs/score-sync.md.',example:example+'return scoreSync.plan(s);'},
  {name:'scoreSync.forEdit',tags,sig:'scoreSync.forEdit(editPlan,scoreSpec)',
    returns:'{state:"planned"|"blocked",anchors,checks,tempo,musicalTimingVerified:null,executed:false}',
    summary:'Resolve frame spot points by original editTime segment start/end plus optional integer frame offsets. Anchors must span the same edit exactly. Result stays authored and can encode without touching the actual picture. Use a confirmed exact rational FPS for fractional edits.',
    example:'const e=editTime.plan({fps:24,sources:{wide:{fps:24,frames:96}},segments:[{id:"intro",source:"wide",outputFrames:96,pins:[{at:0,frame:0},{at:96,frame:96}]}]}); '+example+'s.fps=24;s.anchors=[{id:"start",segment:"intro",tick:0},{id:"end",segment:"intro",edge:"end",tick:7680}];s.checks=[];return scoreSync.forEdit(e,s);'},
  {name:'scoreSync.midi',tags,sig:'scoreSync.midi(plan)',
    returns:'{state:"encoded",mimeType,bytes,sha256,base64,musicalTimingVerified:null,executed:false}',
    summary:'Encode the original successful receipt as an editable type 1 MIDI file: conductor track, meter, markers and one instrument per channel. Inline base64 bytes or use the local export-score-midi.mjs CLI. No playback, rendering, DAW or game calls.',example:example+'const m=scoreSync.midi(scoreSync.plan(s));return {state:m.state,bytes:m.bytes,sha256:m.sha256};'},
];

const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.,()-]{0,47}$/.test(x);
const gcd=(a,b)=>b?gcd(b,a%b):a;
const big=BigInt, MAX_TICK=8_000_000;
const abs=x=>x<0n?-x:x;
const nearest=(a,b)=>a<0n?-nearest(-a,b):(a+b/2n)/b;
const round=x=>+x.toFixed(6)||0;
const bytes=(...n)=>Buffer.from(n);

function variable(x) {
  const b=[x&127];
  for(x>>>=7;x;x>>>=7)b.unshift((x&127)|128);
  return Buffer.from(b);
}
function chunk(type,payload) {
  const h=Buffer.alloc(8);h.write(type,0,'ascii');h.writeUInt32BE(payload.length,4);
  return Buffer.concat([h,payload]);
}
function meta(type,text) {
  const b=typeof text==='string'?Buffer.from(text,'ascii'):text;
  return Buffer.concat([bytes(255,type),variable(b.length),b]);
}
function track(events,last) {
  let prev=0;
  events.push({tick:last,z:99,payload:meta(47,bytes())});
  return chunk('MTrk',Buffer.concat(events.sort((a,b)=>a.tick-b.tick||a.z-b.z).flatMap(e=>{
    const d=e.tick-prev;prev=e.tick;return [variable(d),e.payload];
  })));
}
function encode(s) {
  const c=[{tick:0,z:0,payload:meta(3,s.title)}];
  for(const t of s.tempos) c.push({tick:t.tick,z:1,
    payload:meta(81,bytes(t.usPerQuarter>>16,(t.usPerQuarter>>8)&255,t.usPerQuarter&255))});
  for(const m of s.meter) c.push({tick:m.tick,z:2,payload:meta(88,bytes(m.beats,Math.log2(m.unit),m.metronomeClocks,8))});
  for(const p of [...s.anchors,...s.checks]) c.push({tick:p.tick,z:3,payload:meta(6,p.id)});
  const ts=[track(c,s.last)];
  for(const t of s.tracks) {
    const ch=t.channel-1, es=[{tick:0,z:0,payload:meta(3,t.name)}];
    if(t.program!==null) es.push({tick:0,z:1,payload:bytes(192|ch,t.program)});
    for(const n of t.notes) {
      es.push({tick:n.tick,z:3,payload:bytes(144|ch,n.pitch,n.velocity)});
      es.push({tick:n.tick+n.length,z:2,payload:bytes(128|ch,n.pitch,0)});
    }
    ts.push(track(es,s.last));
  }
  const header=Buffer.alloc(6);
  header.writeUInt16BE(1,0);header.writeUInt16BE(ts.length,2);header.writeUInt16BE(s.ppqn,4);
  return Buffer.concat([chunk('MThd',header),...ts]);
}

export function install({GtaError,globals}) {
  const plans=new WeakMap();
  const need=(ok,msg)=>{if(!ok) throw new GtaError('scoreSync: '+msg);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');
    return d.value;
  }
  function rec(o,keys,where) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain '+where+' record');
    need(xs.every(k=>typeof k==='string'&&keys.includes(k)),'unexpected '+where+' field');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,msg) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,msg);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function fpsOf(f) {
    if(typeof f==='number') {need(int(f,12,120),'give integer FPS or exact {num,den}');return {num:f,den:1};}
    const {num,den}=rec(f,['num','den'],'frame rate');
    need(int(num,12,120000)&&int(den,1,1001)&&num/den>=12&&num/den<=120,'invalid frame rate');
    const g=gcd(num,den);return {num:num/g,den:den/g};
  }
  function make(raw,edit=null) {
    const cfg=rec(raw,['format','title','fps','anchors','checks','tracks','meter','ppqn','tempoRangeBpm','maxStepBpm','anchorToleranceUs'],'score');
    const {format,title,ppqn=960,anchorToleranceUs=250,maxStepBpm=40,tempoRangeBpm=[45,210]}=cfg;
    need(format==='auteur.score-sync/1'&&label(title),'provide format auteur.score-sync/1 and a portable ASCII title');
    need(int(ppqn,96,9600)&&ppqn%24===0&&int(anchorToleranceUs,0,5000)&&int(maxStepBpm,1,180),'invalid PPQN (need multiple of 24), anchor tolerance or tempo-step limit');
    const range=list(tempoRangeBpm,2,2,'provide [minimum,maximum] BPM');
    need(range.every(x=>int(x,30,300))&&range[0]<=range[1],'tempo bounds must be ordered in 30..300 BPM');
    const fps=fpsOf(cfg.fps??edit?.fps);
    if(edit) need(Math.abs(fps.num/fps.den-edit.fps)<1e-8,'given exact frame rate does not match the edit');
    const maxFrame=Math.min(edit?.outputFrames??Infinity,Math.floor(3600*fps.num/fps.den));
    const seen=new Set(), marked=new Set();
    function point(o,check) {
      const keys=['id','tick','frame',...(edit?['segment','edge','offsetFrames']:[]),...(check?['toleranceUs']:[])];
      const p=rec(o,keys,check?'held-out check':'anchor');
      need(id(p.id)&&!seen.has(p.id)&&int(p.tick,0,MAX_TICK)&&!marked.has(p.tick),'use unique spot IDs and musical ticks');
      seen.add(p.id);marked.add(p.tick);
      let frame=p.frame;
      if(p.segment!==undefined) {
        const part=edit?.segments.find(x=>x.id===p.segment);
        need(frame===undefined&&part&&['start','end'].includes(p.edge??'start')&&int(p.offsetFrames??0,-12000,12000),'use a known segment edge and offsets, not both a frame and an edge');
        frame=((p.edge??'start')==='start'?part.atFrame:part.endFrame)+(p.offsetFrames??0);
      } else need(p.edge===undefined&&p.offsetFrames===undefined,'edge or offset requires a segment');
      need(int(frame,0,maxFrame),'spot frame outside the picture bounds');
      const toleranceUs=check?p.toleranceUs??10000:anchorToleranceUs;
      need(int(toleranceUs,0,50000),'spot tolerance must be integer microseconds <= 50000');
      return {id:p.id,tick:p.tick,frame,toleranceUs};
    }
    const anchors=list(cfg.anchors,2,18,'provide 2..18 ordered anchors').map(o=>point(o,false));
    need(anchors[0].tick===0&&anchors[0].frame===0&&anchors.every((p,i)=>!i||p.tick>anchors[i-1].tick&&p.frame>anchors[i-1].frame),'anchors start at frame/tick 0 and increase strictly');
    const end=anchors.at(-1),last=end.tick;
    if(edit) need(end.frame===edit.outputFrames,'last anchor must be at the exclusive end of the edit');
    const checks=list(cfg.checks??[],0,18,'provide up to 18 held-out hits').map(o=>point(o,true)).sort((a,b)=>a.tick-b.tick);
    need(checks.every(p=>p.tick<last&&p.frame<end.frame),'held-out hits must be inside the picture and score');
    const meter=list(cfg.meter??[{tick:0,beats:4,unit:4}],1,12,'provide 1..12 meter entries').map(o=>{
      const {tick,beats,unit,metronomeClocks=96/unit}=rec(o,['tick','beats','unit','metronomeClocks'],'meter');
      need(int(tick,0,last-1)&&int(beats,1,32)&&[2,4,8,16].includes(unit)&&int(metronomeClocks,1,255),'invalid meter or metronome clocks');
      return {tick,beats,unit,metronomeClocks};
    });
    need(meter[0].tick===0&&meter.every((m,i)=>{
      if(!i)return true;
      const p=meter[i-1];return m.tick>p.tick&&(m.tick-p.tick)%(p.beats*ppqn*4/p.unit)===0;
    }),'meter changes must start at zero and follow the prior bar grid');
    const channels=new Set(),names=new Set();
    let notesCount=0;
    const tracks=list(cfg.tracks,1,16,'provide 1..16 instrument tracks').map(o=>{
      const {name,channel,program=channel===10?null:0,notes}=rec(o,['name','channel','program','notes'],'instrument track');
      need(label(name)&&!names.has(name)&&int(channel,1,16)&&!channels.has(channel),'give each portable track name and channel once');
      need(channel===10?program===null:int(program,0,127),'channel 10 is percussion (no program); others use MIDI program 0..127');
      names.add(name);channels.add(channel);
      const ns=list(notes,1,192,'provide 1..192 notes per track').map(n=>{
        const {tick,length,pitch,velocity}=rec(n,['tick','length','pitch','velocity'],'note');
        need(int(tick,0,last-1)&&int(length,1,last-tick)&&int(pitch,0,127)&&int(velocity,1,127),'note exceeds score bounds or has invalid pitch/velocity');
        return {tick,length,pitch,velocity};
      }).sort((a,b)=>a.tick-b.tick||a.pitch-b.pitch);
      const ends=new Map();
      for(const n of ns) {
        need((ends.get(n.pitch)??0)<=n.tick,'overlapping same-pitch notes on one channel are ambiguous');
        ends.set(n.pitch,n.tick+n.length);
      }
      notesCount+=ns.length;
      return {name,channel,program,notes:ns};
    });
    need(notesCount<=192,'score supports up to 192 authored notes total');
    return {title,ppqn,range,anchors,checks,meter,tracks,maxStepBpm,fps,last,end,notesCount};
  }
  function report(raw,edit) {
    const s=make(raw,edit),{fps,ppqn,anchors,checks}=s;
    const common={source:edit?'supplied-edit-plan':'supplied-picture-frames',executed:false,musicalTimingVerified:null,fps,ppqn,endFrame:s.end.frame,endTick:s.last,
      limitsOfEvidence:'Declared frames and exact encoded MIDI scheduling only. No picture, waveform, musical quality, DAW playback, live game, or hardware timing assessed.'};
    const block=(reason,failure)=>({...common,state:'blocked',reason,failure});
    const frameUnits=big(fps.den)*1000000n*big(ppqn),den=big(fps.num),usec=den*big(ppqn);
    let elapsed=0n;
    const tempos=[];
    for(let i=0;i<anchors.length-1;i++) {
      const a=anchors[i],b=anchors[i+1],step=big(b.tick-a.tick);
      // Quantize against the intended endpoint and carried error, not independent float intervals.
      const period=Number(nearest(big(b.frame)*frameUnits-elapsed*den,step*den)), bpm=60000000/period;
      if(!int(period,1,0xffffff)||period*s.range[0]>60000000||period*s.range[1]<60000000)
        return block('tempo-outside-range',{from:a.id,to:b.id,requiredBpm:period>0?round(bpm):null,tempoRangeBpm:s.range.slice()});
      if(i&&Math.abs(bpm-60000000/tempos[i-1].usPerQuarter)>s.maxStepBpm)
        return block('tempo-step-too-large',{from:a.id,to:b.id,previousBpm:tempos[i-1].bpm,requiredBpm:round(bpm),maxStepBpm:s.maxStepBpm});
      tempos.push({tick:a.tick,usPerQuarter:period,bpm:round(bpm),elapsed});
      elapsed+=step*big(period);
    }
    function measure(p) {
      const t=tempos.findLast(t=>t.tick<=p.tick),played=t.elapsed+big(p.tick-t.tick)*big(t.usPerQuarter);
      const err=played*den-big(p.frame)*frameUnits;
      return {...p,encodedUs:round(Number(played)/ppqn),errorUs:round(Number(err)/Number(usec)),withinTolerance:abs(err)<=big(p.toleranceUs)*usec};
    }
    const fits=anchors.map(measure),held=checks.map(measure);
    const bad=fits.find(x=>!x.withinTolerance);
    if(bad) return block('anchor-quantization-exceeds-tolerance',bad);
    const fail=held.find(x=>!x.withinTolerance);
    if(fail) return {...block('held-out-picture-hit-missed',fail),anchors:fits,checks:held};
    const r={...common,state:'planned',anchors:fits,checks:held,maxAnchorErrorUs:Math.max(...fits.map(p=>Math.abs(p.errorUs))),
      tempo:tempos.map(({elapsed,...t})=>t),meter:s.meter.map(m=>({...m})),notes:s.notesCount,
      tracks:s.tracks.map(({name,channel,program,notes})=>({name,channel,program,notes:notes.length}))};
    plans.set(r,{...s,tempos});
    return r;
  }
  function forEdit(p,score) {
    need(typeof globals?.editTime?.boundaries==='function','editTime is unavailable');
    return report(score,globals.editTime.boundaries(p));
  }
  function binary(plan) {
    const s=plans.get(plan);need(s,'use the original successful score receipt in this run');
    return encode(s);
  }
  function midi(p) {
    const data=binary(p);
    return {state:'encoded',mimeType:'audio/midi',bytes:data.length,
      sha256:createHash('sha256').update(data).digest('hex'),base64:data.toString('base64'),musicalTimingVerified:null,executed:false};
  }
  return {globals:{scoreSync:{plan:raw=>report(raw),forEdit,midi}},binary};
}
