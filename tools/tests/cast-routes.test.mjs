import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/blocking_routes.mjs';
import { install as trailInstall } from '../../mcp/lang/modules/trail.mjs';
import { install as continuityInstall } from '../../mcp/lang/modules/continuity.mjs';

const globals=continuityInstall({GtaError:Error}).globals;
globals.trail=trailInstall({globals,GtaError:Error}).globals.trail;
const route=install({globals,GtaError:Error}).into.blocking.routeCast;
const crossing={
  origin:[0,0,1],tickS:.25,durationTicks:40,clearanceM:.1,
  marks:{west:[-3,0],east:[3,0],south:[0,-3],north:[0,3]},
  edges:[['west','east'],['south','north']],
  roles:{host:{from:'west',to:'east',speedMps:2},guest:{from:'south',to:'north',speedMps:2,departTicks:[0,1,6,9]}},
};
const blockedCrossing={...crossing,roles:{...crossing.roles,guest:{...crossing.roles.guest,departTicks:[0]}}};

test('stagger a crossing without requiring the two cast members to move serially',()=>{
  const r=route(crossing);
  assert.equal(r.state,'planned');assert.equal(r.search.complete,true);
  assert.equal(r.executed,false);assert.equal(r.visualConfirmed,null);
  assert.equal(r.routes.host.departureTick,0);
  assert.equal(r.routes.guest.departureTick,6);
  assert.equal(r.finishTick,18);
  assert.deepEqual(r.routes.guest.keyframes,[{mark:'south',tick:6,at:[0,-3,1]},{mark:'north',tick:18,at:[0,3,1]}]);
  assert.ok(Math.abs(r.closest.distanceM-Math.sqrt(4.5))<1e-8);
  assert.equal(r.closest.tick,9);
  assert.ok(r.closest.gapM>0);
  assert.equal(route(blockedCrossing).reason,'no_joint_clearance');
});

test('continuous overlap catches a crossing between adjacent planning ticks',()=>{
  const r=route({
    origin:[0,0,0],durationTicks:4,tickS:1,clearanceM:0,
    marks:{w:[-1,0],e:[1,0],s:[0,-1],n:[0,1]},edges:[['w','e'],['s','n']],
    roles:{a:{from:'w',to:'e',speedMps:2,radiusM:.05},b:{from:'s',to:'n',speedMps:2,radiusM:.05}},
  });
  assert.equal(r.state,'blocked');
  assert.equal(r.conflict.tick,.5);
  assert.equal(r.conflict.distanceM,0);
  assert.equal(r.routes,undefined);
});

test('a late start and an early finish both count as occupied marks',()=>{
  const spec={
    origin:[0,0,0],durationTicks:12,tickS:.5,marks:{w:[-2,0],e:[2,0],m:[0,0],n:[0,2]},
    edges:[['w','e'],['m','n']],
    roles:{a:{from:'w',to:'e',speedMps:2},b:{from:'m',to:'n',speedMps:2,departTicks:[6]}},
  };
  const wait=route(spec);
  assert.equal(wait.reason,'no_joint_clearance');
  assert.equal(wait.conflict.tick,2);
  const end=route({...spec,roles:{a:{...spec.roles.a,departTicks:[6]},b:{from:'n',to:'m',speedMps:2}}});
  assert.equal(end.reason,'no_joint_clearance');
  assert.equal(end.conflict.tick,8);
});

const detour={
  origin:[12,20,2],headingDeg:90,durationTicks:42,tickS:.5,
  marks:{start:[-4,0],end:[4,0],up_left:[-4,3],up_right:[4,3],down_left:[-4,-3],down_right:[4,-3]},
  edges:[['start','end'],['start','up_left'],['up_left','up_right'],['up_right','end'],
    ['start','down_left'],['down_left','down_right'],['down_right','end']],
  obstacles:[{min:[-1,-1],max:[1,1]}],
  roles:{lead:{from:'start',to:'end',via:['up_left'],speedMps:2}},observe:{corridorM:.3,radiusM:.2},
};
test('bypass set walls, hit an authored via, and rebase an auditable route to a rotated set',()=>{
  const r=route(detour);
  assert.equal(r.state,'planned');assert.equal(r.domains.lead.blockedEdges,1);
  assert.deepEqual(r.routes.lead.keyframes.map(k=>k.mark),['start','up_left','up_right','end']);
  assert.deepEqual(r.routes.lead.keyframes.map(k=>k.tick),[0,3,11,14]);
  assert.deepEqual(r.routes.lead.keyframes.map(k=>k.at),[[12,16,2],[9,16,2],[9,24,2],[12,24,2]]);
  assert.equal(r.routes.lead.witness.state,'planned');
  const moved=route({...detour,origin:[-20,20,2],headingDeg:0});
  assert.equal(moved.finishTick,r.finishTick);
  assert.deepEqual(moved.routes.lead.keyframes[1].at,[-24,23,2]);

  const {spec}=r.routes.lead.witness;
  const good=[[12,16],[10.5,16],[9,16],[9,18],[9,20],[9,22],[9,24],[10.5,24],[12,24],[12,24],[12,24]];
  const rows=(points)=>points.map(([x,y],i)=>({startMs:i*250,endMs:i*250+20,poses:{lead:{pos:[x,y,2],rotDeg:[0,0,0]}}}));
  const shorterStep=[];
  for (let i=0;i<good.length-1;i++) {
    // At speeds below 2 m/s, fill enough intermediate readbacks to make each sample a plausible chord.
    const a=good[i],b=good[i+1];
    const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.45));
    for (let j=0;j<n;j++) shorterStep.push(a.map((x,k)=>x+(b[k]-x)*j/n));
  }
  shorterStep.push(good.at(-1),good.at(-1));
  assert.equal(globals.trail.audit(spec,rows(shorterStep)).state,'observed');
  const bad=[...shorterStep];bad[10]=[bad[10][0]+.31,bad[10][1]];
  assert.equal(globals.trail.audit(spec,rows(bad)).reason,'outside_corridor');
});

test('footprint expansion blocks near walls and entirely blocked required marks',()=>{
  const wide=route({...detour,roles:{lead:{...detour.roles.lead,radiusM:2.1}}});
  assert.equal(wide.reason,'no_path_within_window');
  const contacts=route({...detour,obstacles:[{min:[-4.1,-.1],max:[-3.9,.1]}]});
  assert.equal(contacts.reason,'required_mark_hits_obstacle');
  assert.equal(contacts.domains.lead.mark,'start');
  const late=route({...detour,roles:{lead:{...detour.roles.lead,arriveBy:13}}});
  assert.equal(late.reason,'no_path_within_window');
  const backwardsVia=route({...detour,roles:{lead:{...detour.roles.lead,via:['up_right','up_left']}}});
  assert.equal(backwardsVia.state,'blocked');
});

test('a very short creative mark can be routed but does not fabricate a compatible trail witness',()=>{
  const p=route({
    origin:[0,0,0],durationTicks:16,marks:{a:[0,0],b:[.25,0]},edges:[['a','b']],
    roles:{lead:{from:'a',to:'b'}},observe:{corridorM:.4,radiusM:.2},
  });
  assert.equal(p.state,'planned');
  assert.equal(p.routes.lead.witness.state,'blocked');
  assert.equal(p.routes.lead.witness.spec,undefined);
});

test('choose a jointly feasible longer route when a fixed short departure would collide',()=>{
  const spec={
    ...blockedCrossing,
    marks:{...crossing.marks,around_a:[-3,-4.5],around_b:[3,-4.5]},
    edges:[...crossing.edges,['west','around_a'],['around_a','around_b'],['around_b','east']],
  };
  const p=route(spec);
  assert.equal(p.state,'planned');
  assert.equal(p.finishTick,30);
  assert.deepEqual(p.routes.host.keyframes.map(row=>row.mark),['west','around_a','around_b','east']);
  assert.equal(p.domains.host.count,2);
});

test('a stationary role occupies its mark for the take and receives no movement witness',()=>{
  const base={...blockedCrossing,observe:{corridorM:.4,radiusM:.2}};
  const spec={...base,marks:{...base.marks,aisle:[0,0]},
    roles:{host:base.roles.host,guest:{stay:'aisle'}}};
  assert.equal(route(spec).reason,'no_joint_clearance');
  const moved=route({...spec,roles:{...spec.roles,guest:{stay:'north'}}});
  assert.equal(moved.state,'planned');
  assert.equal(moved.routes.guest.stationary,true);
  assert.equal(moved.routes.guest.arrivalTick,null);
  assert.equal(moved.routes.guest.witness.state,'not_applicable');
  assert.deepEqual(moved.routes.guest.keyframes,[{mark:'north',tick:0,at:[0,3,1]}]);
});

test('truncated candidate search can return a feasible plan but does not claim optimality',()=>{
  const marks=Object.fromEntries(Array.from({length:8},(_,i)=>
    ['p'+i,[3*Math.cos(i),3*Math.sin(i)]]));
  const edges=[];
  for (let i=0;i<7;i++) for (let j=i+1;j<7;j++) edges.push(['p'+i,'p'+j]);
  edges.push(['p7','p0'],['p7','p2'],['p7','p3']);
  const only={from:'p0',to:'p1',speedMps:8,departTicks:[0,1,2,3,4,5,6,7]};
  const spec={origin:[0,0,0],durationTicks:180,tickS:.1,marks,edges,roles:{host:only}};
  const p=route(spec);
  assert.equal(p.state,'planned');
  assert.equal(p.domains.host.count,1800);
  assert.equal(p.search.complete,false);
  const nope=route({...spec,roles:{host:only,guest:{stay:'p0'}}});
  assert.equal(nope.state,'unresolved');
  assert.equal(nope.reason,'search_budget');
});

test('input bounds reject unknown runtime fields and duplicated or malformed marks and times',()=>{
  assert.throws(()=>route({...detour,live:true}),/invalid plan fields/);
  assert.throws(()=>route({...detour,edges:[...detour.edges,['end','start']]}),/only once/);
  assert.throws(()=>route({...detour,roles:{lead:{...detour.roles.lead,departTicks:[,0]}}}),/distinct 0-based/);
  assert.throws(()=>route({...detour,obstacles:[{min:[0,0],max:[0,2]}]}),/positive local rectangle/);
});

test('real disconnected MCP produces a reusable route-and-observe handoff without requests',{timeout:300000},async()=>{
  const name='cast-route-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    const help=await client.call('help',{goal:'blocking.routeCast'});
    assert.match(help.content[0].text,/durationTicks/);
    const r=await client.call('run',{code:`
    const p=blocking.routeCast(${JSON.stringify(detour)});
    const w=trail.plan(p.routes.lead.witness.spec);
    return [p.state,p.executed,p.source,p.finishTick,p.routes.lead.keyframes[1].at,w.state,p.visualConfirmed];`});
    const message=r.content[0].text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned",false,"provided",14,\[9,16,2\],"planned",null\]/);
  } finally {client.close();}
});
