import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/finger_wrap.mjs';
const a=install({GtaError:Error}).globals.fingerWrap;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function spec(){
  return {handle:{radiusM:.10,lengthM:.45},digits:{
    index:{axialM:.055,root:[.27,.09],lengthsM:[.09,.08,.05],anglesDeg:[0,20],padM:.016},
    middle:{axialM:0,root:[.275,.07],lengthsM:[.09,.08,.05],anglesDeg:[0,22],padM:.016},
    thumb:{axialM:-.06,root:[-.27,-.09],lengthsM:[.09,.08,.05],anglesDeg:[180,160],padM:.019}},
    opposition:[{a:'index',b:'thumb',minDeg:145}]};
}

test('constructs three links per virtual digit and the announced opposed pad contacts',()=>{
  const s=spec(),p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.choice.index.angleDeg,0);assert.equal(p.choice.thumb.angleDeg,-180);
  const x=a.inspect(p);assert.ok(x.minimumInterDigitGapM>=.006);
  for(const [name,d] of Object.entries(x.digits)){
    const from=s.digits[name];
    const points=[d.root,d.joint1,d.joint2,d.tipPadCentre];
    points.slice(1).forEach((q,i)=>near(dist(q,points[i]),from.lengthsM[i]));
    near(dist(d.tipPadCentre,d.modeledSurfacePoint),from.padM);
    near(Math.hypot(...d.modeledSurfacePoint.slice(0,2)),.1);
    assert.ok(d.cylinderGapM>=-1e-8);
  }
  assert.equal(x.runtimeContact,null);assert.equal(x.graspStability,null);
});

test('rejects segments cutting through the cylinder even when endpoints can be constructed',()=>{
  const s=spec();s.digits.index.root=[-.22,0];s.digits.index.anglesDeg=[0];
  s.digits.index.lengthsM=[.23,.22,.05];s.digits.index.flexDeg=[[0,175],[0,175]];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-safe-local-digit-candidate');
  assert.equal(p.digit,'index');assert.ok(p.rejected['digit-penetrates-cylinder']>0);
});

test('detects colliding adjacent digits after individual fits are proven',()=>{
  const s=spec();s.digits.middle=structuredClone(s.digits.index);
  const p=a.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'no-joint-compatible-wrap');
  assert.ok(p.search.intersections>0);assert.ok(Object.values(p.search.candidates).every(x=>x>0));
});

test('opposition constraints force a different feasible contact sector',()=>{
  const s=spec();s.digits.index.anglesDeg=[20,0];s.digits.thumb.anglesDeg=[180];
  s.opposition[0].minDeg=172;
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.choice.index.angleDeg,0);
  assert.ok(p.search.oppositionFailures>0);
});

test('rejects a fingertip close to the finite handle end despite an acceptable transverse fit',()=>{
  const s=spec();s.digits.index.axialM=.217;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'digit-outside-padded-handle-length');
  assert.equal(p.digit,'index');
});

test('exports contacts in the world frame of a rotated/translated handle',()=>{
  const s=spec();s.handle.origin=[2,-1,.7];s.handle.axis=[0,1,0];s.handle.right=[0,0,1];
  const p=a.plan(s);assert.equal(p.state,'planned');
  const x=a.inspect(p);
  assert.deepEqual(x.handle.axis,[0,1,0]);
  assert.deepEqual(x.digits.index.modeledSurfacePoint,[2,-.945,.8]);
  assert.deepEqual(x.digits.index.tipPadCentre,[2,-.945,.816]);
});

test('a search cutoff is not a physical or geometric impossibility',()=>{
  const s=spec();s.budget=1;
  const p=a.plan(s);assert.equal(p.state,'inconclusive');assert.equal(p.reason,'search-budget');
});

test('rejects forged receipts, nonorthogonal handles and untrusted data',()=>{
  const p=a.plan(spec());assert.throws(()=>a.inspect({...p}),/original successful/);
  const s=spec();s.handle.right=[0,0,1];assert.throws(()=>a.plan(s),/axis/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/inspect exercise finger opposition without game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-finger-wrap-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-finger-wrap-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?finger-wrap');
  try{
    const help=await call('help',{goal:'fingerWrap.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/fingerWrap\.plan/);
    const code='const p=fingerWrap.plan('+JSON.stringify(spec())+'); return {p,at:fingerWrap.inspect(p)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"thumb"/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
