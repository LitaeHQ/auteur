// Adapt original fictional gait landings to an offline PCM renderer config.
// No sound files, playback, gait changes, ground inference or game requests.
const tags=['foley','footsteps','surface','contact cue','gait','impact','sound cue','alternating footfalls','emitters'];
const ex=`const p=gait.plan({durationS:2,supports:{deck:{center:[0,0,0],half:[1,2]}},
  marks:{l0:{on:"deck",xy:[-.13,0]},r0:{on:"deck",xy:[.13,0]},l1:{on:"deck",xy:[-.13,.45]},r1:{on:"deck",xy:[.13,.64]}},
  start:{left:"l0",right:"r0"},steps:[{id:"first",landS:[.55,.8],choices:["l1"]},{id:"second",landS:[1.15,1.4],choices:["r1"]}]});
return footFoley.plan(p,{sampleRate:24000,listener:[{atMs:0,pos:[0,-2,1.6]}],
 assets:{stepA:{file:"step_a.wav",frames:8000,impactFrame:480,spanMs:180},
   stepB:{file:"step_b.wav",frames:8000,impactFrame:480,spanMs:180}},
 surfaces:{deck:["stepA","stepB"]}});`;
export const api=[{
  name:'footFoley.plan',
  sig:'footFoley.plan(gaitPlan,{sampleRate,listener,assets,surfaces,repeatGap=1,impactTolMs=0.55,maxTracks=4,maxWork=40000,peakCeilingDb=-2,quiet=[],screens=[],stepMs?})',
  returns:'{state:"planned"|"partial"|"blocked"|"unresolved",source,events?,tracks?,renderSpec?,search,failure?,executed:false,runtimeContact:null,audioVerified:null}',
  required:['state','source','search','runtimeContact','executed'],
  tags,example:ex,
  summary:'Offline. Bind original authored landings to supplied surface/side WAV variants, place each declared impact sample on the output clock, prevent nearby sample repetitions, and pack overlapping tails without moving an active emitter. Export a ready render-foley input from checked asset declarations, not actual audio or contact. See docs/foot-foley.md.',
}];

const meta={source:'authored-footfall-sound-design',executed:false,runtimeContact:null,audioVerified:null,visualConfirmed:null};
const lim='Original virtual landings and supplied asset metadata only. No actual impact, surface, WAV, recorded contact, rendered audio, playback or game provider verified by this planner.';
const eps=1e-8, maxAssetFrames=(4*1024*1024-44)/2;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const ids=x=>typeof x==='string'&&/^[a-z][\w-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const label=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const file=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,78}\.wav$/i.test(x);
const V=(a,k,lim=1000000)=>Array.isArray(a)&&a.length===k&&[...a].every(x=>n(x,-lim,lim));
const same=(a,b)=>a.every((x,j)=>Math.abs(x-b[j])<=eps);
const round=x=>+x.toFixed(7);

export function install({globals,GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('footFoley: '+why);};
  const fields=(x,ks,label)=>need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function plan(receipt,input) {
    fields(input,['sampleRate','listener','assets','surfaces','repeatGap','impactTolMs','maxTracks','maxWork',
      'peakCeilingDb','quiet','screens','stepMs'],'score');
    need(typeof globals.gait?.landings==='function','original gait landing helper unavailable');
    const chosen=globals.gait.landings(receipt);
    const {sampleRate:rate,listener,assets,surfaces,repeatGap=1,impactTolMs=.55,maxTracks=4,maxWork=40000,
      peakCeilingDb=-2,quiet=[],screens=[],stepMs}=structuredClone(input);
    need([24000,32000,44100,48000].includes(rate)&&int(repeatGap,0,3)&&n(impactTolMs,.05,.95)&&int(maxTracks,1,4)&&
      int(maxWork,1,200000)&&n(peakCeilingDb,-40,0)&&(stepMs===undefined||int(stepMs,20,500)),'rate, repeat, alignment, track, peak, grid or search bound invalid');
    const durationMs=Math.ceil(chosen.durationS*1000-eps);
    const report={work:0,cap:maxWork,exhaustive:true,clipAttempts:0,packAttempts:0};
    const findings={noSurface:0,wrongSide:0,clipRange:0,repeat:0,polyphony:0,grid:0};
    const base=()=>({...meta,sourceDurationS:chosen.durationS,durationMs,search:report,findings,limits:lim});
    const fail=(reason,detail={})=>({...base(),state:report.exhaustive?'blocked':'unresolved',failure:{reason,...detail}});
    if(!int(durationMs,100,12000)) return fail('render-window-exceeds-12-seconds');

    need(Array.isArray(listener)&&int(listener.length,1,16),'listener needs 1..16 pose keys on the rendered clock');
    let t=-1, yaw=0;
    for(const a of listener) {
      fields(a,['atMs','pos','headingDeg'],'listener');
      const h=a.headingDeg===undefined?0:a.headingDeg;
      need(int(a.atMs,t+1,durationMs)&&V(a.pos,3)&&n(h,-360,360),'listener needs ordered XYZ/heading keys');
      need(t===-1?a.atMs===0:Math.abs(((h-yaw)%360+540)%360-180)<179,'listener starts at zero; use intermediate yaw keys before a half turn');
      t=a.atMs;yaw=h;
    }
    need(listener.length===1||t===durationMs,'moving listener needs a final key at rounded-up audio duration');
    need(Array.isArray(quiet)&&quiet.length<=8&&Array.isArray(screens)&&screens.length<=8,'up to eight quiet windows and screens');
    let end=0;
    for(const q of quiet) {
      fields(q,['fromMs','toMs','maxPeakDb'],'quiet');
      need(int(q.fromMs,end,durationMs-5)&&int(q.toMs,q.fromMs+5,durationMs)&&n(q.maxPeakDb===undefined?-48:q.maxPeakDb,-90,0),
        'quiet windows need disjoint ordered times and bounded peaks');
      end=q.toMs;
    }
    const screenIds=new Set();
    for(const q of screens) {
      fields(q,['id','a','b','z','lossDb'],'screen');
      need(ids(q.id)&&!screenIds.has(q.id)&&V(q.a,2)&&V(q.b,2)&&V(q.z,2)&&q.z[1]-q.z[0]>=.05&&
        Math.hypot(q.a[0]-q.b[0],q.a[1]-q.b[1])>=.05&&n(q.lossDb,0,60),'screen needs unique ID, finite spread and bounded attenuation');
      screenIds.add(q.id);
    }

    need(obj(assets)&&int(Object.keys(assets).length,1,8)&&Object.keys(assets).every(ids),'use 1..8 named audio assets');
    const bank=new Map();
    for(const [id,q] of Object.entries(assets)) {
      fields(q,['file','frames','offsetFrames','impactFrame','spanMs'],id+' asset');
      const {frames,offsetFrames=0,impactFrame,spanMs}=q;
      need(file(q.file)&&int(frames,1,maxAssetFrames)&&int(offsetFrames,0,frames-1)&&int(impactFrame,offsetFrames,frames-1)&&
        int(spanMs,5,12000),'asset needs basename WAV, declared length, source impact sample and retained cue span');
      bank.set(id,{...q,offsetFrames});
    }
    need(obj(surfaces)&&int(Object.keys(surfaces).length,1,16)&&Object.keys(surfaces).every(label),'surfaces need named recording choices');
    const palette=new Map();
    for(const [id,q] of Object.entries(surfaces)) {
      need(Array.isArray(q)&&int(q.length,1,8),id+' surface needs 1..8 recordings');
      const unique=new Set();
      palette.set(id,[...q].map((r,j)=>{
        const x=typeof r==='string'?{sound:r}:r;
        fields(x,['sound','side','cost','gainDb','attackMs','releaseMs'],id+' recording choice');
        const {sound,side='either',cost=j,gainDb=0,attackMs=0,releaseMs=0}=x, data=bank.get(sound);
        need(data&&['left','right','either'].includes(side)&&int(cost,0,10000)&&n(gainDb,-60,0)&&
          int(attackMs,0,data.spanMs)&&int(releaseMs,0,data.spanMs-attackMs),id+' recording choice contains invalid sound, side, gain or fade');
        need(!unique.has(sound+'/'+side),id+' repeats a sound/side choice');unique.add(sound+'/'+side);
        return {sound,side,cost,gainDb,attackMs,releaseMs,data};
      }).sort((a,b)=>a.cost-b.cost));
    }

    const asFrame=ms=>Math.ceil(ms*rate/1000);
    function aligned(foot,v) {
      const expected=foot.atS*1000,lead=(v.data.impactFrame-v.data.offsetFrames)*1000/rate;
      const ideal=expected-lead,approx=Math.floor(ideal),starts=[];
      for(let fromMs=approx-1;fromMs<=approx+2;fromMs++) {
        const toMs=fromMs+v.data.spanMs;
        if(fromMs<0||toMs>durationMs) continue;
        const first=asFrame(fromMs), last=asFrame(toMs),count=last-first;
        if(v.data.offsetFrames+count>v.data.frames||v.data.impactFrame-v.data.offsetFrames>=count) continue;
        const impactFrame=first+v.data.impactFrame-v.data.offsetFrames,actual=impactFrame*1000/rate;
        const errorMs=actual-expected;
        if(actual<fromMs+v.attackMs-eps||actual>toMs-v.releaseMs+eps) continue;
        if(Math.abs(errorMs)<=impactTolMs+eps) starts.push({fromMs,toMs,first,last,errorMs,impactFrame});
      }
      starts.sort((a,b)=>Math.abs(a.errorMs)-Math.abs(b.errorMs)||a.fromMs-b.fromMs);
      return starts[0]?{...v,...starts[0],foot}:null;
    }

    const options=[];
    for(const foot of chosen.landings) {
      const variants=palette.get(foot.on);
      if(!variants) {findings.noSurface++;return fail('missing-surface-bank',{step:foot.id,surface:foot.on});}
      const next=[];
      for(const v of variants) {
        if(v.side!=='either'&&v.side!==foot.side) {findings.wrongSide++;continue;}
        const x=aligned(foot,v);
        if(!x) {findings.clipRange++;continue;}
        next.push(x);
      }
      if(!next.length) return fail('no-complete-slice-aligns-with-landing',{step:foot.id,surface:foot.on,atS:foot.atS});
      options.push(next);
    }

    function tick(kind) {
      if(report.work>=maxWork){report.exhaustive=false;return false;}
      report.work++;report[kind]++;return true;
    }
    function assignNames(count) {
      const used=new Set(screenIds);
      return Array.from({length:count},()=>{
        for(let i=0;i<32;i++) {
          const id='impact'+i;
          if(!used.has(id)){used.add(id);return id;}
        }
      });
    }
    function build(tracks) {
      const names=assignNames(tracks.length),raw=tracks.map((track,j)=>{
        const path=[{atMs:0,pos:[...track[0].foot.pos]}];
        function mark(atMs,pos) {
          const prior=path.at(-1);
          if(prior.atMs===atMs) {
            need(same(prior.pos,pos),'internal temporal lane conflict');
          } else path.push({atMs,pos:[...pos]});
        }
        for(const x of track){mark(x.fromMs,x.foot.pos);mark(x.toMs,x.foot.pos);}
        mark(durationMs,track.at(-1).foot.pos);
        const cues=track.map(x=>({fromMs:x.fromMs,toMs:x.toMs,sound:x.sound,offsetFrames:x.data.offsetFrames,
          gainDb:x.gainDb,attackMs:x.attackMs,releaseMs:x.releaseMs}));
        return {id:names[j],path,cues,maxTrimDb:12};
      });
      const breaks=new Set([0,durationMs-1]);
      const mark=x=>{if(int(x,0,durationMs-1)) breaks.add(x);};
      const slice=x=>{mark(x.fromMs);mark(x.fromMs-1);mark(x.toMs);mark(x.toMs-1);};
      for(const x of listener) {mark(x.atMs);mark(x.atMs-1);}
      for(const q of quiet) slice(q);
      for(const role of raw) {
        for(const k of role.path){mark(k.atMs);mark(k.atMs-1);}
        for(const c of role.cues){slice(c);mark(c.fromMs+c.attackMs);mark(c.toMs-c.releaseMs);}
      }
      const grid=(stepMs===undefined?[100,125,150,200,250,333,500]:[stepMs]).find(k=>{
        const times=new Set(breaks);
        for(let t=0;t<durationMs;t+=k) times.add(t);
        return times.size<=128;
      });
      if(grid===undefined) return null;
      const used=[...new Set(tracks.flat().map(x=>x.sound))].sort();
      const renderSpec={format:'auteur.foley-asset-mix/1',sampleRate:rate,
        assets:Object.fromEntries(used.map(sound=>[sound,{file:bank.get(sound).file}])),
        scene:{listener,sources:raw,durationMs,peakCeilingDb,quiet,screens,stepMs:grid}};
      return {names,renderSpec};
    }

    function pack(clips,upper) {
      const sorted=[...clips].sort((a,b)=>a.fromMs-b.fromMs||a.toMs-b.toMs||a.foot.atS-b.foot.atS);
      // Counts alone can invalidate a seemingly correct one-channel coloring.
      // Consider differences between existing tracks and try stationarity-safe
      // packing exactly within the explicit finite work budget.
      for(let cap=1;cap<=upper;cap++) {
        const tracks=[];
        function group(i) {
          if(!tick('packAttempts')) return null;
          if(i===sorted.length) {
            const out=build(tracks);
            if(!out) {findings.grid++;return null;}
            return {...out,tracks:tracks.map(x=>[...x])};
          }
          const q=sorted[i],shape=new Set();
          for(const lane of tracks) {
            const p=lane.at(-1);
            if(lane.length>=4||p.toMs>q.fromMs||
               p.toMs===q.fromMs&&!same(p.foot.pos,q.foot.pos)) continue;
            const key=[lane.length,p.toMs,...p.foot.pos].join('/');
            if(shape.has(key)) continue;
            shape.add(key);
            lane.push(q);
            const out=group(i+1);
            lane.pop();
            if(out||!report.exhaustive) return out;
          }
          if(tracks.length<cap) {
            tracks.push([q]);
            const out=group(i+1);
            tracks.pop();
            if(out||!report.exhaustive) return out;
          }
          return null;
        }
        const out=group(0);
        if(out||!report.exhaustive) return out;
      }
      findings.polyphony++;
      return null;
    }

    let best=null;
    const history=[],floor=Array(options.length+1).fill(0);
    for(let i=options.length-1;i>=0;i--) floor[i]=floor[i+1]+options[i][0].cost;
    function search(j,cost) {
      if(best&&cost+floor[j]>best.cost) return;
      if(j===options.length) {
        // Equal-cost alternatives only matter if they can use fewer lanes.
        const cap=best&&cost===best.cost?best.tracks.length-1:maxTracks;
        if(cap<=0) return;
        const p=pack(history,cap);
        if(p) best={...p,cost,history:[...history]};
        return;
      }
      for(const x of options[j]) {
        if(!tick('clipAttempts')) return;
        if(repeatGap&&history.slice(-repeatGap).some(prior=>prior.sound===x.sound)) {findings.repeat++;continue;}
        history.push(x);search(j+1,cost+x.cost);history.pop();
        if(!report.exhaustive) return;
      }
    }
    search(0,0);
    if(!best) return fail(report.exhaustive?'no-recording-and-track-assignment':'work-budget');
    const laneMap=new Map();
    for(const [j,lane] of best.tracks.entries()) for(const x of lane) laneMap.set(x.foot.id,best.names[j]);
    const events=best.history.map(x=>({id:x.foot.id,side:x.foot.side,surface:x.foot.on,mark:x.foot.mark,
      landingS:x.foot.atS,pos:x.foot.pos,sound:x.sound,emitter:laneMap.get(x.foot.id),fromMs:x.fromMs,toMs:x.toMs,
      impactOutputFrame:x.impactFrame,alignmentErrorMs:round(x.errorMs)}));
    return {...base(),state:report.exhaustive?'planned':'partial',events,tracks:best.tracks.length,cost:best.cost,renderSpec:best.renderSpec};
  }
  return {globals:{footFoley:{plan}}};
}
