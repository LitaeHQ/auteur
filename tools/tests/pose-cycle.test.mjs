import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/pose_cycle.mjs';

const {poseCycle:{fit,place,at}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}})).globals;
const near=(x,y,t=.001)=>assert.ok(Math.abs(x-y)<t,x+' differs from '+y);
function traces(p=2000,size=62,step=100,f=pose,base=0) {
  return Array.from({length:size},(_,i)=>{
    const t=i*step,g=f(t,p);
    return {startMs:base+t,endMs:base+t+4,poses:g};
  });
}
function pose(t,p) {
  const phase=t/p,a=phase*2*Math.PI;
  return {lantern:{pos:[Math.cos(a),Math.sin(a),1],rotDeg:[0,0,(360*phase)%360]}};
}
const one=(extras={})=>({frames:traces(),periodsMs:[1900,2000,2100],roles:['lantern'],holdoutStart:41,...extras});
const origin={origin:[0,0,0]};
const f=(r,p)=>r.alternatives.find(x=>x.periodMs===p);

test('recover the right period and full unwrapped yaw winding, then close pose and velocity after a stage transfer',()=>{
  const r=fit(one());
  assert.equal(r.state,'fitted');
  assert.equal(r.summary.periodMs,2000);
  assert.deepEqual(r.score.winding,[1]);
  assert.equal(r.alternatives[0].reason,'observed-seam-does-not-close');
  assert.equal(r.alternatives[2].reason,'insufficient-repeated-span');
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.executed,false);
  const x=place(JSON.parse(JSON.stringify(r.score)),{anchor:{origin:[10,9,0],headingDeg:90},timeScale:2,repeats:4});
  assert.equal(x.state,'modeled');
  assert.equal(x.periodMs,4000);
  assert.equal(x.durationMs,16000);
  assert.deepEqual(x.seam,{positionM:0,yawDeg:0,velocityMps:0,yawRateDegPerS:0});
  assert.deepEqual(at(x,0).poses.lantern,{pos:[10,10,1],rotDeg:[0,0,90]});
  assert.deepEqual(at(x,4000).poses,at(x,8000).poses);
  assert.deepEqual(at(x,0).rates,at(x,16000).rates);
  assert.equal(at(x,4000).loop,1);
  assert.equal(at(x,4000).phase,0);
  assert.equal(at(x,4000).rates.lantern.yawDegPerS,90);
});

test('recorded curve pairs preserve measured phase across source and target anchor, not recorded world marks',()=>{
  function p(t,period) {
    const a=pose(t,period).lantern;
    return {lantern:{pos:[20-a.pos[1],5+a.pos[0],a.pos[2]+2],rotDeg:[0,0,a.rotDeg[2]+90]},
      stand:{pos:[18,5,3],rotDeg:[0,0,90]}};
  }
  const r=fit(one({frames:traces(2000,62,100,p,11260),anchor:{origin:[20,5,2],headingDeg:90},
    roles:['lantern','stand']}));
  assert.equal(r.state,'fitted');
  assert.deepEqual(r.score.winding,[1,0]);
  const x=place(r.score,{anchor:{origin:[-4,-3,1],headingDeg:-90}});
  assert.deepEqual(at(x,0).poses,{lantern:{pos:[-4,-4,2],rotDeg:[0,0,-90]},stand:{pos:[-2,-3,2],rotDeg:[0,0,-90]}});
  const mid=at(x,500);
  assert.deepEqual(mid.poses.lantern,{pos:[-3,-3,2],rotDeg:[0,0,0]});
});

test('after training matches, later dephasing withholds an otherwise perfect-looking cycle',()=>{
  const frames=traces();
  frames[50].poses.lantern.pos[0]+=.3;
  const r=fit(one({frames,periodsMs:[2000]}));
  assert.equal(r.state,'blocked');
  assert.equal(r.score,undefined);
  assert.equal(f(r,2000).reason,'holdout-pose-or-secant-disagrees');
  assert.equal(f(r,2000).firstMismatch.row,50);
  assert.equal(f(r,2000).firstMismatch.measure,'positionM');
});

test('small heldout positions can still disprove sampled rate continuity',()=>{
  const frames=traces();
  frames[50].poses.lantern.pos[0]+=.04;
  // Baseline cubics approximate the source circle inside this secant bound;
  // a 4 cm departure is below the pose limit but too abrupt over 100 ms.
  const r=fit(one({frames,periodsMs:[2000],limits:{speedDeltaMps:.25}}));
  assert.equal(r.state,'blocked');
  assert.equal(f(r,2000).reason,'holdout-pose-or-secant-disagrees');
  assert.equal(f(r,2000).firstMismatch.measure,'speedDeltaMps');
  assert.ok(f(r,2000).holdout.positionM<.08);
});

test('a same-position half-cycle with reversed direction is not a reusable loop',()=>{
  const x=fit(one({frames:traces(2000,62,100,(t,p)=>({
    lantern:{pos:[Math.sin(t*2*Math.PI/p),0,1],rotDeg:[0,0,0]}
  })),periodsMs:[1000,2000]}));
  assert.equal(x.state,'fitted');
  assert.equal(x.summary.periodMs,2000);
  assert.equal(f(x,1000).reason,'fit-pose-or-secant-disagrees');
});

test('prefer a tested fundamental when a complete harmonic is also supported',()=>{
  const frames=traces(1000,63,100);
  const r=fit(one({frames,holdoutStart:41,periodsMs:[1000,2000],phases:16,limits:{speedDeltaMps:1.2}}));
  assert.equal(r.state,'fitted');
  assert.equal(r.summary.periodMs,1000);
  assert.deepEqual(r.summary.harmonicPeriodsMs,[2000]);
  assert.equal(f(r,2000).state,'compatible');
});

test('loose thresholds do not force a choice between different nonharmonic periods',()=>{
  const r=fit(one({frames:traces(2000,70),holdoutStart:44,periodsMs:[1950,2000],limits:{
    positionM:.6,yawDeg:30,speedDeltaMps:3,yawRateDeltaDegPerS:200,periodMergeMs:6
  }}));
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'distinct-compatible-periods');
  assert.equal(r.alternatives.filter(x=>x.state==='compatible').length,2);
  assert.equal(r.score,undefined);
});

test('static, under-sampled, missing, and twisted poses do not make convincing repeated motion',()=>{
  let t=fit(one({frames:traces(2000,62,100,()=>({lantern:{pos:[0,0,1],rotDeg:[0,0,0]}})),periodsMs:[2000]}));
  assert.equal(t.state,'inconclusive');
  assert.equal(f(t,2000).reason,'insufficient-motion');
  t=fit(one({periodsMs:[2000],holdoutStart:55}));
  assert.equal(f(t,2000).reason,'insufficient-repeated-span');
  const p=traces();p[9].poses.lantern.rotDeg[1]=7;
  assert.equal(fit(one({frames:p})).reason,'non-upright-role');
  const q=traces();delete q[19].poses.lantern;
  assert.equal(fit(one({frames:q})).reason,'missing-role-read');
  const z=traces();z[19].endMs+=85;
  assert.equal(fit(one({frames:z})).reason,'wide-read-bracket');
});

test('a later time span is not phase coverage when withheld reads cluster in the cycle',()=>{
  const read=t=>({startMs:t,endMs:t+4,poses:pose(t,1000)});
  const first=Array.from({length:21},(_,i)=>read(i*100));
  const tail=[2100,2150,2200,2500,2550,2800,3100].map(read);
  const x=fit(one({frames:[...first,...tail],periodsMs:[1000],holdoutStart:21}));
  assert.equal(x.state,'inconclusive');
  assert.equal(f(x,1000).reason,'insufficient-phase-coverage');
  assert.equal(f(x,1000).holdoutPhaseGap,.3);
});

test('rate controls cover interior cubic sections and retiming changes only kinematic limits',()=>{
  const r=fit(one());
  const a=place(r.score,{anchor:origin,maxSpeedMps:1.9});
  assert.equal(a.state,'blocked');
  assert.equal(a.reason,'modeled-speed-bound');
  const b=place(r.score,{anchor:origin,timeScale:2,maxSpeedMps:1.9,maxYawRateDegPerS:100});
  assert.equal(b.state,'modeled');
  assert.equal(b.rates.linearBoundMps,+(a.rates.linearBoundMps/2).toFixed(5));
  const later=place(r.score,{anchor:origin,timeScale:1.00607,repeats:4});
  assert.equal(at(later,later.durationMs).loop,4);
  assert.equal(at(later,later.durationMs).phase,0);
  for(let i=0;i<100;i++){
    const p=at(b,i*b.durationMs/100).rates.lantern;
    assert.ok(Math.hypot(...p.velocityMps)<=b.rates.linearBoundMps+1e-5);
    assert.ok(Math.abs(p.yawDegPerS)<=b.rates.yawBoundDegPerS+1e-5);
  }
  const yaw=place(r.score,{anchor:origin,maxYawRateDegPerS:100});
  assert.equal(yaw.reason,'modeled-yaw-rate-bound');
});

test('boundary rates are continuous on a non-uniform authored loop, not merely repeated closing marks',()=>{
  const s={format:'auteur.pose-cycle/1',roles:['prop'],periodMs:1800,winding:[0],knots:[
    [0,0,0,0],[.6,0,.4,30],[1,1,.6,36],[.4,1,.5,20],[0,.8,.4,-20],[-.15,.2,.1,-30]]};
  const r=place(s,{anchor:origin,repeats:2});
  const a=at(r,1799.99), b=at(r,1800.01), e=at(r,1800);
  a.rates.prop.velocityMps.forEach((v,i)=>near(v,b.rates.prop.velocityMps[i],.001));
  assert.ok(Math.hypot(...e.rates.prop.velocityMps)>.3);
  near(a.rates.prop.yawDegPerS,b.rates.prop.yawDegPerS,.03);
  assert.equal(r.seam.velocityMps,0);
});

test('malformed portable branch, forged receipts and callbacks do not execute or acquire authority',()=>{
  const x=fit(one());
  assert.throws(()=>at({...place(x.score,{anchor:origin})},0),/original placed cycle/);
  const s=structuredClone(x.score);s.knots[1][3]=180;
  assert.throws(()=>place(s,{anchor:origin}),/half-turn/);
  let accessed=0;
  const via=one();Object.defineProperty(via.frames[0],'poses',{get(){accessed++;throw Error('not accessible')}});
  assert.throws(()=>fit(via),/plain value/);
  const unknown={valueOf(){accessed++;throw Error('not accessible')}};
  assert.throws(()=>place(x.score,{anchor:origin,timeScale:unknown}),/invalid transfer tempo/);
  assert.throws(()=>place(x.score,{anchor:origin,repeats:unknown}),/invalid transfer tempo/);
  assert.equal(accessed,0);
});

test('real disconnected cycle transport puts a recurring prop into coverage and returns bounded dense score output',async()=>{
  const name='auteur-pose-cycle-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?pose-cycle');
  async function run(code) {
    const result=await call('run',{code});
    const text=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    const help=await call('help',{goal:'poseCycle.fit'});
    assert.match(help.content[0].text,/Test finite candidate periods/);
    const example=await run(api[0].example);
    assert.equal(example.state,'fitted');
    const spec=one({roles:['wheels','basket','drape','lamps'],phases:18,
      frames:traces(2000,62,100,(t,p)=>{
        const roles=['wheels','basket','drape','lamps'];
        return Object.fromEntries(roles.map((id,i)=>{
          const a=pose(t,p).lantern;return [id,{pos:[a.pos[0]+.37*i,a.pos[1]+.28*i,1+.21*i],rotDeg:a.rotDeg}];
        }));
      })});
    const fit=await run('return poseCycle.fit('+JSON.stringify(spec)+')');
    assert.equal(fit.score.knots.length,18);
    assert.equal(fit.score.knots[17].length,16);
    const result=await run(`
      const p=poseCycle.place(${JSON.stringify(fit.score)},{anchor:{origin:[7,3,1],headingDeg:90},repeats:3});
      const p0=poseCycle.at(p,0),p1=poseCycle.at(p,6000);
      const boxes={basket:{min:[-.2,-.2,0],max:[.2,.2,.4]}};
      const cover=coverage.edit({boxes,duration:6,views:[{pos:[7,-7,3],target:[7,3,2],fov:48}],
        beats:[{at:0,roles:["basket"],poses:[p0.poses,poseCycle.at(p,1010).poses,p1.poses]}]});
      return [p.state,cover.state,p0.poses.basket,p1.poses.basket,p1.loop,p1.visualConfirmed];`);
    assert.deepEqual(result,['modeled','planned',result[2],result[2],3,null]);
  } finally { close(); }
});
