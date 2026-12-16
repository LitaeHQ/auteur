import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/motion_keys.mjs';
import {install as installLimb} from '../../mcp/lang/modules/limb_design.mjs';
const a=install({GtaError:Error}).globals.motionKeys,l=installLimb({GtaError:Error}).globals.limb;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function paths(){
  return {timesS:[0,.2,.4,.6,.8,1,1.2],roles:{
    hand:{poses:[[0,0,1],[.2,0,1],[.4,0,1],[.60,0,1],[.8,0,1],[1,0,1],[1.2,0,1]],positionTolM:.015},
    prop:{poses:[[.1,0,1],[.3,0,1],[.5,0,1],[.7,0,1],[.9,0,1],[1.1,0,1],[1.3,0,1]],positionTolM:.015}},
    pairs:{grip:{a:'hand',b:'prop',positionTolM:.003}}};
}
test('reduces common linear actor/prop trajectories and exports true short limb body tracks',()=>{
  const p=a.plan(paths());assert.equal(p.state,'planned');assert.deepEqual(p.keysS,[0,1.2]);assert.equal(p.minimumKeys,2);
  const x=a.track(p,'hand');assert.equal(x.bodyTrackCompatible,true);
  const plan=l.plan({durationS:1.2,bodyTracks:[{id:x.id,keys:x.keys}],limbs:{heel:{lengthsM:[.55,.55],offset:[0,0,0],
    pole:[0,1,0],holds:[{id:'plant',fromS:0,toS:1.2,target:{keys:[[0,[0,0,.2]],[1.2,[1.2,0,.2]]]}}]}}});
  assert.equal(plan.state,'planned');assert.equal(p.runtimeContact,null);
});

test('one relative grip error defeats a shortcut that passes both individual errors',()=>{
  const s={timesS:[0,.5,1],roles:{hand:{poses:[[0,0,0],[.54,0,0],[1,0,0]],positionTolM:.06},
    prop:{poses:[[.2,0,0],[.66,0,0],[1.2,0,0]],positionTolM:.06}}};
  assert.deepEqual(a.plan(s).keysS,[0,1]);
  s.pairs={grip:{a:'hand',b:'prop',positionTolM:.03}};
  const p=a.plan(s);assert.deepEqual(p.keysS,[0,.5,1]);
  const x=a.at(p,.35);near(x.pairs.grip.relativePositionErrorM,0);
  assert.equal(p.error.relativePositionM,0);
});

test('rate guarding preserves a small but rapid time-local change that fits a position envelope',()=>{
  const s={timesS:[0,.1,.2,1],roles:{root:{poses:[[0,0,0],[.14,0,0],[.20,0,0],[1,0,0]],positionTolM:.06}}};
  assert.deepEqual(a.plan(s).keysS,[0,1]);
  s.roles.root.velocityTolMps=.18;
  const p=a.plan(s);assert.deepEqual(p.keysS,[0,.1,.2,1]);near(p.error.rateMps,0);
});

test('pins use real sub-key boundaries and preserve no-slip relative offset across them',()=>{
  const s=paths();s.keepS=[.3];
  s.pins=[{id:'hold',role:'prop',relativeTo:'hand',withinS:[.32,.81],offsetM:[.1,0,0],positionTolM:0,maxSpeedMps:0}];
  const p=a.plan(s);assert.equal(p.state,'planned');
  assert.deepEqual(p.keysS,[0,.3,.32,.81,1.2]);assert.deepEqual(p.pinIds,['hold']);
  near(p.error.pinPositionM,0);near(p.error.pinSpeedMps,0);
});

test('does not smooth source pin failures into a fabricated correctly authored hold',()=>{
  const s=paths();s.roles.prop.poses[2][1]=.04;
  s.pins=[{id:'grip',role:'prop',relativeTo:'hand',withinS:[.3,.7],offsetM:[.1,0,0],positionTolM:.025}];
  let p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'source-pin-position');near(p.pin.atS,.4);
  s.pins[0].positionTolM=.06;s.pins[0].maxSpeedMps=.15;
  p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'source-pin-speed');
});

test('refuses requested key count without silently breaking exact boundaries and exports paged values',()=>{
  const s=paths();s.keepS=[.2,.25,.6,.8,1];s.maxKeys=3;
  const p=a.plan(s);assert.equal(p.state,'needs-more-keys');assert.equal(p.minimumKeys,7);
  const q=a.track(p,'hand',{fromIndex:1,limit:2});assert.deepEqual(q.keys.map(k=>k[0]),[.2,.25]);assert.equal(q.nextIndex,3);
  assert.equal(q.bodyTrackCompatible,false);near(q.keys[1][1][0],.25);
  assert.throws(()=>a.track({...p},'hand'),/original feasible/);
});

test('preserves unwrapped yaw revolutions and relative yaw without modulo aliases',()=>{
  const s={timesS:[0,.25,.5,.75,1],roles:{
    hand:{poses:[0,90,180,270,360].map((y,i)=>[i*.1,0,0,y]),yawTolDeg:2},
    prop:{poses:[10,100,190,280,370].map((y,i)=>[i*.1+.2,0,0,y]),yawTolDeg:20}
  },pairs:{clamp:{a:'hand',b:'prop',yawTolDeg:2}}};
  let p=a.plan(s);assert.equal(p.minimumKeys,2);near(a.at(p,.875).roles.hand.reducedYawDeg,315);
  s.roles.prop.poses[2][3]+=9;
  p=a.plan(s);assert.ok(p.minimumKeys>2);assert.ok(p.error.relativeYawDeg<=2.000001);
});

test('dynamic program matches brute-force minimum retained count across 20 two-role scores',()=>{
  let seed=2989129;
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let n=0;n<20;n++){
    const values=Array.from({length:7},(_,i)=>[i*.2+(rnd()-.5)*.24,i*.16+(rnd()-.5)*.24]);
    const q={timesS:values.map((_,i)=>i/5),roles:{
      h:{poses:values.map(x=>[x[0],0,0]),positionTolM:.09},p:{poses:values.map(x=>[x[1],0,0]),positionTolM:.09}
    },pairs:{rel:{a:'h',b:'p',positionTolM:.1}}};
    let count=7;
    for(let mask=0;mask<32;mask++){
      const rows=[0,...[1,2,3,4,5].filter((_,j)=>mask&(1<<j)),6];
      if(rows.length>=count)continue;
      let okay=true;
      for(let j=1;j<rows.length;j++){
        const a0=rows[j-1],b=rows[j];
        for(let i=a0+1;i<b;i++){
          const u=(i-a0)/(b-a0),[x,y]=values[a0].map((v,k)=>v+u*(values[b][k]-v)-values[i][k]);
          if(Math.abs(x)>.090000001||Math.abs(y)>.090000001||Math.abs(x-y)>.100000001)okay=false;
        }
      }
      if(okay)count=rows.length;
    }
    assert.equal(a.plan(q).minimumKeys,count);
  }
});

test('rejects malformed, unauthorized accessors and implicit yaw pair data',()=>{
  const s=paths();s.pairs.grip.yawTolDeg=1;
  assert.throws(()=>a.plan(s),/compatible roles/);
  const getter=paths();Object.defineProperty(getter,'timesS',{get:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(getter),/invalid field/);
  assert.throws(()=>a.plan(new Proxy(paths(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/export use zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-motion-keys-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-motion-keys-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?motion-keys');
  try{
    const help=await call('help',{goal:'motionKeys.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/motionKeys\.plan/);
    const code='const p=motionKeys.plan('+JSON.stringify(paths())+'); return {p,at:motionKeys.at(p,.75),track:motionKeys.track(p,"hand")};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"minimumKeys":\s*2/);assert.match(s,/"bodyTrackCompatible":\s*true/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
