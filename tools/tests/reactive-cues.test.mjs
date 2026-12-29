import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/reactive_cues.mjs';
import {install as makeContinuity} from '../../mcp/lang/modules/continuity.mjs';

const C=makeContinuity({GtaError:Error}).globals.continuity;
const q=install({globals:{continuity:C},GtaError:Error}).globals.cueGraph;
const base=()=>({
  nodes:{
    arrive:{withinMs:[0,700],when:[{kind:'near',role:'cart',to:[2,0,0],maxM:.3}],edge:'rises',holdMs:80},
    north:{after:['arrive'],race:'split',withinMs:[0,700],when:[{kind:'plane',role:'guest',at:[0,1,0],normal:[0,4,0]}],responseMs:[30,200]},
    south:{after:['arrive'],race:'split',withinMs:[0,700],when:[{kind:'plane',role:'other',at:[0,-1,0],normal:[0,-3,0]}],responseMs:[30,200]},
    settle:{after:['north'],withinMs:[100,600],when:[{kind:'facing',role:'guest',to:'cart',maxDeg:8}]},
  },
});
const pose=(x,y,heading=0)=>({pos:[x,y,0],rotDeg:[0,0,heading]});
const clock={startMs:1000,endMs:2200};
const record=(times,{southAt=900,northAt=500,arrivalAt=100,period=4}={})=>
  times.map(t=>({startMs:t+1000,endMs:t+1000+period,poses:{
    cart:pose(t<arrivalAt?0:2,0),
    guest:pose(2,t<northAt?0:2,t>=800?180:0),
    other:pose(0,t<southAt?0:-2),
  }}));
const timings=Array.from({length:12},(_,i)=>100*i);
const sample=record(timings);
const ack=(cue,a,b=a,kind='measurement')=>({cue,kind,atMs:[a,b]});
const go=(spec=base(),rows=sample,receipts=[],take=clock)=>q.replay(q.plan(spec),rows,{clock:take,receipts});

test('a late-arriving prop debounces before arming first reaction; losing branch cannot unlock descendants',()=>{
  const s=base();
  s.nodes.southFollow={after:['south'],withinMs:[0,200],when:[{kind:'near',role:'other',to:[0,-2,0],maxM:.2}]};
  const r=go(s,sample,[ack('north',1560,1567)]);
  assert.equal(r.state,'checked');
  assert.equal(r.source,'provided');
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.deepEqual(r.nodes.arrive.triggerMs,[1200,1204]);
  assert.deepEqual(r.nodes.arrive.dwellMs,[96,104]);
  assert.equal(r.nodes.arrive.negative,0);
  assert.deepEqual(r.races,[{name:'split',state:'resolved',winner:'north'}]);
  assert.equal(r.nodes.north.response.state,'timely');
  assert.deepEqual(r.nodes.north.response.latencyMs,[56,67]);
  assert.equal(r.nodes.south.state,'skipped');
  assert.equal(r.nodes.southFollow.state,'inactive');
  assert.deepEqual(r.nodes.settle.triggerMs,[1800,1804]);
});

test('simultaneous branches never win by list order and dependent reactions remain unconfirmed',()=>{
  for(const order of [false,true]) {
    const s=base();
    if(order) s.nodes=Object.fromEntries(Object.entries(s.nodes).reverse());
    const r=go(s,record(timings,{southAt:500}),[ack('north',1560)]);
    assert.equal(r.state,'inconclusive');
    assert.equal(r.races[0].winner,null);
    assert.deepEqual(r.nodes.north.possibleMs,[1500,1504]);
    assert.deepEqual(r.nodes.south.possibleMs,[1500,1504]);
    assert.equal(r.nodes.settle.reason,'prerequisite-unconfirmed');
    assert.equal(r.nodes.north.response.state,'unconfirmed');
  }
});

test('holds, parent-window edges, and sampling gaps remain ambiguous rather than guessing',()=>{
  const uncertain=base();
  uncertain.nodes.arrive.holdMs=100;
  const r=go(uncertain);
  assert.equal(r.nodes.arrive.reason,'clock-bounds');
  assert.deepEqual(r.nodes.arrive.possibleMs,[1200,1204]);
  assert.equal(r.nodes.north.reason,'prerequisite-unconfirmed');
  const g=go(base(),record(timings.filter(t=>t!==300&&t!==400)));
  assert.equal(g.races[0].winner,null);
  assert.equal(g.nodes.north.alternative,'sampling-gap');

  const s=base();
  for(const id of ['north','south']) s.nodes[id].withinMs=[100,800];
  const before=record(timings,{northAt:300});
  const edge=go(s,before);
  assert.equal(edge.races[0].winner,null);
  assert.equal(edge.nodes.north.alternative,'clock-bounds');
  assert.deepEqual(edge.nodes.north.possibleMs,[1300,1304]);

  const withLateTail=go(base(),sample.filter(r=>r.startMs<=1500),[],{startMs:1000,endMs:1550});
  assert.equal(withLateTail.races[0].winner,'north'); // unknown after the retained sample cannot replace it
  assert.equal(withLateTail.nodes.settle.state,'uncertain');
});

test('rising condition needs a sampled negative while armed, not simply being true at the first opportunity',()=>{
  const s=base();
  s.nodes.north.edge='rises';
  const rows=record(timings,{northAt:0,southAt:1000});
  const r=go(s,rows);
  assert.equal(r.nodes.north.state,'absent');
  assert.equal(r.races[0].state,'absent');
  const second=rows.map((r,i)=>i===4?{...r,poses:{...r.poses,guest:pose(2,0)}}:r);
  const x=go(s,second);
  assert.equal(x.races[0].winner,'north');
  assert.equal(x.nodes.north.negative,4);
  assert.equal(x.nodes.north.index,5);
});

test('measurements give conservative timing ranges independently of dispatch, and a wrong branch is contradicted',()=>{
  for(const [receipts,state,overall] of [
    [[ack('north',1510,1515)],'early','contradicted'],
    [[ack('north',1750,1755)],'late','contradicted'],
    [[ack('north',1532,1537)],'unconfirmed','inconclusive'],
    [[ack('north',1560,1567,'dispatch')],'unconfirmed','inconclusive'],
    [[ack('north',1560,1567),ack('north',1570,1575)],'unconfirmed','inconclusive'],
    [[ack('north',2210,2220)],'unconfirmed','inconclusive'],
  ]) {
    const r=go(base(),sample,receipts);
    assert.equal(r.nodes.north.response.state,state,JSON.stringify(receipts));
    assert.equal(r.state,overall);
  }
  const r=go(base(),sample,[ack('north',1560,1567),ack('south',1600,1620)]);
  assert.equal(r.nodes.south.response.state,'unexpected');
  assert.equal(r.state,'contradicted');
});

test('joins wait for both distinct parents; malformed graphs fail before evaluating',()=>{
  const s=base();
  s.nodes.armed={withinMs:[0,1100],when:[{kind:'plane',role:'other',at:[0,-1,0],normal:[0,-1,0]}]};
  s.nodes.settle.after=['north','armed'];
  assert.equal(go(s).nodes.settle.reason,'clock-bounds');
  s.nodes.settle.withinMs=[60,600];
  const r=go(s);
  assert.deepEqual(r.nodes.armed.triggerMs,[1900,1904]);
  assert.deepEqual(r.nodes.settle.triggerMs,[2000,2004]);
  for(const mutate of [
    n=>{n.arrive.after=['settle'];},
    n=>{n.settle.after=['north','south'];},
    n=>{n.south.withinMs=[0,500];},
    n=>{n.south.when[0].normal=[0,0,0];},
    n=>{n.arrive.when[0].to=[0,,0];},
    n=>{n.north.execute='cam.release';},
  ]) {
    const s=base();
    mutate(s.nodes);
    assert.throws(()=>q.plan(s),/cue graph:/);
  }
  assert.throws(()=>q.replay({...q.plan(base())},sample,{clock}),/original/);
});

test('keeps reports from an original synthetic continuity sampler distinct from supplied replays',async()=>{
  class Entity{constructor(handle){this.handle=handle;}}
  const roles={cart:new Entity('0x1:0x1'),guest:new Entity('0x2:0x2'),other:new Entity('0x3:0x3')};
  const hello={instance:'test-bridge',pid:42,game_build:987,simulator:true};
  let times=sample.flatMap(r=>[r.startMs,r.endMs]), idx=0;
  const C=makeContinuity({
    E:{bridge:{hello}},s:{controller:{},h:hello},Entity,handleOf:e=>e.handle,sleep:async()=>{},
    calls:async()=>Object.values(sample[idx++].poses).flatMap((p,i)=>[true,i+1,p.pos,p.rotDeg]),GtaError:Error,
  },()=>times.shift()).globals.continuity;
  const reactive=install({globals:{continuity:C},GtaError:Error}).globals.cueGraph;
  const t=await C.watch(roles,{samples:sample.length,everyMs:100,maxGapMs:180});
  const plan=reactive.plan(base());
  t.source='game'; // summary properties are not the underlying readback, and are not trusted
  t.maxGapMs=2000;
  const r=reactive.replay(plan,t,{clock,receipts:[ack('north',1560,1567)]});
  assert.equal(r.source,'simulator');
  assert.equal(r.phases.maxGapMs,180);
  assert.equal(r.nodes.north.response.receiptSource,'provided');
  const replay=reactive.replay(plan,C.frames(t,{limit:120}),{clock});
  assert.equal(replay.source,'provided');
  assert.equal(replay.nodes.north.response.state,'unconfirmed');
  assert.deepEqual(replay.nodes.north.triggerMs,[1500,1504]);
});

test('normal disconnected MCP discovers and replays bounded reactive cues with zero addon requests',{timeout:300000},async()=>{
  const name='auteur-reactive-cues-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'cueGraph.replay'})).content[0].text,/cueGraph\.replay/);
    const r=await call('run',{code:api[1].example});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(o.races[0].winner,'amber');
    assert.equal(o.nodes.amber.response.state,'timely');
    assert.equal(o.source,'provided');
    assert.equal(o.visualConfirmed,null);
  } finally { close(); }
});
