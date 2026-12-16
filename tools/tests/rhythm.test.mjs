import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/rhythm.mjs';

const {rhythm:{plan,grid}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}})).globals;
const tempo=[{beat:0,atUs:0},{beat:4,atUs:2000000},{beat:8,atUs:3600000}];
const ex=()=>({fps:24,durationFrames:100,subdivision:2,swing:[2,3],tempo:tempo.map(o=>({...o})),
  cues:[{id:'reveal',align:'downbeat',window:[36,60],prefer:46},{id:'turn',align:'offbeat',window:[50,68],prefer:54}],
  links:[{id:'hold',from:'reveal',to:'turn',frameGap:[10,16]}]});

const stamps=x=>x.map(({id,frame,tick})=>[id,frame,tick]);
test('a later offbeat works globally after a tempo turn even when nearest per-cue snapping would fail',()=>{
  const r=plan(ex());
  assert.equal(r.state,'planned');
  assert.equal(r.source,'provided');
  assert.equal(r.executed,false);
  assert.equal(r.audioVerified,null);
  assert.deepEqual(stamps(r.cues),[['reveal',48,8],['turn',64,11]]);
  assert.deepEqual(r.links,[{id:'hold',frameGap:16,tickGap:3}]);
  assert.equal(r.cues[1].errorUs,0);
  assert.equal(r.summary.weightedFrameShift,12);
});

test('measure exact rational video frame time with no accumulated millisecond rounding',()=>{
  const r=plan({fps:{num:30000,den:1001},durationFrames:120,tempo:[{beat:0,atUs:0},{beat:6,atUs:3003000}],
    maxSnapUs:0,subdivision:2,cues:[{id:'one',window:[1,60],beat:2,align:'beat'},
      {id:'two',window:[61,119],beat:6,align:'beat'}]});
  assert.equal(r.state,'planned');
  assert.deepEqual(r.summary.fps,{num:30000,den:1001});
  assert.deepEqual(r.cues.map(c=>[c.frame,c.frameUs,c.idealUs,c.errorUs]),[[30,1001000,1001000,0],[90,3003000,3003000,0]]);
  const page=grid(r,{start:11,limit:2});
  assert.equal(page.ticks[1].beat,6);
  assert.equal(page.ticks[1].nearestFrame,90);
  assert.equal(page.next,null);
});

test('two frame boundaries can represent a half-frame beat if both are explicitly allowed',()=>{
  const spec={fps:20,durationFrames:40,tempo:[{beat:0,atUs:25000},{beat:2,atUs:1025000}],subdivision:1,maxSnapUs:25000,
    cues:[{id:'early',window:[0,2],prefer:0,beat:0},{id:'late',window:[0,2],prefer:0,beat:0}],
    links:[{id:'follow',from:'early',to:'late',frameGap:[1,1],tickGap:[0,0]}]};
  const r=plan(spec);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.cues.map(x=>[x.frame,x.errorUs]),[[0,-25000],[1,25000]]);
  spec.maxSnapUs=24999;
  const bad=plan(spec);
  assert.equal(bad.state,'blocked');
  assert.equal(bad.failure.reason,'no-grid-frame-in-window');
  assert.equal(grid(bad).ticks[0].nearestFrame,0);
  assert.equal(grid(bad).ticks[0].nearestErrorUs,-25000);
});

test('when preferred-frame deviations tie, choose the tighter musical hit before frame order',()=>{
  const r=plan({fps:20,durationFrames:12,tempo:[{beat:0,atUs:41000},{beat:1,atUs:251000}],
    subdivision:1,maxSnapUs:15000,cues:[{id:'cut',align:'beat',window:[1,5],prefer:3}]});
  assert.equal(r.state,'planned');
  assert.equal(r.cues[0].frame,5);
  assert.equal(r.cues[0].errorUs,-1000);
  assert.equal(r.summary.weightedFrameShift,2);
  assert.equal(r.summary.weightedSnapUs,1000);
});

test('meter changes preserve bar count and subdivided swing preserves each beat boundary',()=>{
  const s=ex();s.meter=[{beat:0,beatsPerBar:4},{beat:4,beatsPerBar:3}];s.subdivision=4;s.swing=[3,4];
  s.cues=[{id:'cut',align:'downbeat',window:[0,95],beat:7,prefer:76}];s.links=[];
  const r=plan(s), p=grid(r,{start:0,limit:6}), q=grid(r,{start:27,limit:4});
  assert.deepEqual(p.ticks.slice(0,5).map(z=>z.idealUs),[0,187500,250000,437500,500000]);
  assert.deepEqual(q.ticks.map(z=>[z.beat,z.sub,z.bar,z.beatOfBar]),[[6,3,2,3],[7,0,3,1],[7,1,3,1],[7,2,3,1]]);
  assert.equal(q.ticks[1].downbeat,true);
  assert.equal(r.cues[0].bar,3);
  assert.equal(r.cues[0].beatOfBar,1);
});

test('musical and absolute dependencies each hold across variable tempo',()=>{
  const spec=ex();
  spec.cues=[{id:'early',beat:3,align:'beat',window:[16,48]},{id:'later',align:'beat',window:[32,85],prefer:47}];
  spec.links=[{id:'twoBeats',from:'early',to:'later',tickGap:[4,4]},{id:'latency',from:'later',to:'early',frameGap:[-25,-18]}];
  const r=plan(spec);
  assert.deepEqual(stamps(r.cues),[['early',36,6],['later',57,10]]);
  assert.deepEqual(r.links,[{id:'twoBeats',frameGap:21,tickGap:4},{id:'latency',frameGap:-21,tickGap:-4}]);
  spec.links[1].frameGap=[-17,-14];
  const bad=plan(spec);
  assert.equal(bad.state,'blocked');
  assert.equal(bad.failure.reason,'unsupported-cue-domain');
  assert.deepEqual(bad.failure.links,['twoBeats','latency']);
});

test('budget refuses partial claims under search and candidate overload',()=>{
  const s=ex();s.maxNodes=1;s.links=[];s.cues=s.cues.map(c=>({...c,align:'grid',window:[0,90]}));
  const limited=plan(s);
  assert.equal(limited.state,'budget');
  assert.equal(limited.failure.reason,'search-budget');
  assert.deepEqual(limited.cues,[]);
  const wide=plan({fps:120,durationFrames:9000,tempo:[{beat:0,atUs:0},{beat:80,atUs:40000000}],
    maxSnapUs:50000,subdivision:4,cues:[{id:'wild',window:[0,8999]}]});
  assert.equal(wide.state,'budget');
  assert.equal(wide.failure.reason,'candidate-budget');
  assert.equal(wide.summary.domainTotalCapped,true);
});

test('branch and bound matches independently enumerated optima across constrained grids',()=>{
  let seed=57037;
  const sample=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let trial=0;trial<40;trial++) {
    // At 20 FPS with 250 ms pulses, all eligible candidates are exact
    // multiples of 5 frames; this oracle never calls the musical generator.
    const cues=Array.from({length:4},(_,i)=>{
      const lo=sample(4)*5,hi=lo+(1+sample(4))*5;
      return {id:'p'+i,align:'beat',window:[lo,hi],prefer:lo+sample(hi-lo+1),weight:1+sample(4)};
    });
    const links=[];
    for(let i=0;i<5;i++){
      const a=i%4,b=(a+1+sample(3))%4, x=(sample(7)-3)*5,y=x+(1+sample(5))*5;
      links.push({id:'r'+i,from:'p'+a,to:'p'+b,frameGap:[x,y]});
    }
    const spec={fps:20,durationFrames:50,tempo:[{beat:0,atUs:0},{beat:8,atUs:2000000}],
      subdivision:1,maxSnapUs:0,cues,links};
    let best=Infinity;
    function enumerate(a) {
      if(a.length===4) {
        if(links.every(({from,to,frameGap:[lo,hi]})=>{
          const gap=a[+to[1]]-a[+from[1]];return gap>=lo&&gap<=hi;
        }))best=Math.min(best,a.reduce((s,x,i)=>s+cues[i].weight*Math.abs(x-cues[i].prefer),0));
        return;
      }
      const [lo,hi]=cues[a.length].window;
      for(let f=lo;f<=Math.min(40,hi);f+=5)enumerate([...a,f]);
    }
    enumerate([]);
    const r=plan(spec);
    assert.equal(r.state,best===Infinity?'blocked':'planned','trial '+trial);
    if(best!==Infinity) assert.equal(r.summary.weightedFrameShift,best,'trial '+trial);
  }
});

test('strict musical inputs reject private accessors, invalid meters, fake receipts and implicit noninteger fps',()=>{
  let read=0;const via=ex();
  Object.defineProperty(via.tempo[0],'atUs',{get(){read++;throw Error('not accessible')}});
  assert.throws(()=>plan(via),/plain value/);assert.equal(read,0);
  assert.throws(()=>plan({...ex(),fps:29.97}),/exact rational/);
  assert.throws(()=>plan({...ex(),subdivision:3}),/even subdivisions/);
  assert.throws(()=>plan({...ex(),meter:[{beat:0,beatsPerBar:4},{beat:3,beatsPerBar:3}]}),/previous barline/);
  assert.throws(()=>grid({state:'planned'}),/original rhythm plan/);
  const x={...ex(),durationFrames:20,cues:[{id:'head',beat:0,window:[0,10]}],links:[]}, p=plan(x);
  assert.equal(grid(p,{start:16}).ticks[0].inHorizon,false);
});

test('real disconnected rhythm slate places a music hit in a new editorial ramp and its choreographed reaction',async()=>{
  const name='auteur-rhythm-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?rhythm');
  async function run(code) {
    const result=await call('run',{code});
    const text=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    const help=await call('help',{goal:'rhythm.plan'});
    assert.match(help.content[0].text,/Fit all cue and cut marks together/);
    const example=await run(api[0].example);
    assert.equal(example.state,'planned');
    assert.equal((await run(api[1].example)).ticks[0].tick,7);
    // Fictional gallery reveal: keep the follow-up turn offbeat after the
    // exact visual source moment that starts the timed rehearsal phase.
    const result=await run(`
      const p=rhythm.plan(${JSON.stringify(ex())});
      const [reveal,turn]=p.cues;
      const edit=editTime.plan({fps:24,sources:{gallery:{fps:24,frames:101}},
        segments:[{id:"gallery",source:"gallery",outputFrames:100,pins:[{at:0,frame:0},{at:100,frame:100}]}],
        beats:[{id:"reveal",segment:"gallery",atFrame:reveal.frame,sourceFrame:48}]});
      const a=Math.round(reveal.frameUs/1000), b=Math.round(turn.frameUs/1000);
      const rehearsalPlan=rehearsal.solve({durationMs:4000,phases:[
        {id:"reveal",lengthMs:[0,0],startMs:[a,a]},
        {id:"turn",lengthMs:[400,800],startMs:[b,b]}],
        rules:[{id:"wait",from:"reveal.start",to:"turn.start",gapMs:[600,700]}]});
      return {edit:edit.state,pin:edit.beats[0],phase:rehearsalPlan.state,
        beatState:p.audioVerified,shift:p.links[0].frameGap};`);
    assert.equal(result.edit,'planned');
    assert.equal(result.pin.atFrame,48);
    assert.equal(result.phase,'planned');
    assert.equal(result.beatState,null);
    assert.equal(result.shift,16);
  } finally { close(); }
});
