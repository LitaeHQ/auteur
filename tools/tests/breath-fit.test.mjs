import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/breath_fit.mjs';

const BREATH=install({GtaError:Error}).globals.breathFit;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const vecNear=(a,b,tol)=>a.forEach((v,i)=>near(v,b[i],tol));
const screen=(marks,scale,shift)=>Object.fromEntries(Object.entries(marks).map(([k,p])=>
  [k,p.map((x,i)=>shift[i]+scale*(x-.5))]));
function chart(){
  const marks={a:[.2,.23],b:[.76,.21],c:[.22,.71],d:[.72,.69],e:[.46,.33],f:[.54,.74]};
  return {raster:[1920,1080],marks,holdout:['e','f'],tolerancePx:1,knots:[
    {focusM:8,observed:screen(marks,.94,[.48,.52])},{focusM:2,observed:screen(marks,1.14,[.55,.47])}
  ],checks:[{focusM:3.2,observed:screen(marks,1.04,[.515,.495])}]};
}
const rack=()=>({keys:[{atS:0,focusM:8},{atS:2,focusM:2}],
  camera:{pos:[0,-6,1.1],rotDeg:[0,0,0],fov:48}});
const track=()=>BREATH.calibrate(chart());

test('independent held-out marks and an unseen intermediate focus recover breathing and center wobble',()=>{
  const m=track();assert.equal(m.state,'calibrated');
  vecNear(m.knots.map(x=>x.scale),[.94,1.14]);
  vecNear(m.knots[0].center,[.48,.52]);vecNear(m.knots[1].center,[.55,.47]);
  assert.ok(m.maxErrorPx<1e-9);assert.equal(m.segments[0].state,'checked-at-probes');
  assert.deepEqual(m.segments[0].checkedAtM,[3.2]);assert.equal(m.visualConfirmed,null);
  for(const [which,reason] of [['a','fit-residual'],['e','withheld-mark-residual']]){
    const c=chart();c.knots[0].observed[which][0]+=.025;
    const r=BREATH.calibrate(c);
    assert.equal(r.state,'blocked');assert.equal(r.reason,reason);
    if(which==='e')near(r.knots[0].scale,.94);
  }
  const b=chart();b.checks[0].observed=screen(b.marks,1.08,[.52,.47]);
  const v=BREATH.calibrate(b);assert.equal(v.state,'blocked');assert.equal(v.reason,'interpolation-residual');
  assert.throws(()=>BREATH.plan(v,rack()),/original calibrated/);
});

test('rejects collinear chart and detects a calibrated knot used as fake held-out focus',()=>{
  const b=chart();
  Object.keys(b.marks).forEach((k,i)=>b.marks[k]=[.2+.08*i,.2+.08*i]);
  assert.equal(BREATH.calibrate(b).reason,'degenerate-training-chart');
  const c=chart();c.checks[0].focusM=2;
  assert.throws(()=>BREATH.calibrate(c),/strictly inside/);
});

test('rack refuses extrapolation and unprobed spans, while static known knots remain useful',()=>{
  const c=chart();c.knots.push({focusM:1,observed:screen(c.marks,1.28,[.55,.47])});
  const m=BREATH.calibrate(c),p=rack();
  assert.equal(m.segments[1].state,'not-checked');assert.equal(BREATH.plan(m,p).state,'planned');
  p.keys[1].focusM=1.5;
  let r=BREATH.plan(m,p);assert.equal(r.reason,'unwitnessed-sweep');assert.deepEqual(r.missing,[[2,1]]);
  p.keys[0].focusM=1.5;
  assert.equal(BREATH.plan(m,p).reason,'unwitnessed-sweep');
  p.keys[0].focusM=1;p.keys[1].focusM=1;
  assert.equal(BREATH.plan(m,p).state,'planned');
  p.keys[1].focusM=.75;assert.equal(BREATH.plan(m,p).reason,'focus-range');
});

test('selected common gate and two-way pixel mapping hold continuously, including a rack reversal',()=>{
  const m=track(),setup=rack();setup.keys.push({atS:4,focusM:5});
  const p=BREATH.plan(m,setup);assert.equal(p.state,'planned');near(p.gateArea,.7651986461171325);
  const corners=[[0,0],[1,1],[.3,.7]];
  for(let i=0;i<=400;i++){
    const t=i/100,f=BREATH.frame(p,t),u=t<=2?t/2:(t-2)/2,
      d=t<=2?1/8+u*(1/2-1/8):1/2+u*(1/5-1/2),interp=(d-1/8)/(1/2-1/8);
    near(f.focusM,1/d);near(f.scale,.94+.2*interp);
    vecNear(f.rawCenter,[.48+.07*interp,.52-.05*interp]);
    const raw=BREATH.map(p,t,corners).points;assert.ok(raw.every(x=>x.inside));
    vecNear(raw[0].uv,f.rawSourceRect.slice(0,2));vecNear(raw[1].uv,f.rawSourceRect.slice(2));
    raw.forEach(o=>o.uv.forEach((x,j)=>assert.ok(x>=p.rawGuardPx/chart().raster[j]-1e-9&&x<=1-p.rawGuardPx/chart().raster[j]+1e-9)));
    const back=BREATH.map(p,t,raw.map(x=>x.uv),{direction:'raw-to-output'});
    back.points.forEach((v,i)=>{assert.ok(v.inside);vecNear(v.uv,corners[i]);});
    near(f.stableView.fov,BREATH.frame(p,0).stableView.fov);
  }
  assert.equal(BREATH.map(p,1,[[0,0]],{direction:'raw-to-output'}).points[0].inside,false);
  assert.throws(()=>BREATH.frame(p,4.01),/outside/);
});

test('an intermediate optical knot can shrink gate even when both endpoint fields fit',()=>{
  const c=chart();
  c.knots[0].observed=screen(c.marks,1,[.5,.5]);c.knots[1].observed=screen(c.marks,1,[.5,.5]);
  c.knots.push({focusM:3.2,observed:screen(c.marks,1.32,[.56,.5])});
  c.checks=[
    {focusM:1/(.5/8+.5/3.2),observed:screen(c.marks,1.16,[.53,.5])},
    {focusM:1/(.5/3.2+.5/2),observed:screen(c.marks,1.16,[.53,.5])}
  ];
  const m=BREATH.calibrate(c);assert.equal(m.state,'calibrated');
  const p=BREATH.plan(m,{...rack(),guardPx:0});
  assert.equal(p.state,'planned');near(p.gateArea,1/(1.32**2));
  near(BREATH.frame(p,1).rawSourceRect[2],1);near(BREATH.frame(p,1).rawSourceRect[3],1);
  assert.equal(BREATH.plan(m,{...rack(),minGateArea:.6}).reason,'insufficient-gate-area');
});

test('maximum portrait output gate honors anchor and modeled reference rays',()=>{
  const meta=track(),p=BREATH.plan(meta,{...rack(),outputAspect:9/16,anchor:[.83,.5]});
  assert.equal(p.state,'planned');
  const x=p.gate[2]-p.gate[0],y=p.gate[3]-p.gate[1],f=BREATH.frame(p,1);
  near(x/y*p.referenceAspect,9/16);near(y,p.common[3]-p.common[1]);
  near(p.gate[2],p.common[2]);
  const v=Math.tan(f.stableView.fov*Math.PI/360),r=Math.tan(rack().camera.fov*Math.PI/360);
  near(v,r*y);assert.equal(f.playblastRepresentable,false);
  assert.throws(()=>BREATH.preview(p,{boxes:{}}),/equal reference/);
});

test('copied or edited summaries cannot forge calibration and unsafe data getters are not invoked',()=>{
  const m=track(),p=BREATH.plan(m,rack()),ref=BREATH.frame(p,1);
  m.knots[0].scale=2.2;p.gate[0]=.5;
  assert.deepEqual(BREATH.frame(p,1),ref);
  assert.throws(()=>BREATH.plan({...m},rack()),/original calibrated/);
  assert.throws(()=>BREATH.frame({...p},1),/original planned/);
  const c=chart();let ran=false;
  Object.defineProperty(c.knots[0].observed,'e',{get(){ran=true;return [.46,.33];}});
  assert.throws(()=>BREATH.calibrate(c),/own data/);assert.equal(ran,false);
});

test('public disconnected workflow pictures breathing vs a genuinely stable proxy',async()=>{
  const id='auteur-breath-fit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='breathFit.preview').example.replace('return breathFit.preview','const q=breathFit.preview')+`;
      return {order:q.order, measured:q.review.frames.map(f=>f.focusRects[0]),
        image:q.review.image,area:p.gateArea,visual:q.visualConfirmed};
    `;
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);assert.equal(q.image,1);
    assert.deepEqual(q.order,['raw opening','stable opening','raw ending','stable ending']);
    const [a,b,c,d]=q.measured;
    assert.ok((c[3]-c[1])/(a[3]-a[1])>1.17);
    assert.ok((c[0]+c[2])/2-(a[0]+a[2])/2>.06);
    assert.deepEqual(b,d);near(q.area,.765,.001);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64');assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),524);assert.equal(bytes.readUInt32BE(20),326);
    assert.ok(bytes.includes(Buffer.from('AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE')));
  } finally {close();}
});
