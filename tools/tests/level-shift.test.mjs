import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/level_shift.mjs';
import {axesFromRotation,obbCorners,toLocal} from '../../mcp/lang/modules/spatial.mjs';

const SHIFT=install({GtaError:Error}).globals.levelShift;
const fixtureSource=api[0].example.replace('return p','return p;'),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const example=()=>({lens:{sensorMm:[36,20.25],focalMm:[14,40],shiftMm:[[-12,12],[-12,12]],imageCircleMm:52},
  stations:{street:{pos:[0,-12,1.7],yawDeg:0},plaza:{pos:[0,-19,1.7],yawDeg:0}},subjects:{
    facade:{pos:[0,0,4],min:[-2,-.12,-4],max:[2,.12,4],safe:[.08,.08,.92,.94]},
    doorpost:{base:[1,0,0],heightM:3,safe:[.1,.1,.9,.95]}
  },hero:'facade',horizonV:[.6,.83]});

test('level verticals and authored horizon fit the whole facade at the best station',()=>{
  const p=SHIFT.solve(example()),s=SHIFT.view(p),z=SHIFT.view(p,{station:'plaza'});
  assert.equal(p.state,'planned');assert.deepEqual(p.ranking,['street','plaza']);
  assert.ok(s.heroHeight>z.heroHeight&&s.focalMm<z.focalMm);
  assert.deepEqual(s.view.rotDeg,[0,0,0]);near(s.horizonV,.75725);near(s.shiftMm[1],5.2093125);
  assert.ok(s.horizonV>=.6&&s.horizonV<=.83);
  const post=s.subjects.doorpost.upright;
  near(post[0][0],post[1][0]);assert.ok(post[1][1]<post[0][1]);
  near(s.subjects.facade.rect[1],.08);near(s.subjects.facade.rect[3],.94);
  assert.equal(s.executed,false);assert.equal(s.visualConfirmed,null);assert.equal(s.runtimeCamera,null);
});

test('both sensor corners and safety rectangle matter at a rotated station with signed horizontal shift',()=>{
  const x=example();x.stations={oblique:{pos:[-5,-12,1.7],yawDeg:-12}};
  x.subjects.facade.rotDeg=[4,-9,12];x.subjects.facade.safe=[.6,.1,.91,.94];
  const p=SHIFT.solve(x),s=SHIFT.view(p),g=x.lens.sensorMm,box=x.subjects.facade;
  assert.equal(p.state,'planned');assert.ok(s.shiftMm[0]>2);assert.equal(s.view.rotDeg[2],-12);
  const camera={pos:s.view.pos,...axesFromRotation(s.view.rotDeg)};
  const corners=obbCorners({pos:box.pos,...axesFromRotation(box.rotDeg)},box.min,box.max);
  const uv=corners.map(v=>{const [r,d,z]=toLocal(camera,v);return [
    s.view.opticalCenter[0]+s.focalMm*r/(d*g[0]),s.view.opticalCenter[1]-s.focalMm*z/(d*g[1])
  ];});
  const rect=[Math.min(...uv.map(p=>p[0])),Math.min(...uv.map(p=>p[1])),
    Math.max(...uv.map(p=>p[0])),Math.max(...uv.map(p=>p[1]))];
  rect.forEach((v,i)=>{near(v,s.subjects.facade.rect[i]);assert.ok(i<2?v>=box.safe[i]-1e-10:v<=box.safe[i]+1e-10);});
  const radii=[-1,1].flatMap(a=>[-1,1].map(b=>Math.hypot(a*g[0]/2-s.shiftMm[0],b*g[1]/2-s.shiftMm[1])));
  near(Math.max(...radii),s.imageCircle.farCornerRadiusMm);near(s.imageCircle.radiusMarginMm,26-Math.max(...radii));near(s.imageCircle.radiusMarginMm,0);
  near(s.subjects.doorpost.upright[0][0],s.subjects.doorpost.upright[1][0]);
});

const windowCase=()=>({lens:{sensorMm:[24,24],focalMm:[6,60],shiftMm:[[-12,12],[-12,12]],imageCircleMm:2*Math.hypot(13,12)},
  stations:{only:{pos:[0,0,0],yawDeg:0}},subjects:{post:{base:[2.5,10,0],heightM:1,safe:[.749,.1,.751,.9]}},hero:'post'});

test('image circle can create an interior feasible focal band even when both endpoint lenses fail',()=>{
  const s=windowCase(),p=SHIFT.solve(s),m=SHIFT.view(p);
  assert.equal(p.state,'planned');
  m.focalFeasibleMm.forEach((v,i)=>near(v,[19.904,28.096][i]));
  near(m.focalMm,28.096);near(m.shiftMm[0],-1);near(m.shiftMm[1],0);
  near(m.imageCircle.radiusMarginMm,0);
  for(const f of [6,19.7,28.3,60]){
    const q=SHIFT.solve({...s,lens:{...s.lens,focalMm:[f,f]}});
    assert.equal(q.state,'blocked');assert.equal(q.stations.only.reason,'image-circle');
  }
  const exact=SHIFT.solve({...s,lens:{...s.lens,focalMm:[24,24],imageCircleMm:2*Math.hypot(12,12)}});
  assert.equal(exact.state,'planned');near(SHIFT.view(exact).imageCircle.radiusMarginMm,0);
});

test('image-circle reserve shrinks focal envelope; too-small physical circle and below-depth checks refuse',()=>{
  const x=windowCase(),r=Math.hypot(13,12),p=SHIFT.solve({...x,lens:{...x.lens,reserveMm:.4}});
  assert.equal(p.state,'planned');
  near(SHIFT.view(p).focalMm,(6.024+Math.sqrt((r-.4)**2-12**2)-12)/.25);
  x.lens.reserveMm=1;
  let q=SHIFT.solve(x);
  assert.equal(q.stations.only.reason,'image-circle');
  near(q.stations.only.minCornerRadiusMm,Math.hypot(12,12));
  x.stations.only.pos=[0,10.05,0];
  q=SHIFT.solve(x);assert.equal(q.stations.only.reason,'depth-bounds');
  assert.equal(q.stations.only.subject,'post');
});

test('incompatible horizon and aperture shifts name the limiting axis instead of recentering',()=>{
  const s=example();s.lens.shiftMm=[[-6,6],[-1,1]];
  const q=SHIFT.solve(s);
  assert.equal(q.state,'blocked');assert.equal(q.chosen,null);
  assert.equal(q.stations.street.reason,'safe-frame-or-shift');
  assert.equal(q.stations.street.axis,'vertical');
  assert.deepEqual(q.stations.street.witness,{from:'horizon-min',to:'shift-max-1'});
  assert.throws(()=>SHIFT.view(q),/original feasible/);
});

test('rectangle and corner constraints agree with an independent focal sweep across varied shifted compositions',()=>{
  let rnd=349871962;
  const rand=()=>((rnd=Math.imul(rnd,1664525)+1013904223>>>0)/2**32);
  for(let i=0;i<50;i++){
    const s=windowCase(),[w,h]=s.lens.sensorMm,d=10;
    s.lens.imageCircleMm=2*(16+5*rand());
    const postA={base:[(rand()-.5)*8,d,(rand()-.5)*3],heightM:.4+2*rand(),safe:[.2+.22*rand(),.05+.28*rand(),.6+.3*rand(),.7+.3*rand()]};
    const postB={base:[(rand()-.5)*8,d+5,(rand()-.5)*3],heightM:.4+2*rand(),safe:[.1+.44*rand(),.05+.28*rand(),.62+.3*rand(),.68+.3*rand()]};
    s.subjects={post:postA,second:postB};
    const result=SHIFT.solve(s);
    function feasible(f){
      let lo=[-12,-12],hi=[12,12];
      for(const post of Object.values(s.subjects)){
        const [x,y,z]=post.base,[x1,y1,x2,y2]=post.safe;
        const u=f*x/y,a=-f*(z+post.heightM)/y,b=-f*z/y;
        lo=[Math.max(lo[0],(x1-.5)*w-u),Math.max(lo[1],(y1-.5)*h-a)];
        hi=[Math.min(hi[0],(x2-.5)*w-u),Math.min(hi[1],(y2-.5)*h-b)];
      }
      return lo.every((l,j)=>l<=hi[j]+1e-9)&&Math.hypot(...lo.map((l,j)=>12+Math.max(0,l,-hi[j])))<=s.lens.imageCircleMm/2+1e-9;
    }
    const row=result.stations.only;
    for(let f=6;f<=60;f+=.075){
      const inBand=row.state==='feasible'&&f>=row.focalFeasibleMm[0]&&f<=row.focalFeasibleMm[1];
      assert.equal(feasible(f),inBand,'fixture '+i+' focal '+f);
    }
    if(row.state==='feasible'){
      assert.ok(feasible(row.focalFeasibleMm[0]));
      assert.ok(feasible(row.focalFeasibleMm[1]));
      if(row.focalMm<59.9999)assert.ok(!feasible(row.focalMm+.0001));
    }
  }
});

test('solve snapshots cannot be forged or mutated; invalid shape accessors never run',()=>{
  const x=example(),p=SHIFT.solve(x),s=SHIFT.view(p);
  x.subjects.facade.pos[0]=110;p.chosen='crossed';p.stations.street.focalMm=9;
  s.boxes.facade.min[0]=-50;
  near(SHIFT.view(p).focalMm,25.861275);near(SHIFT.view(p).boxes.facade.min[0],-2);
  assert.throws(()=>SHIFT.view({...p}),/original feasible/);
  assert.throws(()=>SHIFT.view(p,{station:'crossed'}),/not feasible/);
  const bad=example();let invoked=false;
  Object.defineProperty(bad.subjects.facade,'safe',{get(){invoked=true;return [.1,.1,.9,.9];}});
  assert.throws(()=>SHIFT.solve(bad),/own data/);assert.equal(invoked,false);
});

test('public disconnected workflow attaches a real clipped reference and full shifted proxy',async()=>{
  const id='auteur-level-shift-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=fixtureSource.replace('return p;','')+`
      const v=levelShift.view(p);
      const q=levelShift.preview(p,{compareCentered:true,focus:["facade"]});
      return {order:q.order, measured:q.review.frames.map(f=>f.focusRects[0]),
        target:v.subjects.facade.rect,horizon:v.horizonV,optical:v.view.opticalCenter,
        post:v.subjects.doorpost.upright,image:q.review.image,visual:q.visualConfirmed};
    `;
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);assert.equal(q.image,1);
    assert.deepEqual(q.order,['centered reference','shifted solution']);
    near(q.measured[0][1],0);assert.ok(q.measured[0][3]<.69);
    q.measured[1].forEach((v,i)=>near(v,q.target[i],1/144+.002));
    near(q.optical[1],q.horizon);near(q.post[0][0],q.post[1][0]);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64');assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),524);assert.equal(bytes.readUInt32BE(20),165);
    assert.ok(bytes.includes(Buffer.from('AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE')));
  } finally {close();}
});
