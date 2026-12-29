import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install as continuity } from '../../mcp/lang/modules/continuity.mjs';
import { install } from '../../mcp/lang/modules/exchange.mjs';

const ex=install({GtaError:Error,globals:{continuity:continuity({GtaError:Error}).globals.continuity}}).globals.exchange;
const roles={giver:'seller',receiver:'buyer',prop:'case'};
const spec={roles,sockets:{giver:{offsetM:[1,0,0],rotDeg:[0,0,0]},receiver:{offsetM:[-1,0,0],rotDeg:[0,0,0]}},
  windows:{giving:[0,600],meeting:[600,1200],receiving:[1200,1800]}};
const pose=(x,y=0,yaw=0)=>({pos:[x,y,1],rotDeg:[0,0,yaw]});

function readback() {
  const x = [
    [-2,4,-1],[-1.7,4,-.7],[-1.4,4,-.4],
    [-1,1,0],[-1,1,0],[-1,1,0],
    [-4,1.2,.2],[-4,1.55,.55],[-4,1.9,.9],
  ];
  return x.map(([giver,receiver,prop],i)=>({
    startMs:10025+i*200,endMs:10045+i*200,poses:{seller:pose(giver),buyer:pose(receiver),case:pose(prop)},
  }));
}
const host={originMs:10000};
const check=rows=>ex.audit(spec,rows,host);

test('a rotated stage previews a common pivot, with position and attitude limits separately visible',()=>{
  const existing={seller:pose(0,-1,90),buyer:pose(0,1,90)};
  const open=ex.plan(spec,existing);
  assert.equal(open.state,'planned');
  assert.equal(open.executed,false);
  assert.deepEqual(open.rendezvous.commonPivot,[0,0,1]);
  assert.equal(open.rendezvous.rotationGapDeg,0);
  assert.equal(open.visualConfirmed,null);
  const twist=ex.plan({...spec,sockets:{...spec.sockets,receiver:{...spec.sockets.receiver,rotDeg:[0,0,20]}}},existing);
  assert.equal(twist.state,'blocked');
  assert.deepEqual(twist.rendezvous.reasons,['rotation_balls_disjoint']);
  const apart=ex.plan(spec,{...existing,buyer:pose(0,1.5,90)});
  assert.equal(apart.rendezvous.gapM,.5);
  assert.equal(apart.rendezvous.commonPivot,null);
});

test('read all three roles together and keep simulated contact claims off the report',()=>{
  const r=check(readback());
  assert.equal(r.state,'observed',r.reason);
  assert.equal(r.source,'provided');
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.executed,false);
  assert.deepEqual(r.phases.map(p=>[p.phase,p.first,p.last,p.dwellMs.min,p.propTravelM]),
    [['giving',0,2,380,.6],['meeting',3,5,380,null],['receiving',6,8,380,.7]]);

  // Rigidly rotate and translate every read. The socket witnesses are local
  // to the actors and must not silently use the first set's world axes.
  const relocated=readback();
  for (const row of relocated) for (const p of Object.values(row.poses)) {
    const [x,y,z]=p.pos;
    p.pos=[50-y,10+x,z+4];
    p.rotDeg=[0,0,90];
  }
  assert.deepEqual(check(relocated),r);
});

test('a stationary handoff, wrong actor, or wrong turn never becomes independent prop travel',()=>{
  const held=readback();
  for (const j of [6,7,8]) {
    held[j].poses.case=pose(0);
    held[j].poses.buyer=pose(1);
  }
  const r=check(held);
  assert.equal(r.state,'not_observed');
  assert.equal(r.phases[2].reason,'carrier_or_prop_travel_missing');

  const wrong=readback();
  wrong[7].poses.case=pose(-3);
  assert.deepEqual(check(wrong).phases[2].counterexample,{sample:7,socket:'receiver',offM:3.55,offDeg:0});

  const twist=readback();
  twist[4].poses.case.rotDeg=[0,0,12];
  const w=check(twist);
  assert.equal(w.state,'contradicted');
  assert.deepEqual(w.phases[1].counterexample,{sample:4,socket:'giver',offM:0,offDeg:12});

  const bothEarly=readback();
  bothEarly[1].poses.buyer=pose(.3); // other socket is also at x=-.7
  assert.equal(check(bothEarly).phases[0].reason,'opposite_socket_too_close');
});

test('independent sampled edges, a dwell lower bound and trace provenance remain required',()=>{
  const across=readback();
  across[3].startMs=10599;
  assert.equal(check(across).phases[1].straddled,1);
  assert.equal(check(across).phases[1].reason,'missing_phase_edges');
  const gappy=check(readback().filter((_,i)=>i!==4));
  assert.equal(gappy.state,'inconclusive');
  assert.equal(gappy.phases[1].reason,'sampling_gap');
  const exact=ex.audit({...spec,dwellMs:{meeting:400}},readback(),host);
  assert.equal(exact.state,'inconclusive');
  assert.equal(exact.phases[1].reason,'dwell_clock_bounds');
  assert.throws(()=>check({source:'game',rows:readback()}),/original watch result/);
  assert.throws(()=>ex.plan({...spec,roles:{...roles,receiver:'seller'}}),/distinct/);
  assert.throws(()=>ex.plan({...spec,windows:{...spec.windows,meeting:[550,1200]}}),/disjoint/);
});

test('an original continuity take stays its own evidence tier when exported rows are replayed', async t=>{
  const E=new Engine(), data=readback();
  const h={protocol:4,instance:'synthetic-exchange',pid:42,game_build:1,simulator:true,player:'0x7:0xA'};
  E.hello=async()=>h;
  E.bridge.hello=h;
  E.bridge.connect=async()=>{};
  E.bridge.request=async()=>{throw Error('This fixture must not call an addon');};
  const m=MODULES.find(m=>m.name==='continuity');
  let i=0,now=10025;
  t.mock.method(m,'install',ctx=>continuity({...ctx,sleep:async()=>{now+=180;},calls:async batch=>{
    assert.equal(batch.length,12);
    const {poses}=data[i++];
    now+=20;
    return Object.values(poses).flatMap(p=>[true,77,p.pos,p.rotDeg]);
  }},()=>now));
  const result=await E.run(`
    const t=await continuity.watch({seller:entity("0x1:0xA"),buyer:entity("0x2:0xA"),case:entity("0x3:0xA")},
      {samples:9,everyMs:180});
    const spec=${JSON.stringify(spec)}, clock=${JSON.stringify(host)};
    const a=exchange.audit(spec,t,clock), b=exchange.audit(spec,continuity.frames(t,{limit:9}),clock);
    return [a.state,a.source,b.state,b.source];`);
  assert.equal(result.ok,true,result.error);
  assert.deepEqual([...result.value],['observed','simulator','observed','provided']);
  assert.equal(result.calls,0);
});

test('distinguish a contradiction in independent supplied data from a guessed exchange through real stdio', {timeout:300000}, async()=>{
  const key='prop-exchange-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-absent');
  process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    const help=await client.call('help',{goal:'exchange.audit'});
    assert.match(help.content[0].text,/watchOrFrames/);
    const bad=readback(); bad[5].poses.case=pose(.23);
    const r=await client.call('run',{code:`
      const p=exchange.plan(${JSON.stringify(spec)});
      const a=exchange.audit(p.spec,${JSON.stringify(readback())},${JSON.stringify(host)});
      const b=exchange.audit(p.spec,${JSON.stringify(bad)},${JSON.stringify(host)});
      return [p.state,a.state,a.source,a.phases.map(p=>p.state),a.visualConfirmed,
        b.state,b.phases[1].counterexample.sample];`});
    const message=r.content[0].text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned","observed","provided",\["observed","observed","observed"\],null,"contradicted",5\]/);
  } finally { client.close(); }
});
