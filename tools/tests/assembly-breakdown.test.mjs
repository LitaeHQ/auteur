import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/assembly_breakdown.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeManeuver} from '../../mcp/lang/modules/maneuver.mjs';

const context={GtaError:Error};
const B=install({...context,globals:{...makeLayout(context).globals,...makeManeuver(context).globals}}).globals.breakdown;
const asset=(min,max)=>({source:'placeholder',box:{min,max}});
const part=(asset,offset,on)=>({asset,offset,anchor:'deck',...(on?{on}:{})});
const base=()=>({
  layout:{
    anchors:{deck:{pos:[0,0,0]}},
    assets:{plinth:asset([-.8,-.8,0],[.8,.8,1]),crown:asset([-.3,-.25,0],[.3,.25,.35])},
    props:{plinth:part('plinth',[0,0,0]),crown:part('crown',[0,0,0],'plinth')},
  },
  anchor:'deck',moves:{plinth:[{park:[-3,0,0]}],crown:[{park:[3,0,1.3]}]},
});
const crossing=()=>({
  layout:{anchors:{deck:{pos:[0,0,0]}},assets:{cube:asset([-.35,-.35,0],[.35,.35,.7])},
    props:{caseA:part('cube',[0,0,0]),caseB:part('cube',[0,3,0])}},
  anchor:'deck',moves:{caseA:[{park:[3,1,0]}],caseB:[{via:[[3,1,0]],park:[6,1,0]}]},
});

test('top support forces release before slide, and exact reverse restores both original pivots',()=>{
  const s=base(), r=B.plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.fastestProved,true);
  assert.deepEqual(r.steps.map(x=>x.part),['crown','plinth']);
  assert.equal(r.steps[0].releaseS,.12);
  const mid=B.at(r,.06);
  assert.equal(mid.phase,'support-release');
  assert.deepEqual(mid.boxes.crown.pos,[0,0,1.06]);
  const rev=B.at(r,r.durationS-.06,{reverse:true});
  assert.equal(rev.phase,'support-contact');
  assert.deepEqual(rev.boxes.crown.pos,[0,0,1.06]);
  const final=B.at(r,r.durationS);
  assert.deepEqual(final.boxes.crown.pos,[3,0,1.3]);
  assert.deepEqual(final.boxes.plinth.pos,[-3,0,0]);
  assert.deepEqual(B.at(r,r.durationS,{reverse:true}).boxes,B.at(r,0).boxes);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.throws(()=>B.at({...r},1),/original/);
});

test('searches extraction order globally because a parked part can obstruct a later route',()=>{
  const r=B.plan(crossing());
  assert.equal(r.state,'planned');
  assert.deepEqual(r.steps.map(x=>x.part),['caseB','caseA']);
  assert.equal(r.examples[0].part,'caseB');
  assert.equal(r.examples[0].obstacle,'caseA');
  assert.equal(r.examples[0].obstacleType,'scenery');
  assert.equal(r.fastestProved,true);
  assert.equal(B.plan({...crossing(),routeBudget:1}).state,'unresolved');
});

test('static contacting support is exempted in vertical release only, never a same-name roof',()=>{
  const s=base();
  s.liftM=.6;
  s.layout.keepOut={plinth:{pos:[0,0,1.43],box:{min:[-.4,-.4,0],max:[.4,.4,.06]}}};
  const r=B.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.blocked.examples[0].reason,'support-release');
  assert.equal(r.blocked.examples[0].obstacle,'plinth');
  assert.equal(r.blocked.examples[0].obstacleType,'keep-out');
  delete s.layout.keepOut;
  s.moves.crown=[{park:[3,0,.70]}];
  // The park itself is a drop below the original support level; the diagonal
  // after release passes through the plinth unless a usable via is supplied.
  s.liftM=.12;
  const unsafe=structuredClone(s);
  unsafe.moves.crown[0].park=[.1,0,.7];
  const occupied=B.plan(unsafe);
  assert.equal(occupied.state,'blocked');
  assert.equal(occupied.blocked.examples[0].reason,'travel');
  assert.equal(occupied.blocked.examples[0].obstacleType,'scenery');
});

test('turns a bulky part for an opening even when it must return to the start yaw at its park',()=>{
  const s={
    layout:{
      anchors:{deck:{pos:[10,20,1],yawDeg:90}},
      assets:{panel:asset([-1,-.28,0],[1,.28,1]),wall:asset([-1,-.2,0],[1,.2,3])},
      props:{panel:part('panel',[0,-3,0]),left:part('wall',[-1.6,0,0]),right:part('wall',[1.6,0,0])},
    },
    anchor:'deck',moves:{panel:[{park:[0,3,0],via:[[0,0,0]]}]},
  };
  const t=B.plan(s);
  assert.equal(t.state,'planned');
  assert.equal(t.durationS,9);
  assert.deepEqual(B.at(t,4.5).boxes.panel.pos,[10,20,1]);
  assert.ok([0,180].includes(B.at(t,4.5).boxes.panel.rotDeg[2]));
  const oneDirection=structuredClone(s);
  oneDirection.moves.panel[0].yawsDeg=[90];
  assert.equal(B.at(B.plan(oneDirection),4.5).boxes.panel.rotDeg[2],180);
  assert.equal(B.at(t,t.durationS).boxes.panel.rotDeg[2],90);
  const refused=structuredClone(s);
  refused.moves.panel[0].yawsDeg=[];
  assert.equal(B.plan(refused).state,'blocked');
});

test('unmoved child prevents retiring its plinth; malformed routes and bad initial overlap fail closed',()=>{
  const s=base();
  delete s.moves.crown;
  const r=B.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.blocked.examples[0].reason,'unmoved-supported-child');
  const overlap=crossing();
  overlap.layout.props.caseB.offset=[.1,0,0];
  assert.equal(B.plan(overlap).blocked.reason,'initial-layout');
  for(const broken of [
    {...base(),anchor:'not-a-mark'},
    {...base(),liftM:.001},
    {...base(),moves:{ghost:[{park:[2,0,0]}]}},
    {...base(),moves:{crown:[{park:[0,0,1.12]}]}},
  ]) assert.throws(()=>B.plan(broken),/assembly breakdown:/);
});

test('chooses a longer alternate park when servicing other parts requires it',()=>{
  const s=crossing();
  // A fixed obstacle beyond case A blocks the second part's intended park through its first route.
  s.layout.keepOut={far:{pos:[6,1,0],box:{min:[-.45,-.45,0],max:[.45,.45,1]}}};
  s.moves.caseB.push({park:[6,4,0],via:[[3,3,0]],parkYawDeg:90});
  const p=B.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.steps.find(s=>s.part==='caseB').option,1);
  assert.deepEqual(B.at(p,p.durationS).boxes.caseB.pos,[6,4,0]);
  assert.equal(B.at(p,p.durationS).boxes.caseB.rotDeg[2],90);
});

test('real disconnected MCP turns layout and reverse assembly poses into a proxy contact sheet',{timeout:15000},async()=>{
  const name='auteur-exploded-set-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'breakdown.plan'})).content[0].text,/breakdown\.plan/);
    const r=await call('run',{code:`
      const p=breakdown.plan(${JSON.stringify(base())});
      if(p.state!=='planned') return p;
      const boxes=breakdown.at(p,0,{reverse:true}).boxes;
      const frames=[0,p.steps[1].toS/2,p.durationS].map(atS=>({
        atS,poses:Object.fromEntries(Object.entries(breakdown.at(p,atS,{reverse:true}).boxes)
          .map(([id,b])=>[id,{pos:b.pos,rotDeg:b.rotDeg}]))
      }));
      const image=playblast.sheet({boxes,frames,view:{pos:[0,-10,5],target:[0,0,1],fov:48},width:160,height:90});
      return {order:p.steps.map(s=>s.part), frames:image.frames.length, restored:frames[2].poses.crown.pos,
        picture:image.image, visual:image.visualConfirmed};
    `});
    const text=r.content.find(x=>x.type==='text')?.text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(o,{order:['crown','plinth'],frames:3,restored:[0,0,1],picture:1,visual:null});
  } finally { close(); }
});
