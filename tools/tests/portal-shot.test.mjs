import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/portal_shot.mjs';

const {portalShot}=install({GtaError:Error}).globals;
const copy=o=>structuredClone(o),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const parallel={
  frame:{pos:[10,20,3],yawDeg:90},target:{y:10,min:[-2,0],max:[2,2]},
  portals:[{id:'near',pos:[0,2,0],min:[-.8,.5],max:[.8,1.5]},
    {id:'far',pos:[0,6,0],min:[-.8,.5],max:[.8,1.5]}],
  views:[{id:'center',eye:[0,0,1]},{id:'side',eye:[1.5,0,1]}],
  details:{face:{min:[-.2,.9],max:[.2,1.2],minFraction:1}},
};
const pedestal={pos:[0,5,0],min:[-.15,0,.7],max:[.15,.2,1.3]};

test('parallel finite apertures rank the view that actually covers the protected patch',()=>{
  const p=portalShot.plan(parallel);
  assert.equal(p.state,'planned');
  assert.equal(p.recommended.id,'center');
  near(p.recommended.fraction,.52);
  p.recommended.eyeWorld.forEach((v,i)=>near(v,[10,20,4][i]));
  p.recommended.targetCentreWorld.forEach((v,i)=>near(v,[0,20,4][i]));
  assert.equal(p.viewCount,2);
  assert.equal(p.views[1].first.kind,'apertureMiss');
  assert.equal(p.detail.details[0].met,true);
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);assert.equal(p.executed,false);
});

test('crossing order analytically clips half the common view when the aperture planes cross',()=>{
  const q={target:{y:10,min:[-2,0],max:[2,2]},edgeInsetM:0,
    views:[{id:'center',eye:[0,0,1]}],
    portals:[
      {id:'leftTilt',pos:[0,4,0],yawDeg:45,min:[-2,0],max:[2,2]},
      {id:'rightTilt',pos:[0,4,0],yawDeg:-45,min:[-2,0],max:[2,2]},
    ]};
  const a=portalShot.check(q,'center');
  assert.equal(a.state,'screened');
  near(a.fraction,.5);
  near(a.orderTrimmedM2,4);
  assert.ok(a.fragments[0].every(p=>p[0]<=1e-7));
  q.portals.reverse();
  const b=portalShot.check(q,'center');
  near(b.fraction,.5);
  assert.ok(b.fragments[0].every(p=>p[0]>=-1e-7));
  const reversed=copy(parallel);
  reversed.portals.reverse();
  assert.equal(portalShot.check(reversed,'center').first.kind,'crossingOrder');
});

test('a prominent occluder preserves broad coverage but blocks the protected detail',()=>{
  const q={...parallel,blockers:{pedestal}};
  const r=portalShot.check(q,'center');
  assert.equal(r.state,'blocked');
  assert.equal(r.first.kind,'detailCoverage');
  near(r.details[0].fraction,0);
  near(r.occluders[0].removedM2,.72);
  near(r.visibleM2,4.16-.72);
  assert.ok(r.fraction>.4);
  assert.equal(r.fragments.length,4);
});

test('overlapping occluders subtract a union, not the sum of clipped areas',()=>{
  const q={...parallel,blockers:{pedestal,same:pedestal}};
  const a=portalShot.check(q,'center');
  assert.equal(a.occluders.length,1);
  near(a.fraction,(4.16-.72)/8);
  const partly={...pedestal,pos:[.18,5,0]};
  q.blockers={pedestal,partly};
  const b=portalShot.check(q,'center');
  assert.equal(b.occluders.length,2);
  assert.ok(b.fraction<a.fraction);
  assert.ok(b.fraction>(4.16-1.44)/8);
});

test('behind-subject boxes ignore, but a crossing box is clipped to the subject plane',()=>{
  const q={...parallel,details:{},blockers:{behind:{...pedestal,pos:[0,12,0]}}};
  const behind=portalShot.check(q,'center');
  near(behind.fraction,.52);
  assert.deepEqual(behind.occluders,[]);
  q.blockers.cross={pos:[0,9,0],yawDeg:23,min:[-.4,-.1,.8],max:[.4,2,1.2]};
  const a=portalShot.check(q,'center');
  assert.equal(a.state,'screened');
  assert.ok(a.fraction<behind.fraction);
  assert.equal(a.occluders[0].id,'cross');
});

test('singular foreground, inconclusive camera planes, and fragment budget do not report a view',()=>{
  const near=portalShot.check({...parallel,blockers:{near:{...pedestal,pos:[0,.01,0]}}},'center');
  assert.equal(near.state,'inconclusive');
  assert.equal(near.first.kind,'occluderCrossesNearPlane');
  assert.equal(near.fragments,null);
  const short=portalShot.check({...parallel,maxFragments:1,blockers:{pedestal}},'center');
  assert.equal(short.first.kind,'fragmentLimit');
  const moved=copy(parallel);
  moved.portals[0].pos[1]=.01;
  assert.equal(portalShot.check(moved,'center').first.kind,'apertureNotBetweenReferencePlanes');
  moved.portals[0].pos[1]=1;
  moved.views[0].eye[1]=10;
  assert.equal(portalShot.check(moved,'center').first.kind,'targetBehindOrNear');
});

test('glancing through the edge of a frame can be refused by the explicit inset',()=>{
  const q=copy(parallel);
  q.edgeInsetM=0;
  const raw=portalShot.check(q,'center');
  q.edgeInsetM=.08;
  const padded=portalShot.check(q,'center');
  assert.ok(padded.fraction<raw.fraction);
  assert.ok(padded.details[0].met);
});

test('closed-form parallel interval oracle agrees across 60 distinct shifted rectangles',()=>{
  let seed=38127;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  for(let i=0;i<60;i++){
    const q=copy(parallel);
    q.edgeInsetM=0;q.details={};q.views[0].eye[0]=rand()*.5-.25;
    q.portals.forEach(p=>{p.pos[0]+=rand()*.9-.45;p.pos[2]+=rand()*.6-.3;});
    const e=q.views[0].eye;
    let left=q.target.min[0],right=q.target.max[0],down=q.target.min[1],up=q.target.max[1];
    for(const p of q.portals){
      const size=q.target.y/p.pos[1],x=v=>e[0]+(p.pos[0]+v-e[0])*size,z=v=>e[2]+(p.pos[2]+v-e[2])*size;
      left=Math.max(left,x(p.min[0]));right=Math.min(right,x(p.max[0]));
      down=Math.max(down,z(p.min[1]));up=Math.min(up,z(p.max[1]));
    }
    const expected=Math.max(0,right-left)*Math.max(0,up-down);
    const got=portalShot.check(q,'center');
    near(got.visibleM2??0,expected);
  }
});

test('invalid inputs never invent a fallback scene or a view',()=>{
  for(const f of [
    q=>q.portals.push(q.portals[0]),q=>q.details.face.min=[-3,0],q=>q.edgeInsetM=1,
    q=>q.target.min=[0,0,0],q=>q.views[0].eye=[NaN,0,0],q=>q.views[1].id='Center',
    q=>q.maxFragments=999,q=>q.minFraction=-1,q=>q.visibility='unbounded',
  ]){
    const q=copy(parallel);f(q);
    assert.throws(()=>portalShot.plan(q),/portalShot/);
  }
  assert.throws(()=>portalShot.check(parallel,'missing'),/portalShot/);
});

test('real disconnected MCP discovers ordered aperture planning and screens the protected detail',{timeout:45_000},async()=>{
  const id='auteur-portal-shot-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(parallel)+';\n'+
      'const p=portalShot.plan(q),s=portalShot.check(q,p.recommended.id);'+
      'return {mode:p.state,mark:p.recommended.id,sight:s.state,visiblePercent:Math.round(s.fraction*100),protected:s.details[0].met,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',mark:'center',sight:'screened',visiblePercent:52,protected:true,visual:null});
  }finally{close();}
});
