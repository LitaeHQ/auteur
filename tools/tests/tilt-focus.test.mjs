import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {api,install} from '../../mcp/lang/modules/tilt_focus.mjs';
import {axesFromRotation,toWorld} from '../../mcp/lang/modules/spatial.mjs';

const T=install({GtaError:Error,s:{images:[]}}).globals.tiltFocus;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const vecNear=(a,b,tol)=>a.forEach((v,i)=>near(v,b[i],tol));
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),mul=(a,n)=>a.map(x=>x*n);
const sum=(a,b)=>a.map((x,i)=>x+b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=v=>mul(v,1/Math.hypot(...v));
const spec=()=>({camera:{pos:[0,0,1.2],rotDeg:[0,0,0]},
  plane:[[-1,2.4,0],[1,2.4,0],[0,9,0]],
  lens:{focalMm:45,fNumbers:[2.8,5.6,8],maxTiltDeg:7,baselineFocusM:5},
  subjects:{
    tray:{pos:[0,2.5,0],min:[-.25,-.1,-.018],max:[.25,.25,.018],maxBlurUm:7},
    backdrop:{pos:[0,8,1.15],min:[-.4,-.08,-.06],max:[.4,.08,.08],minBlurUm:18}
  }});

test('inverse lens geometry keeps an extended tray plane sharp while the backdrop stays soft',()=>{
  const p=T.solve(spec()),s=T.probe(p,[[0,2.5,0],[0,6,0],[0,11,0],[0,6,1.2]]);
  assert.equal(p.state,'planned');near(p.tilt.degrees,2.149095626864);near(p.tilt.sensorGapMm,45.0316740351265);
  vecNear(p.plane.normalCamera,[0,0,-1]);near(p.plane.offsetM,1.2);
  assert.equal(p.fNumber,2.8);
  assert.ok(p.checks.tray.tilted.upperUm<7&&p.checks.tray.untilted.lowerUm>115);
  assert.ok(p.checks.backdrop.tilted.lowerUm>80);
  s.points.slice(0,3).forEach(q=>near(q.tilted.upperUm,0));
  assert.ok(s.points[3].tilted.lowerUm>100);
  assert.equal(p.visualConfirmed,null);assert.equal(p.runtimeLens,null);assert.equal(p.executed,false);
});

test('solves compound left/right and up/down inclination in an arbitrary rotated camera coordinate frame',()=>{
  const s=spec();s.camera={pos:[-12,7,9],rotDeg:[9,17,75]};
  const f={pos:s.camera.pos,...axesFromRotation(s.camera.rotDeg)}, onPlane=(x,y)=>toWorld(f,[x,y,.2*x-.025*y-1.1]);
  s.plane=[[0,3],[-.7,4],[1,9]].map(([x,y])=>onPlane(x,y));
  s.subjects={small:{point:onPlane(.4,5),maxBlurUm:1}};
  const p=T.solve(s),other=T.solve({...s,plane:[...s.plane].reverse()});
  assert.equal(p.state,'planned');
  assert.ok(p.tilt.lensNormalCamera[0]>0&&p.tilt.lensNormalCamera[2]<0);
  vecNear(p.tilt.lensNormalCamera,other.tilt.lensNormalCamera);
  const pts=Array.from({length:16},(_,i)=>onPlane(-1+.13*i,3+.3*i));
  T.probe(p,pts).points.forEach(q=>near(q.tilted.upperUm,0,1e-7));
});

test('independent traced aperture circumference obeys analytic blur bounds on tilted points',()=>{
  const s=spec(),p=T.solve(s),n=p.tilt.lensNormalCamera,f=.045,v=p.tilt.sensorGapMm/1000,R=f/(2*p.fNumber),
    r=unit(cross([0,1,0],n)),u=cross(n,r);
  const positions=Array.from({length:32},(_,i)=>[-.5+.03*i,2+.25*i,.2+.73*Math.sin(i/4)]);
  const result=T.probe(p,positions);
  for(const [i,w] of positions.entries()){
    const q=result.points[i].tilted,local=[w[0],w[1],w[2]-1.2],d=dot(n,local),I=mul(local,-f/(d-f));
    const footprint=Array.from({length:160},(_,k)=>{
      const theta=Math.PI*k/80,a=sum(mul(r,R*Math.cos(theta)),mul(u,R*Math.sin(theta)));
      const t=(-v-a[1])/(I[1]-a[1]);return [a[0]+t*(I[0]-a[0]),a[2]+t*(I[2]-a[2])];
    });
    let diameter=0;
    for(let i=0;i<footprint.length;i++)for(let j=0;j<i;j++)
      diameter=Math.max(diameter,1e6*Math.hypot(footprint[i][0]-footprint[j][0],footprint[i][1]-footprint[j][1]));
    assert.equal(q.state,'bounded');assert.ok(diameter>=q.lowerUm-1e-7&&diameter<=q.upperUm+1e-7);
  }
});

test('f-number alternatives retain separate fail, pass and unresolved guarantees',()=>{
  const s=spec();s.subjects.tray.maxBlurUm=3;
  const p=T.solve(s);
  assert.equal(p.state,'planned');assert.equal(p.fNumber,5.6);
  assert.deepEqual(p.apertures.map(x=>x.state),['fails','passes','passes']);
  s.subjects.backdrop.minBlurUm=80;
  assert.equal(T.solve(s).state,'blocked');
  const q=spec();q.lens.fNumbers=[2.8];q.subjects.tray.maxBlurUm=4.57;
  const uncertain=T.solve(q);
  assert.equal(uncertain.state,'unresolved');assert.equal(uncertain.reason,'no-verified-aperture');
  assert.equal(uncertain.apertures[0].witness,'tray');
});

test('a volume crossing the plane cannot be guaranteed defocused even if all corners are soft',()=>{
  const s=spec(),q=s.subjects.backdrop;
  q.pos[2]=0;q.min[2]=-1;q.max[2]=1;q.minBlurUm=25;
  const r=T.solve(s);
  assert.equal(r.state,'blocked');assert.equal(r.apertures[0].witness,'backdrop');
  const p=T.solve(spec());
  near(T.probe(p,[[0,8,0]]).points[0].tilted.upperUm,0);
});

test('plane direction, physical travel and malformed surfaces fail explicitly',()=>{
  let s=spec();s.plane[2]=[0,2.4,0];
  assert.equal(T.solve(s).reason,'degenerate-plane');
  s=spec();s.plane=s.plane.map(p=>[p[0],p[1],1.2]);
  assert.equal(T.solve(s).reason,'plane-through-lens');
  s=spec();s.lens.maxTiltDeg=1;
  assert.equal(T.solve(s).reason,'tilt-travel');
  s=spec();s.lens.sensorGapMm=[45.04,49];
  assert.equal(T.solve(s).reason,'sensor-gap-travel');
  s=spec();s.subjects.backdrop.pos=[0,0,1.2];
  const r=T.solve(s);assert.equal(r.state,'unresolved');
  assert.equal(r.apertures[0].subjectStates.backdrop,'unknown');
  const p=T.solve(spec()),q=T.probe(p,[[0,-2,0],[8,2,0]]);
  assert.equal(q.points[0].tilted.reason,'front-depth');
  assert.equal(q.points[1].tilted.reason,'outside-field');
});

test('untilted baseline agrees with the exact geometric blur for a frontoparallel lens',()=>{
  const s=spec();s.plane=[[-1,5,0],[1,5,0],[0,5,1.8]];
  s.subjects={chart:{point:[0,5,0],maxBlurUm:1}};
  const p=T.solve(s);assert.equal(p.state,'planned');near(p.tilt.degrees,0);assert.equal(p.tilt.towardRightUpDeg,null);
  const [a,b]=T.probe(p,[[1,4,0],[0,6,1.2]]).points;
  assert.deepEqual(a.tilted,a.untilted);assert.deepEqual(b.tilted,b.untilted);
  const v=.045*5/(5-.045),pred=1e6*(.045/p.fNumber)*Math.abs(1-v*(4-.045)/(.045*4));
  near(a.tilted.upperUm,pred);near(a.tilted.lowerUm,pred);
  p.tilt.degrees=99;
  assert.throws(()=>T.probe({...p},[[0,4,0]]),/original feasible/);
  near(T.probe(p,[[1,4,0]]).points[0].tilted.upperUm,pred);
  let ran=false;
  Object.defineProperty(s.subjects.chart,'point',{get(){ran=true;return [0,5,0];}});
  assert.throws(()=>T.solve(s),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow attaches decoded optical slice with horizontal vs vertical focus regions',async()=>{
  const id='auteur-tilt-focus-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='tiltFocus.slice').example.replace('return tiltFocus.slice','const q=tiltFocus.slice')+`;
      return {order:q.order,counts:q.samples,palette:q.palette,image:q.image,tilt:p.tilt.degrees,visual:q.visualConfirmed};
    `;
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);assert.equal(q.image,1);near(q.tilt,2.149,.001);
    assert.deepEqual(q.order,['untilted','tilted']);assert.ok(q.counts[1].sharp>q.counts[0].sharp*2);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64'),W=bytes.readUInt32BE(16),H=bytes.readUInt32BE(20);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(W,324);assert.equal(H,96);
    assert.ok(bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    let i=8;const idat=[];
    while(i<bytes.length){
      const size=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
      if(type==='IDAT')idat.push(bytes.subarray(i+8,i+8+size));i+=12+size;
    }
    const raw=inflateSync(Buffer.concat(idat)),pixel=(k,y,z)=>{
      const X=Math.floor((y-1)/14*160)+k*164,Y=Math.floor((.6-z)/2.2*96),ind=Y*(W*3+1)+1+X*3;
      return [...raw.subarray(ind,ind+3)];
    };
    assert.deepEqual(pixel(1,3,-1.2),q.palette.sharp);assert.deepEqual(pixel(1,12,-1.2),q.palette.sharp);
    assert.deepEqual(pixel(0,3,-1.2),q.palette.soft);assert.deepEqual(pixel(0,12,-1.2),q.palette.soft);
    assert.deepEqual(pixel(0,5,0),q.palette.sharp);assert.deepEqual(pixel(1,5,0),q.palette.soft);
  } finally {close();}
});
