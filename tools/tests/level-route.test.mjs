import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/level_route.mjs';
import {install as limbInstall} from '../../mcp/lang/modules/limb_design.mjs';
const {levelRoute:r}=install({GtaError:Error}).globals;
const {limb}=limbInstall({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  decks:{low:{min:[-3,-2],max:[0,2],z:0},high:{min:[4,-2],max:[7,2],z:1}},
  ramps:{walk:{from:'low',to:'high',start:[0,0],end:[4,0],widthM:1.2}},
  marks:{open:{deck:'low',xy:[-2,0]},close:{deck:'high',xy:[6,0]}},
  from:'open',to:'close',
  envelope:{widthM:.6,lengthM:.5,heightM:1.7},
});

test('from lower to upper deck, retain the exact full-footprint rise profile and invert it descending',()=>{
  const b=basic(), p=r.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.steps.map(x=>x.ramp??null),[null,'walk',null]);
  assert.equal(p.localPath.length,5);
  for(const [[a,y,z],[x,Y,Z]] of p.localPath.map((q,i)=>[q,[[-2,0,0],[-.35,0,0],[3.65,0,1],[4.35,0,1],[6,0,1]][i]])){
    approx(a,x);approx(y,Y);approx(z,Z);
  }
  approx(p.distanceM,4+Math.hypot(4,1));
  assert.equal(r.check(b,JSON.parse(JSON.stringify(p.steps))).state,'checked');
  const q=r.plan({...b,from:'close',to:'open'});
  assert.equal(q.state,'planned');
  assert.deepEqual(q.localPath,[...p.localPath].reverse());
  assert.equal(q.visualConfirmed,null);
});

test('local stage yaw and elevation do not affect the route, and the world track really feeds limb.plan',()=>{
  const b=basic(), a=r.plan(b);
  b.anchor={pos:[12,20,3],yawDeg:90};
  const p=r.plan(b);
  assert.deepEqual(p.localPath,a.localPath);
  approx(p.worldPath[0][0],12);
  approx(p.worldPath[0][1],18);
  approx(p.worldPath.at(-1)[1],26);
  approx(p.worldPath.at(-1)[2],4);
  const t=r.track(b,p.steps,{speedMps:1.7,id:'entrance'});
  assert.equal(t.limbCompatible,true);
  approx(t.durationS,p.distanceM/1.7);
  assert.equal(t.track.keys.length,p.worldPath.length);
  assert.deepEqual(t.track.keys[2][1],p.worldPath[2]);
  const l=limb.plan({durationS:t.durationS,bodyTracks:[t.track],limbs:{hand:{lengthsM:[.55,.55],offset:[0,0,.7],pole:[1,0,0],
    holds:[{id:'touch',fromS:0,toS:.12,target:[12.23,18,3.8]}]}}});
  assert.equal(l.state,'planned',JSON.stringify(l));
});

test('a small overhead blocker between route knots prevents a short ramp and selects a second seam',()=>{
  const b=basic();
  b.ramps.side={...b.ramps.walk,start:[0,1.28],end:[4,1.28],widthM:.9};
  const old=r.plan(b);
  assert.equal(old.steps[1].ramp,'walk');
  b.blockers={thinBeam:{pos:[1.725,0,1.78],min:[-.018,-.35,0],max:[.018,.35,.15],yawDeg:15}};
  const failed=r.check(b,old.steps);
  assert.equal(failed.reason,'occupied',JSON.stringify(failed));
  assert.equal(failed.obstacle,'thinBeam');
  assert.equal(failed.step,1);
  assert.ok(failed.span[0]>.25&&failed.span[1]<.7);
  const q=r.plan(b);
  assert.equal(q.state,'planned',JSON.stringify(q));
  assert.equal(q.steps[1].ramp,'side');
  assert.ok(q.distanceM>old.distanceM);
});

test('under-ramp headroom uses the actual sloping slab, not its bounding box',()=>{
  const b=basic();b.decks.high.z=2;
  b.decks.cross={min:[.4,-2],max:[3.8,2],z:0};
  b.envelope={widthM:.22,lengthM:.25,heightM:1.2,padM:0,maxGrade:.7};
  b.marks.open={deck:'cross',xy:[3.2,-1.3]};
  b.marks.close={deck:'cross',xy:[3.2,1.3]};
  const high=r.plan(b);
  assert.equal(high.state,'planned',JSON.stringify(high));
  const flatBox=structuredClone(b);
  delete flatBox.ramps.walk;
  flatBox.blockers={wrongEnvelope:{pos:[0,0,0],min:[0,-.6,-.15],max:[4,.6,2]}};
  assert.equal(r.plan(flatBox).reason,'noModeledRoute','an AABB would reject this modeled underpass');
  b.marks.open.xy[0]=1;
  b.marks.close.xy[0]=1;
  const low=r.check(b,high.steps);
  assert.equal(low.reason,'occupied',JSON.stringify(low));
  assert.equal(low.kind,'ramp');
  assert.equal(low.obstacle,'walk');
});

test('a different deck roof is a slab, while the actual supporting deck or ramp is allowed to touch',()=>{
  const b=basic();
  b.decks.roof={min:[1,-1],max:[2,1],z:2.1,thicknessM:.12};
  const q=r.plan(b);
  assert.equal(q.reason,'noModeledRoute');
  assert.ok(q.diagnostics.some(x=>x.kind==='deck'&&x.obstacle==='roof'));
  b.decks.roof.z+=.6;
  assert.equal(r.plan(b).state,'planned');
  const flat=basic();
  flat.marks.close={deck:'low',xy:[-.5,0]};
  assert.equal(r.plan(flat).state,'planned');
  flat.marks.close.xy[0]=-.33;
  assert.equal(r.plan(flat).reason,'supportEdge');
});

test('an authored waypoint graph can detour around a rotated off-pivot prop on the same deck',()=>{
  const b={
    decks:{court:{min:[-4,-3],max:[4,3],z:0}},
    marks:{a:{deck:'court',xy:[-3,0]},l:{deck:'court',xy:[-1.6,1.6]},r:{deck:'court',xy:[1.6,1.6]},z:{deck:'court',xy:[3,0]}},
    from:'a',to:'z',envelope:{widthM:.45,lengthM:.45,heightM:1.8,padM:.03},
    blockers:{prop:{pos:[0,0,0],min:[-.7,-.9,0],max:[.55,1.05,2],yawDeg:15}}
  };
  assert.equal(r.check(b,[{from:'a',to:'z'}]).obstacle,'prop');
  const p=r.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.steps.map(s=>s.to),['l','r','z']);
  assert.ok(p.distanceM>6);
  delete b.marks.l;delete b.marks.r;
  assert.equal(r.plan(b).reason,'noModeledRoute');
});

test('route across three levels: join perpendicular flights only through the middle deck',()=>{
  const b=basic();
  b.decks.attic={min:[4,6],max:[7,9],z:2};
  b.ramps.turn={from:'high',to:'attic',start:[5.5,2],end:[5.5,6],widthM:1.2};
  b.marks.close={deck:'attic',xy:[5.5,8]};
  const p=r.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.steps.map(x=>x.ramp??null),[null,'walk',null,'turn',null]);
  assert.equal(p.localPath.at(-1)[2],2);
  assert.ok(p.localPath.filter(x=>x[2]===1).length>=3);
  assert.equal(r.check(b,p.steps).state,'checked');
  const missing=structuredClone(b);
  delete missing.ramps.turn;
  assert.equal(r.plan(missing).reason,'noModeledRoute');
});

test('reject too narrow and too steep paths without treating the unused ramp as empty',()=>{
  const b=basic();
  b.ramps.walk.widthM=.57;
  const q=r.plan(b);
  assert.equal(q.reason,'noModeledRoute');
  assert.ok(q.diagnostics.some(x=>x.reason==='rampWidth'));
  b.ramps.walk.widthM=1.2;b.envelope.maxGrade=.2;
  assert.ok(r.plan(b).diagnostics.some(x=>x.reason==='rampGrade'));
  b.envelope.maxGrade=.25;
  assert.equal(r.plan(b).state,'planned');
});

test('invalid seams, illegal reverse movement, disconnected replay and attempts to teleport fail closed',()=>{
  const b=basic(), down=r.plan({...b,from:'close',to:'open'});
  b.ramps.walk.oneWay=true;
  assert.equal(r.plan(b).state,'planned');
  assert.equal(r.check({...b,from:'close',to:'open'},down.steps).reason,'unknownRampLeg');
  assert.equal(r.check(b,[{from:'open',to:'close'}]).reason,'deckTeleport');
  assert.equal(r.check(b,down.steps).reason,'brokenChain');
  const up=r.plan(b);
  assert.equal(r.check(b,up.steps.slice(0,1)).reason,'missingDestination');
  b.ramps.walk.end[1]=.02;
  assert.throws(()=>r.plan(b),/axis-aligned run/);
  b.ramps.walk.end=[3.9,0];
  assert.throws(()=>r.plan(b),/opposite deck/);
  b.ramps.walk.end=[4,0];b.ramps.walk.widthM=4.01;
  assert.throws(()=>r.plan(b),/seam width/);
});

test('a descending x-negative flight uses its trailing edge when modeling the highest support',()=>{
  const b=basic();
  b.from='close';b.to='open';
  b.ramps.walk={...b.ramps.walk,from:'high',to:'low',start:[4,0],end:[0,0],oneWay:true};
  const p=r.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.steps[1].to,'@walk:to');
  approx(p.localPath[1][0],4.35);approx(p.localPath[1][2],1);
  approx(p.localPath[2][0],3.65);approx(p.localPath[2][2],1);
  approx(p.localPath[3][0],-.35);approx(p.localPath[3][2],0);
  assert.equal(r.plan({...b,from:'open',to:'close'}).reason,'noModeledRoute');
});

test('real disconnected MCP builds, revalidates and exports a multilevel proxy route with no addon calls',{timeout:45_000},async()=>{
  const uid='auteur-level-route-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid);
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,700));
    }
    const result=await call('run',{code:'const b='+JSON.stringify(basic())+';const p=levelRoute.plan(b);if(!p.steps)return p;'+
      'const c=levelRoute.check(b,JSON.parse(JSON.stringify(p.steps)));const t=levelRoute.track(b,p.steps,{speedMps:1.7,id:"entrance"});'+
      'const l=limb.plan({durationS:t.durationS,bodyTracks:[t.track],limbs:{hand:{lengthsM:[.55,.55],offset:[0,0,.7],pole:[0,-1,0],'+
      'holds:[{id:"touch",fromS:0,toS:.12,target:[-2,-.23,.8]}]}}});'+
      'return {mode:p.state,check:c.state,track:t.state,keys:t.track.keys.length,limb:l.state,visual:p.visualConfirmed};'});
    const msg=result.content[0].text;
    assert.ok(!result.isError,msg);
    assert.equal(result._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',check:'checked',track:'drafted',keys:5,limb:'planned',visual:null});
  }finally{close();}
});
