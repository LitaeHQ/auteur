import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/mouth_score.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {mouthScore:{plan,at,curve,draw}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function scene() {
  return {sampleRate:24000,frames:36000,roles:{speaker:[
    {id:'open',within:[4500,6500],holdFrames:1200,shapes:['open','small']},
    {id:'close',within:[8800,11100],holdFrames:720,shapes:['closed']},
    {id:'round',within:[14500,17000],holdFrames:1200,shapes:['round']},
  ]}};
}
const exact=(id,from,hold,shape)=>({id,within:[from,from+hold],holdFrames:hold,shapes:[shape]});
const timing=(p,role='speaker')=>p.roles[role].holds.map(h=>h.fromFrame);

test('all authored cue windows survive with exact closure duration and no gap in the modeled timeline',()=>{
  const s=scene(),p=plan(s),c=curve(p,'speaker'),{segments}=c;
  assert.equal(p.state,'planned');
  assert.equal(p.runtimeSpeech,null);
  assert.equal(p.executed,false);
  assert.equal(p.visualConfirmed,null);
  assert.equal(segments[0].fromFrame,0);
  assert.equal(segments.at(-1).toFrame,36000);
  for(const [i,x] of segments.entries()) {
    if(i)assert.deepEqual([x.fromFrame,x.fromPose],[segments[i-1].toFrame,segments[i-1].toPose]);
    assert.ok(x.fromFrame<x.toFrame);
  }
  for(const [i,h] of p.roles.speaker.holds.entries()) {
    const cue=s.roles.speaker[i];
    assert.ok(h.fromFrame>=cue.within[0]&&h.toFrame<=cue.within[1]);
    assert.equal(h.toFrame-h.fromFrame,cue.holdFrames);
  }
  const h=p.roles.speaker.holds[1];
  for(let f=h.fromFrame;f<h.toFrame;f++)assert.equal(at(p,f).roles.speaker.pose[0],0);
  assert.deepEqual(at(p,36000).roles.speaker.pose,[.02,.16,.02,0]);
});

test('each cubic ramp satisfies analytic peak velocity and acceleration limits',()=>{
  const s=scene(),p=plan(s);
  for(const v of curve(p,'speaker').segments.filter(x=>x.ease==='smoothstep')) {
    const t=(v.toFrame-v.fromFrame)/s.sampleRate;
    const rates=[14,11,11,12],accel=[300,240,240,260];
    for(const [i,p] of v.fromPose.entries()) {
      const d=Math.abs(p-v.toPose[i]);
      assert.ok(1.5*d/t<=rates[i]+1e-9);
      assert.ok(6*d/t**2<=accel[i]+1e-9);
    }
    const mid=Math.floor((v.fromFrame+v.toFrame)/2),u=(mid-v.fromFrame)/(v.toFrame-v.fromFrame);
    near(at(p,mid).roles.speaker.pose[0],v.fromPose[0]+(v.toPose[0]-v.fromPose[0])*u*u*(3-2*u));
  }
});

test('choose a smaller articulation if physically modeled ramp limits prevent a preferred broad shape',()=>{
  const s=scene();
  s.roles.speaker[0]={...exact('open',5000,1000,'open'),shapes:['open','small']};
  s.roles.speaker[1]=exact('close',8400,500,'closed');
  s.roles.speaker[2]=exact('round',15000,1000,'round');
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.roles.speaker.holds[0].shape,'small');
  s.roles.speaker[0].shapes=['open'];
  const b=plan(s);
  assert.equal(b.state,'blocked');
  assert.equal(b.frontier.cue,'close');
  assert.ok(b.frontier.detail['transition-too-fast'].neededFrames>2400);
});

test('sample-frame timing and preferred shapes agree with exhaustive alternate solves',()=>{
  const s=scene();
  s.stepFrames=800;
  s.roles.speaker=[
    {id:'open',within:[4500,6500],holdFrames:1200,shapes:['open','small'],preferFrame:5300},
    {id:'close',within:[8000,9500],holdFrames:700,shapes:['closed'],preferFrame:8000},
  ];
  const p=plan(s),feasible=[];
  for(const a of [4500,5300])for(const b of [8000,8800])for(const [rank,choice] of ['open','small'].entries()) {
    const candidate=plan({...s,roles:{speaker:[exact('open',a,1200,choice),exact('close',b,700,'closed')]}});
    if(candidate.state==='planned')feasible.push([Math.abs(a-5300)+Math.abs(b-8000),rank,candidate.roles.speaker.cost.blendFrames]);
  }
  feasible.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
  assert.ok(feasible.length>1);
  assert.deepEqual(Object.values(p.roles.speaker.cost),feasible[0]);
});

test('exactly pinned micro-closure at 44.1k survives because there is no video-FPS rounding',()=>{
  const s={sampleRate:44100,frames:29400,roles:{reader:[exact('click',4323,17,'closed')]}};
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.roles.reader.holds,[{id:'click',shape:'closed',fromFrame:4323,toFrame:4340}]);
  assert.equal(at(p,4333).roles.reader.pose[0],0);
  const c=curve(p,'reader',4333,4333);
  assert.equal(c.sampleRate,44100);
  assert.equal(c.segments.length,1);
  assert.deepEqual([c.segments[0].fromFrame,c.segments[0].toFrame],[4323,4340]);
});

test('a long cue gap returns to rest instead of stretching visible speech across the silence',()=>{
  const s=scene();s.roles.speaker=[exact('open',6500,600,'open'),exact('close',23000,500,'closed')];
  const p=plan(s),g=curve(p,'speaker').segments.find(x=>x.phase==='idle'&&x.fromFrame>7100);
  assert.ok(g.toFrame-g.fromFrame>=.09*24000);
  assert.deepEqual(at(p,13000).roles.speaker.pose,[.02,.16,.02,0]);
  assert.equal(at(p,13000).roles.speaker.phase,'idle');
  s.idleGapFrames=3200;s.idleHoldFrames=3200;
  s.roles.speaker[0]=exact('open',4500,600,'open');
  const x=plan(s);
  assert.equal(x.state,'blocked');
  assert.ok(x.frontier.reasons['no-idle-room']);
});

test('ordered cue holds cannot spill or be silently skipped',()=>{
  const s=scene();s.roles.speaker=[exact('open',6500,2000,'closed'),exact('stillclosed',7900,1200,'closed')];
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.frontier.cue,'stillclosed');
  assert.ok(p.frontier.reasons['holds-overlap']);
  assert.throws(()=>at(p,0),/original successful/);
  const s2=scene();s2.maxBlendFrames=100;
  const b=plan(s2);
  assert.ok(b.frontier.reasons['blend-limit']);
});

test('different actors share the same sample clock but can hold different proxy shapes simultaneously',()=>{
  const s=scene();s.roles.reader=[exact('echo',9750,300,'round')];
  const p=plan(s);
  assert.deepEqual(timing(p,'reader'),[9750]);
  const a=at(p,9850);
  assert.equal(a.roles.reader.cue,'echo');
  assert.equal(a.roles.speaker.cue,'close');
  assert.equal(a.roles.speaker.pose[0],0);
  assert.ok(a.roles.reader.pose[0]>.3);
  const svg=draw(p,9850);
  assert.match(svg.svg,/^<svg [^>]+width="216"/);
  assert.ok(svg.svg.includes('>reader</text>')&&svg.svg.includes('>speaker</text>'));
  assert.doesNotMatch(svg.svg,/<script|<image|href=/i);
  assert.equal(svg.visualConfirmed,null);
});

test('portable precision, forged receipts, and callback-shaped inputs remain bounded and inert',()=>{
  const s=scene();
  s.shapes={custom:[.155,.24,.45,.11]};
  s.roles.speaker[0].shapes=['custom'];
  const p=plan(s),h=p.roles.speaker.holds[0];
  const before=at(p,h.fromFrame).roles.speaker.pose;
  const c=curve(p,'speaker');
  s.shapes.custom[0]=.9;c.segments[0].fromPose[0]=.9;
  p.roles.speaker.holds[0].fromFrame=0;
  assert.deepEqual(at(p,h.toFrame-1).roles.speaker.pose,before);
  assert.equal(at(p,0).roles.speaker.pose[0],.02);
  assert.throws(()=>at({...p},0),/original successful/);
  assert.throws(()=>plan({...scene(),shapes:{custom:[.0001,0,0,0]}}),/precision/);
  let called=false;
  assert.throws(()=>curve(p,{toString(){called=true;return 'speaker';}}),/planned role/);
  const z=scene();Object.defineProperty(z.roles.speaker[0],'shapes',{get(){called=true;}});
  assert.throws(()=>plan(z),/plain values/);
  assert.equal(called,false);
});

test('disconnected MCP discovers the tool, preserves a timed closure and returns actual schematic SVG and curve',async()=>{
  const key='auteur-mouth-score-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?mouth-score');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'mouthScore.plan'});
    assert.match(h.content[0].text,/preserving every required closure/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nconst t=p.roles.speaker.holds[1].fromFrame;'+
      '\nreturn {range:mouthScore.curve(p,"speaker",t,t+5),pose:mouthScore.at(p,t),sheet:mouthScore.draw(p,t)};');
    assert.equal(out.range.sampleRate,24000);
    assert.equal(out.pose.roles.speaker.pose[0],0);
    assert.match(out.sheet.svg,/^<svg/);
    assert.equal(out.sheet.runtimeSpeech,null);
  } finally { close(); }
});
