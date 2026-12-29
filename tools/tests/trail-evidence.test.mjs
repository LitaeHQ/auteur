import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { GameError } from '../../mcp/bridge.mjs';
import { install as continuity } from '../../mcp/lang/modules/continuity.mjs';
import { install } from '../../mcp/lang/modules/trail.mjs';

const trail = install({GtaError:Error,globals:{continuity:continuity({GtaError:Error}).globals.continuity}}).globals.trail;
const xyz = ([x,y,z=1])=>[x,y,z];
const route = {role:'tram',marks:[[0,0],[3,0],[3,3],[6,3]].map((at,i)=>({id:'m'+i,at:xyz(at)}))};
const positions = [[0,0],[1.5,0],[3,0],[3,1.5],[3,3],[4.5,3],[6,3],[6,3],[6,3]];
const rows = (points=positions,step=250,range=20)=>points.map((at,i) => ({
  startMs:step*i,endMs:step*i+range,poses:{tram:{pos:xyz(at),rotDeg:[0,0,0]}},
}));

test('compile a supported polyline without authorizing any action; block intersections and tightly spaced strands', () => {
  const valid=trail.plan(route);
  assert.equal(valid.state,'planned');
  assert.equal(valid.executed,false);
  assert.equal(valid.source,'provided');
  assert.equal(valid.visualConfirmed,null);
  assert.deepEqual(valid.legs.map(l=>l.midM),[[.75,2.25],[3.75,5.25],[6.75,8.25]]);
  const marking = a=>({...route,marks:a.map((at,i)=>({id:'m'+i,at:xyz(at)}))});
  const crossing=trail.plan(marking([[0,0],[4,4],[0,4],[4,0]]));
  assert.equal(crossing.state,'blocked');
  assert.ok(crossing.problems.some(p=>p.reason==='non-neighbour corridors touch'));
  const above=trail.plan(marking([[0,0,1],[4,4,1],[0,4,5],[4,0,5]]));
  assert.ok(!above.problems.some(p=>p.reason==='non-neighbour corridors touch'));
  const reverse=trail.plan(marking([[0,0],[4,0],[2,.1]]));
  assert.ok(reverse.problems.some(p=>p.reason==='tight reversal'));
  const short=trail.plan(marking([[0,0],[1,0]]));
  assert.equal(short.state,'blocked');
  const crowded=trail.plan(marking(Array.from({length:12},()=>[0,0])));
  assert.ok(crowded.problems.length< crowded.problemCount);
  assert.ok(JSON.stringify(crowded,null,1).length<14000);
});

test('observe an ordered 3-leg trail with conservative final dwell, not just endpoint visits', () => {
  const out=trail.audit(route,rows());
  assert.equal(out.state,'observed',out.reason);
  assert.equal(out.source,'provided');
  assert.deepEqual(out.legs.map(l=>[l.midpoint,l.arrival]),[[1,2],[3,4],[5,6]]);
  assert.deepEqual(out.marks.at(-1),{id:'m3',first:6,last:8,dwellMs:{min:480,max:520}});
  assert.equal(out.visualConfirmed,null);
  const wrapped=trail.audit({...route,maxSpeedMps:12},rows([[0,0],[.5,0],[2.5,0],...positions.slice(2)]));
  assert.equal(wrapped.state,'not_observed');
  assert.equal(wrapped.reason,'missing_definite_midpoint');
  assert.equal(wrapped.leg,0);
});

test('independent evidence contradicts corner cutting, implausible hops and definite reverse progress', () => {
  const proof=points=>trail.audit({...route,maxSpeedMps:13},rows(points));
  const corner=proof([[0,0],[1.5,0],[2.4,.6],...positions.slice(3)]);
  assert.equal(corner.reason,'outside_corridor');
  assert.equal(corner.counter.sample,2);
  const tooQuick=trail.audit({...route,maxSpeedMps:3.5},rows());
  assert.equal(tooQuick.reason,'speed_lower_bound');
  const back=proof([[0,0],[1.5,0],[2.3,0],[1.1,0],...positions.slice(2)]);
  assert.equal(back.state,'contradicted');
  assert.equal(back.reason,'definite_reverse_progress');
  assert.ok(back.measured.maxReverseLowerBoundM>=.49);
});

test('uncertain clocks, gaps, permission/identity and unstable final poses cannot become an arrival pass', () => {
  const clock=trail.audit({...route,maxSpeedMps:12},rows(positions,200));
  assert.equal(clock.state,'inconclusive');
  assert.equal(clock.reason,'dwell_clock_bounds');
  const gap = rows();
  for (const r of gap.slice(4)) { r.startMs+=600; r.endMs+=600; }
  const sampleGap=trail.audit(route,gap);
  assert.equal(sampleGap.reason,'sampling_gap');
  assert.deepEqual(sampleGap.gaps,[4]);
  const leaves=trail.audit(route,rows([...positions.slice(0,-1),[6.22,3]]));
  assert.equal(leaves.reason,'dwell_too_short');
  assert.throws(()=>trail.audit(route,{state:'sampled',source:'game',rows:rows()}),/original watch result/);
  assert.throws(()=>trail.plan({...route,unknown:true}),/trail spec/);
  assert.throws(()=>trail.plan({...route,role:'0x4:0x9'}),/named subject/);
  assert.throws(()=>trail.plan({...route,marks:[route.marks[0],{...route.marks[1],dwellMs:null}]}),/dwellMs/);
});

test('an intermediate hold needs repeated independent samples on the same mark', ()=>{
  const dwell = {...route,marks:route.marks.map((m,i)=>({...m,...(i===1 && {dwellMs:200})}))};
  const pass=trail.audit(dwell, rows([...positions.slice(0,3),[3,0],...positions.slice(3)]));
  assert.equal(pass.state,'observed',pass.reason);
  assert.deepEqual(pass.marks[1],{id:'m1',first:2,last:3,dwellMs:{min:230,max:270}});
  const miss=trail.audit(dwell,rows([...positions.slice(0,3),[3,.23],...positions.slice(3)]));
  assert.equal(miss.reason,'dwell_too_short');
  assert.equal(miss.leg,0);
});

test('a same-worker continuity receipt retains its original source; an offline receipt cannot upgrade to observed', async()=>{
  const E=new Engine();
  E.hello=async()=>{throw new GameError('Offline trail control');};
  E.natives.load=()=>false;
  const r=await E.run(`const spec=${JSON.stringify(route)};
    const t=await continuity.watch({tram:me},{samples:3}); return trail.audit(spec,t);`);
  assert.equal(r.ok,true,r.error);
  assert.equal(r.value.source,'unavailable');
  assert.equal(r.value.state,'inconclusive');
  assert.equal(r.value.reason,'offline');
});

test('a same-script watch remains separately sourced from replaying its copied rows', async t=>{
  const E=new Engine(), handle='0x1:0xA';
  const hello={instance:'test-trail',pid:42,game_build:1,protocol:4,simulator:true,player:handle};
  E.hello=async()=>hello;
  E.bridge.hello=hello;
  E.bridge.connect=async()=>{};
  E.bridge.request=async()=>{throw Error('No addon connection in the fixture');};
  const m=MODULES.find(m=>m.name==='continuity');
  let i=0,time=0;
  t.mock.method(m,'install',ctx=>continuity({...ctx,
    calls:async batch=>{
      assert.deepEqual(batch.map(c=>c.name),['DOES_ENTITY_EXIST','GET_ENTITY_MODEL','GET_ENTITY_COORDS','GET_ENTITY_ROTATION']);
      time+=20;
      return [true,77,xyz(positions[i++]),[0,0,0]];
    },
    sleep:async ()=>{time+=230;},
  },()=>time));
  const result=await E.run(`
    const t=await continuity.watch({tram:entity("0x1:0xA")},{samples:9,everyMs:230});
    const spec=${JSON.stringify(route)};
    const a=trail.audit(spec,t), b=trail.audit(spec,continuity.frames(t,{limit:9}));
    return [a.state,a.source,b.state,b.source,b.visualConfirmed];`);
  assert.equal(result.ok,true,result.error);
  assert.deepEqual([...result.value],['observed','simulator','observed','provided',null]);
  assert.equal(result.calls,0); // synthetic sampling through the installed continuity module
});

test('real disconnected MCP hands an agent a turn witness and a conflicting shortcut, not a task', {timeout:300000}, async()=>{
  const name='trail-proof-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    const help=await client.call('help',{goal:'trail.audit'});
    assert.match(help.content[0].text,/watchOrFrames/);
    const cut = rows([[0,0],[1.5,0],[2.4,.6],...positions.slice(3)]);
    const status=await client.call('run',{code:`
      const p=trail.plan(${JSON.stringify({...route,maxSpeedMps:13})});
      const a=trail.audit(p.spec,${JSON.stringify(rows())}), b=trail.audit(p.spec,${JSON.stringify(cut)});
      return [p.state,p.executed,a.state,a.source,a.legs.map(l=>l.midpoint),a.visualConfirmed,
        b.state,b.reason,b.counter.sample];`});
    const message=status.content[0].text;
    assert.equal(!!status.isError,false,message);
    assert.equal(status._meta.requests,0);
    assert.match(message,/=> \["planned",false,"observed","provided",\[1,3,5\],null,"contradicted","outside_corridor",2\]/);
  } finally { client.close(); }
});
