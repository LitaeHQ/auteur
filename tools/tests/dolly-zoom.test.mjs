import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/dolly_zoom.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const DZ=install({GtaError:Error}).globals.dollyZoom,rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));
const tan=v=>Math.tan(v*rad/2);
const spec=()=>({opening:{pos:[0,-6,1.3],fov:48,aspect:16/9},
  hero:{pos:[0,0,1.3],radiusM:.55},layers:{display:{pos:[0,8,1.3],sizeM:[2,1.5],safe:[.16,.16,.84,.84]}},
  driver:'display',keys:[{atS:0,factor:1},{atS:3,factor:1.28}],travelRangeM:[3,14],fovRangeDeg:[25,80]});
const blocker=(pos,min=[-.1,-.1,-.4],max=[.1,.1,.4],rot=[0,0,0])=>({frame:{pos,rot},min,max});

test('inverse move enlarges the background by authored factors without changing hero sphere size',()=>{
  const s=spec(),p=DZ.solve(s),d0=6,r=s.hero.radiusM;
  assert.equal(p.state,'planned');near(p.keys[0].fov,48);
  assert.ok(p.keys[1].distanceM>9.6&&p.keys[1].fov<31);
  const a=DZ.frame(p,0),b=DZ.frame(p,3);
  near(b.layers.display.height/a.layers.display.height,1.28);
  for(let i=0;i<=300;i++){
    const u=i/300,t=3*u,q=DZ.frame(p,t),D=q.distanceM,slope=tan(q.view.fov),
      fromGeometry=r/(Math.sqrt(D*D-r*r)*slope),goal=1+.28*u*u*(3-2*u);
    near(fromGeometry,a.hero.height);
    near(q.layers.display.height/a.layers.display.height,goal);
    near(q.factor,goal);
    near(q.view.pos[1],-D);
    near(a.hero.height,r/(Math.sqrt(d0*d0-r*r)*tan(48)));
  }
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('moving closer widens the lens and deliberately shrinks the reference background',()=>{
  const s=spec();s.ease='linear';s.keys[1].factor=.82;
  const p=DZ.solve(s),a=DZ.frame(p,0),b=DZ.frame(p,3);
  assert.equal(p.state,'planned');assert.ok(b.distanceM<6&&b.view.fov>48);
  near(b.layers.display.height/a.layers.display.height,.82);
  near(DZ.frame(p,1).factor,.94);
  s.keys[1].factor=.35;
  const q=DZ.solve(s);assert.equal(q.state,'blocked');assert.equal(q.reason,'background-scale-unreachable');
});

test('secondary layer framing can veto a reachable driver target, not silently drop it',()=>{
  const s=spec();s.layers.side={pos:[1,6,1.3],sizeM:[1,2],heightRange:[0,.22]};
  let q=DZ.solve(s);
  assert.equal(q.state,'blocked');assert.equal(q.reason,'layer-frame');assert.equal(q.witness.layer,'side');
  assert.equal(q.witness.atS,3);
  s.layers.side.heightRange=[0,1];
  q=DZ.solve(s);assert.equal(q.state,'planned');
  s.hero.safe=[.47,.47,.53,.53];
  assert.equal(DZ.solve(s).reason,'hero-frame');
});

test('continuous travel and log-focal speed bounds enclose dense independent differences',()=>{
  const s=spec();
  s.keys=[{atS:0,factor:1},{atS:1.5,factor:1.28},{atS:3.2,factor:.85}];
  const p=DZ.solve(s);
  assert.equal(p.state,'planned');
  for(const seg of p.segments){
    const eps=1e-5;
    for(let i=1;i<200;i++){
      const t=seg.fromS+(seg.toS-seg.fromS)*i/200,a=DZ.frame(p,t-eps),b=DZ.frame(p,t+eps),
        v=Math.abs(b.distanceM-a.distanceM)/(2*eps),
        z=Math.abs(Math.log2(1/tan(b.view.fov))-Math.log2(1/tan(a.view.fov)))/(2*eps);
      assert.ok(v<=seg.upperRate.travelMps+1e-8);assert.ok(z<=seg.upperRate.zoomStopsS+1e-8);
    }
  }
  const cap={...s,maxTravelMps:p.segments[0].upperRate.travelMps*.9};
  assert.equal(DZ.solve(cap).reason,'travel-rate-bound');
  const z={...s,maxZoomStopsS:p.segments[0].upperRate.zoomStopsS*.9};
  assert.equal(DZ.solve(z).reason,'zoom-rate-bound');
});

test('a rotated mid-path obstacle and a padded hero sightline produce different blockers',()=>{
  const s=spec();s.blockers={pillar:blocker([0,-7.7,1.3],[-.1,-.05,-.3],[.1,.05,.3],[0,0,30])};
  let p=DZ.solve(s);assert.equal(p.reason,'camera-path');assert.equal(p.witness.blocker,'pillar');
  s.blockers={offset:blocker([.4,-2,1.3])};
  p=DZ.solve(s);assert.equal(p.reason,'hero-sight-envelope');
  assert.equal(DZ.solve({...s,heroSight:false}).state,'planned');
});

test('a vertical rolled axis preserves focus direction and invariant layer size',()=>{
  const s=spec();s.opening.pos=[0,0,-4.7];s.opening.rollDeg=35;s.layers.display.pos=[0,0,9.3];
  const p=DZ.solve(s),a=DZ.frame(p,0),b=DZ.frame(p,3);
  const basis=axesFromRotation(b.view.rotDeg);
  equalPair(basis.forward,[0,0,1]);near(b.view.rotDeg[1],35);
  near(b.layers.display.height/a.layers.display.height,1.28);
  assert.ok(b.view.pos[2]<a.view.pos[2]);
});

test('authorial range, immutable result and accessor guards refuse invalid promises',()=>{
  const s=spec(),p=DZ.solve(s),f=DZ.frame(p,1.5);
  s.keys[1].factor=.7;p.keys[1].distanceM=99;
  assert.deepEqual(DZ.frame(p,1.5),f);
  assert.throws(()=>DZ.frame({...p},1),/original/);
  const t=spec();t.fovRangeDeg=[25,30];assert.equal(DZ.solve(t).reason,'opening-outside-range');
  const trap=spec();let ran=false;
  Object.defineProperty(trap.hero,'radiusM',{get(){ran=true;return .55;}});
  assert.throws(()=>DZ.solve(trap),/data fields/);assert.equal(ran,false);
});

test('disconnected MCP produces a real proxy contact sheet with enlarging backdrop',async()=>{
  const n='auteur-dolly-zoom-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='dollyZoom.solve').example.replace('return a','');
    const r=await call('run',{code:src+`
      const at=[0,1.5,3].map(atS=>dollyZoom.frame(a,atS));
      const q=playblast.sheet({boxes:{display:{min:[-1,-.01,-.75],max:[1,.01,.75],pos:[0,8,1.3]}},
        frames:at.map(f=>({atS:f.atS,view:f.view})),width:320,height:180,focus:["display"]});
      return {metrics:at.map(f=>[f.factor,f.hero.height,f.layers.display.height]),image:q.image,
        coverage:q.frames.map(t=>t.focusRects[0]),visual:a.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);
    assert.equal(q.image,1);near(q.metrics[2][0],1.28);
    near(q.metrics[2][1],q.metrics[0][1]);
    const height=q.coverage.map(x=>x[3]-x[1]);
    assert.ok(height.every((v,i)=>i===0||v>height[i-1]), JSON.stringify(q.coverage));
    near(height[2]/height[0],1.28,.1);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    assert.equal(Buffer.from(images[0].data,'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  } finally {close();}
});
