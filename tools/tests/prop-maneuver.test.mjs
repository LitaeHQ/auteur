import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/maneuver.mjs';

const m=install({GtaError:Error}).globals.maneuver;
const sample=()=>Function(api[0].example.replace('return maneuver.plan(spec)','return spec'))();
const prism=(pos,min,max)=>({space:'stage',pos,box:{min,max}});

test('turns edge-on to pass a tight doorway and restores the requested destination facing',()=>{
  const s=sample(), r=m.plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.fastestProved,true);
  assert.equal(r.durationS,9);
  const a=m.legs(r).legs;
  assert.deepEqual(a.map(q=>[q.kind,q.fromYawDeg,q.toYawDeg]),[
    ['turn',0,90],['translate',90,90],['translate',90,90],['turn',90,0],
  ]);
  assert.deepEqual(m.legs(r,{start:2,limit:1}).legs,[a[2]]);
  assert.deepEqual(m.at(r,4.5).prop,{...s.prop,pos:[0,0,0],rotDeg:[0,0,90]});
  assert.deepEqual(m.at(r,9).prop.pos,[0,3,0]);
  assert.equal(m.at(r,9).prop.rotDeg[2],0);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  Object.assign(r,{durationS:500});
  assert.throws(()=>m.at(r,10),/outside/);
});

test('rejects a translation whose clear endpoints conceal an interior contact',()=>{
  const s=sample();
  s.links=[['start','finish']];
  delete s.marks.door;
  s.yaws=[0];
  s.obstacles={trip:prism([0,0,0],[-.005,-.01,0],[.005,.01,1])};
  const r=m.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.search.blockedStates,0);
  assert.equal(r.search.translation.blocked,1);
  const w=r.search.witnesses[0];
  assert.equal(w.kind,'translation');
  assert.equal(w.obstacle,'trip');
  // Closed-form contact when the translated centre reaches .28 + .01 + .03
  // metres from the obstacle on Y. A thin blocker between marks is not skipped.
  assert.ok(Math.abs((3-.32)/6-w.along[0])<1e-8);
  assert.ok(Math.abs((3+.32)/6-w.along[1])<1e-8);
});

test('correctly separates a high beam and tests an off-centre prop on a sloped 3D path',()=>{
  const s=sample();
  s.links=[['start','finish']];
  delete s.marks.door;
  s.yaws=[0];
  s.prop={min:[0,-.3,-.25],max:[1.2,.3,1]};
  s.anchor={origin:[100,200,5],yawDeg:90};
  s.obstacles={beam:prism([0,0,1.2],[-2,-.05,0],[2,.05,.1])};
  const far=m.plan(s);
  assert.equal(far.state,'planned');
  assert.deepEqual(m.at(far,3).prop.pos,[100,200,5]);
  assert.equal(m.at(far,3).prop.rotDeg[2],90);
  assert.equal(m.at(far,3).prop.max[0],1.2);
  s.marks.start.at[2]=-1;
  s.marks.finish.at[2]=2;
  const near=m.plan(s);
  assert.equal(near.state,'blocked');
  assert.equal(near.search.blockedStates,0);
  assert.equal(near.search.witnesses[0].obstacle,'beam');

  // World-fixed obstacles do not rebase with differently anchored copies.
  s.obstacles.beam.space='world';
  assert.equal(m.plan(s).state,'planned');
});

test('a short turn hits between poses; another winding is modeled, never fabricated on budget exhaustion',()=>{
  const s={
    anchor:{origin:[0,0,0]},prop:{min:[0,-.05,0],max:[1.8,.05,.4]},
    marks:{design:{at:[0,0,0]}},links:[],yaws:[0,90],
    start:{mark:'design',yawDeg:0},end:{mark:'design',yawDeg:90},
    obstacles:{pedestal:prism([1.13,1.13,0],[-.06,-.06,0],[.06,.06,.5])},
  };
  const r=m.plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.search.blockedStates,0);
  assert.equal(r.search.turn.blocked,1);
  assert.equal(r.search.witnesses[0].relativeDeg,45);
  assert.equal(m.legs(r).legs[0].signedTurnDeg,-270);
  assert.deepEqual(m.at(r,r.durationS/2).prop.rotDeg,[0,0,225]);
  const limited=m.plan({...s,turnBudget:1});
  assert.equal(limited.state,'unresolved');
  assert.equal(limited.search.turn.checks,1);
  assert.equal(limited.search.turn.unresolved,1);
  assert.throws(()=>m.legs(limited),/original/);
});

test('tight turn is certified by subdivision rather than a whole-motion bounding radius',()=>{
  const s={
    anchor:{origin:[0,0,0]},prop:{min:[0,-.05,0],max:[1.8,.05,.4]},
    marks:{pivot:{at:[0,0,0]}},links:[],yaws:[0,90],
    start:{mark:'pivot',yawDeg:0},end:{mark:'pivot',yawDeg:90},
    obstacles:{stop:prism([-.3,-.3,0],[-.05,-.05,0],[.05,.05,.5])},
  };
  const full=m.plan(s);
  assert.equal(full.state,'planned');
  assert.equal(m.legs(full).legs[0].signedTurnDeg,90);
  assert.ok(full.search.turn.checks>4); // the full-circle hull includes the stop
  assert.equal(full.search.turn.blocked,1);
  assert.equal(full.search.turn.unresolved,0);
});

test('a confirmed bypass can remain usable without claiming the uncertain shortcut was ruled out',()=>{
  const s=sample();
  Object.assign(s.marks,{sideA:{at:[4,-3,0],turn:false},sideB:{at:[4,3,0],turn:false}});
  s.links.push(['start','sideA'],['sideA','sideB'],['sideB','finish']);
  const limited=m.plan({...s,turnBudget:1});
  assert.equal(limited.state,'planned');
  assert.equal(limited.fastestProved,false);
  assert.equal(limited.durationS,14);
  assert.deepEqual(m.legs(limited).legs.map(x=>x.to),['sideA','sideB','finish']);
  const full=m.plan(s);
  assert.equal(full.durationS,9);
  assert.equal(full.fastestProved,true);
});

test('checks off-pivot rotated obstacles and validates malformed or ambiguous inputs',()=>{
  const s=sample();
  s.links=[['start','finish']];
  delete s.marks.door;
  s.yaws=[0];
  s.obstacles={edge:{
    ...prism([.75,0,0],[0,-.02,0],[1,.02,.5]),yawDeg:180,
  }};
  assert.equal(m.plan(s).state,'blocked');
  s.obstacles.edge.yawDeg=0;
  assert.equal(m.plan(s).state,'blocked'); // the prop is two metres wide
  s.obstacles.edge.pos[0]=1.05;
  assert.equal(m.plan(s).state,'planned');
  s.obstacles.edge.yawDeg=180;
  assert.equal(m.plan(s).state,'blocked');
  for(const x of [
    {...s,yaws:[0,360]},
    {...s,links:[['start','finish'],['finish','start']]},
    {...s,links:[['start','ghost']]},
    {...s,end:{...s.end,yawDeg:90}},
    {...s,obstacles:{edge:{...s.obstacles.edge,box:{min:[0,,0],max:[1,.02,.5]}}}},
  ]) assert.throws(()=>m.plan(x),/maneuver:/);
});

test('normal disconnected MCP imports authored layout walls, checks turn, and renders proxy only',{timeout:300000},async()=>{
  const name='auteur-prop-maneuver-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'maneuver.plan'})).content[0].text,/maneuver\.plan/);
    const s=sample();
    const r=await call('run',{code:`
      const s=${JSON.stringify(s)};
      const set=setLayout.plan({anchors:{entry:{pos:[100,200,5],yawDeg:90}},
        assets:{wall:{source:'placeholder',label:'Scenic wall',box:s.obstacles.left.box}},
        props:{left:{asset:'wall',anchor:'entry',offset:[-1.6,0,0]},
          right:{asset:'wall',anchor:'entry',offset:[1.6,0,0]}}});
      s.anchor={origin:[100,200,5],yawDeg:90};
      const boxes={};
      for(const [id,m] of Object.entries(set.marks)) {
        const {min,max,frame}=m.box;
        s.obstacles[id]={space:'world',pos:frame.pos,yawDeg:frame.rot[2],box:{min,max}};
        boxes[id]={min,max,pos:frame.pos,rotDeg:frame.rot,colour:'#395a7f'};
      }
      const p=maneuver.plan(s);
      if(p.state!=='planned') return p;
      const frame=maneuver.at(p,4.5);
      const review=playblast.sheet({boxes:{...boxes,prop:{...frame.prop,colour:'#dd8822'}},
        view:{pos:[107,201,8],target:[100,200,5.5],fov:48},width:160,height:90,
        frames:[{atS:4.5}],focus:['prop']});
      return {pose:frame.prop.pos,yaw:frame.prop.rotDeg[2],planned:p.state,visual:review.visualConfirmed,
        rendered:review.frames[0].stats[2][1]>0,focused:Array.isArray(review.frames[0].focusRects[0]),image:review.image};
    `});
    const text=r.content.find(x=>x.type==='text')?.text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1);
    const res=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(res,{pose:[100,200,5],yaw:180,planned:'planned',visual:null,rendered:true,focused:true,image:1});
  } finally { close(); }
});
