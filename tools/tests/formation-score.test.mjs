import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as makeMotionScore } from '../../mcp/lang/modules/motion_score.mjs';
import { install } from '../../mcp/lang/modules/formation.mjs';

const cfg={GtaError:Error};
const globals=makeMotionScore(cfg).globals;
const formation=install({...cfg,globals}).globals.formation;
const near=(a,b,tol=1e-5)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<tol),JSON.stringify({a,b}));
const walk={
  anchor:{origin:[12,20,1],headingDeg:90},
  roles:{lead:{offset:[0,0,0],radiusM:.25},banner:{offset:[1.5,0,0],radiusM:.2}},
  keys:[{atMs:0,offset:[0,0,0],yawDeg:0},{atMs:1600,offset:[2,1,0],yawDeg:90}],
  maxErrorM:.08,
};
test('bake curved children around a translating lead, rather than a shortcut through the centre',()=>{
  const p=formation.plan(walk);
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  assert.equal(p.draft.format,'auteur.motion-score/1');
  assert.equal(p.summary.neededKeys,4);
  const mid=formation.at(p,800);
  near(mid.ideal.lead.pos,[11.5,21,1]);
  near(mid.ideal.banner.pos,[11.5-1.5/Math.SQRT2,21+1.5/Math.SQRT2,1]);
  assert.ok(mid.ideal.banner.pos[0] < 10.5);
  assert.equal(mid.ideal.banner.rotDeg[2],135);
  assert.ok(mid.errors.banner>.04);
  assert.ok(p.summary.padM.banner>mid.errors.banner);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  for(let t=0;t<=1600;t+=9.7) {
    const f=formation.at(p,t);
    for(const id of Object.keys(f.errors)) assert.ok(f.errors[id]<=f.maxErrorM[id]+1e-6,JSON.stringify(f));
  }
});

test('formation changes interpolate in the turning frame and persist through keys without new overrides',()=>{
  const spec={...walk,anchor:{origin:[0,0,0]},roles:{wing:{offset:[2,0,0],yawDeg:4,radiusM:.15}},
    keys:[
      {atMs:0,offset:[0,0,0],yawDeg:0},
      {atMs:1000,offset:[0,0,0],yawDeg:90,shape:{wing:{offset:[1,1,0],yawDeg:16}}},
      {atMs:1500,offset:[0,2,1]},
    ]};
  const p=formation.plan(spec);
  assert.equal(p.state,'planned');
  const halfway=formation.at(p,500);
  near(halfway.ideal.wing.pos,[1/Math.SQRT2,Math.SQRT2,0]);
  assert.equal(halfway.ideal.wing.rotDeg[2],55);
  const arrived=formation.at(p,1500);
  near(arrived.ideal.wing.pos,[-1,3,1]);
  assert.equal(arrived.ideal.wing.rotDeg[2],106);
  const keys=p.draft.keys.map(k=>k.atMs);
  assert.ok(keys.includes(1000));
  for(let t=0;t<=1500;t+=3.1) {
    const f=formation.at(p,t);
    assert.ok(f.errors.wing<=f.maxErrorM.wing+1e-6);
  }
});

test('explicit winding makes a full turn instead of shortest-arc collapse to a stationary orientation',()=>{
  const p=formation.plan({anchor:{origin:[0,0,0]},roles:{disc:{offset:[0,0,0],radiusM:.1}},
    keys:[{atMs:0,offset:[0,0,0],yawDeg:0},{atMs:1000,offset:[0,0,0],yawDeg:360}]});
  assert.equal(p.state,'planned');
  assert.equal(p.summary.neededKeys,4);
  for(const [t,h] of [[250,90],[750,-90],[1000,0]]) {
    const f=formation.at(p,t);
    assert.equal(f.ideal.disc.rotDeg[2],h);
    near(f.baked.disc.rotDeg,[0,0,h],.002);
  }
  assert.ok(p.placement.maxTurnDegPerS>359);
});

test('padded placement refuses a corner that the unpadded chord would falsely clear',()=>{
  const pos=[Math.SQRT2,Math.SQRT2,0];
  const fixture={anchor:{origin:[0,0,0]},roles:{tip:{offset:[2,0,0],radiusM:.021}},
    keys:[{atMs:0,offset:[0,0,0],yawDeg:0},{atMs:2400,offset:[0,0,0],yawDeg:90}],maxErrorM:.13,clearanceM:0};
  const p=formation.plan(fixture);
  assert.equal(p.state,'planned');
  const keepOut=[{id:'arc_gap',space:'stage',pos,radiusM:.011}];
  const reduced={...p.draft,roles:[{id:'tip',radiusM:.021}]};
  const chord=globals.motionScore.place(reduced,{anchor:fixture.anchor,keepOut,clearanceM:0});
  assert.equal(chord.state,'modeled');
  const actual=formation.plan({...fixture,keepOut});
  assert.equal(actual.state,'blocked');
  assert.equal(actual.failure.phase,'clearance');
  assert.equal(actual.failure.contact.other,'arc_gap');
  assert.equal(actual.draft,undefined);
  near(formation.at(actual,1200).ideal.tip.pos,pos);
  const off=formation.plan({...fixture,keepOut:[{...keepOut[0],pos:[4,4,0]}]});
  assert.equal(off.state,'planned');
});

test('keys remain a genuine requirement; cannot discard a whole interval or a collision to fit the budget',()=>{
  const p=formation.plan({...walk,maxKeys:3});
  assert.equal(p.failure.phase,'key_budget');
  assert.equal(p.summary.neededKeys,4);
  assert.equal(p.draft,undefined);
  assert.throws(()=>formation.at(p,800),/reached score placement/);

  const crossing=formation.plan({
    anchor:{origin:[0,0,1]},roles:{red:{offset:[-1,0,0],radiusM:.2},blue:{offset:[1,0,0],radiusM:.2}},
    keys:[{atMs:0,offset:[0,0,0]},{atMs:1000,offset:[0,0,0],shape:{red:{offset:[1,0,0]},blue:{offset:[-1,0,0]}}}],
  });
  assert.equal(crossing.state,'blocked');
  assert.equal(crossing.failure.contact.kind,'role-overlap');
  assert.equal(crossing.failure.contact.atMs,500);
});

test('a successfully baked score rebases as plain data and screens newly supplied keep-outs independently',()=>{
  const p=formation.plan(walk);
  const portable=JSON.parse(JSON.stringify(p.draft));
  const destination={origin:[100,200,2],headingDeg:180};
  const transfer=globals.motionScore.place(portable,{anchor:destination});
  const mid=globals.motionScore.at(transfer,800);
  near(mid.poses.lead.pos,[99,199.5,2],.001);
  assert.equal(transfer.state,'modeled');
  const fixed=globals.motionScore.place(portable,{anchor:destination,keepOut:[{id:'other_set',space:'world',pos:[99,199.5,2],radiusM:.5}]});
  assert.equal(fixed.state,'blocked');
  assert.throws(()=>formation.at({...p},800),/original formation/);
  assert.throws(()=>formation.at(p,1600.01),/inside/);
  assert.throws(()=>formation.plan({...walk,roles:{lead:walk.roles.lead},keys:[
    walk.keys[0],{...walk.keys[1],shape:{ghost:{offset:[0,0,0]}}},
  ]}),/existing roles/);
});

test('real disconnected MCP turns a formation turn into a placed portable motion score',{timeout:300000},async()=>{
  const n='formation-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'formation.plan'})).content[0].text,/maxErrorM/);
    const q=await client.call('run',{code:`
      const p=formation.plan(${JSON.stringify(walk)});
      const pose=formation.at(p,800);
      const placed=motionScore.place(p.draft,{anchor:{origin:[100,200,2],headingDeg:180}});
      const mid=motionScore.at(placed,800);
      return [p.state,p.summary.neededKeys,pose.errors.banner<=pose.maxErrorM.banner,
        placed.state,mid.poses.lead.pos,p.visualConfirmed];`});
    const message=q.content.find(c=>c.type==='text').text;
    assert.equal(!!q.isError,false,message);
    assert.equal(q._meta.requests,0);
    assert.match(message,/=> \["planned",4,true,"modeled",\[99,199.5,2\],null\]/);
  } finally {client.close();}
});
