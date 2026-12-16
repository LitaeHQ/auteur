import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/face_rig.mjs';
const a=install({GtaError:Error}).globals.faceRig;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function reaction(){
  return {durationS:2,markers:{anchor:[0,0,0],upper:[0,0,0],lower:[0,0,-1],corner:[14,0,-2]},
    controls:{smile:{deltas:{corner:[0,0,5],lower:[0,0,-1.5]}},seal:{deltas:{lower:[0,0,3.2]}}},
    features:{cornerLift:{a:'corner',b:'anchor',axis:[0,0,1]},lipGap:{a:'upper',b:'lower',axis:[0,0,1]}},
    targets:[{id:'react',withinS:[.65,1.35],bands:{cornerLift:[1,1.8],lipGap:[0,.12]}}]};
}
function easy(){
  return {durationS:2,markers:{a:[0,0,0],b:[0,0,0]},controls:{x:{deltas:{a:[1,0,0]}},y:{deltas:{a:[0,1,0]}}},
    features:{xx:{a:'a',b:'b',axis:[1,0,0]},yy:{a:'a',b:'b',axis:[0,.2,0]}},
    targets:[{id:'cue',withinS:[.6,1.4],bands:{xx:[.6,.8],yy:[.6,.8]}}]};
}
function atTimes(p,ts){return ts.map(t=>a.at(p,t));}

test('joint controls hold a reaction and cancel mouth cross-talk throughout the interval',()=>{
  const p=a.plan(reaction());assert.equal(p.state,'planned');assert.deepEqual(p.keysS,[0,.65,1.35,2]);
  const s=a.at(p,1);near(s.weights.smile,.6);near(s.weights.seal,.55625);near(s.featuresMm.cornerLift,1);near(s.featuresMm.lipGap,.12);
  near(s.markersMm.lower[2],-.12);assert.equal(p.executed,false);assert.equal(p.visualConfirmed,null);assert.equal(p.rigBound,null);
  for(const s of atTimes(p,[.65,.701,.89,1,1.125,1.34,1.35])){
    assert.ok(s.featuresMm.lipGap>=-1e-7&&s.featuresMm.lipGap<=.1200001);
    assert.ok(s.featuresMm.cornerLift>=.9999999&&s.featuresMm.cornerLift<=1.8000001);
  }
  assert.deepEqual(a.at(p,0).weights,{seal:0,smile:0});assert.deepEqual(a.at(p,2).weights,{seal:0,smile:0});
  near(p.integratedControlCost,(.6+.55625)*1.35);
});

test('same-clock overlap both caps the lip gap and preserves an authored corner cue',()=>{
  const b=reaction();
  b.targets=[{id:'expression',withinS:[.4,1.4],bands:{cornerLift:[1,1.75]}},
    {id:'protectedMouth',withinS:[.7,1.6],bands:{lipGap:[0,.08]}}];
  const p=a.plan(b);assert.equal(p.state,'planned');
  assert.deepEqual(a.at(p,.8).targets,['expression','protectedMouth']);
  for(const s of atTimes(p,[.7,.75,1,1.4,1.52,1.6]))assert.ok(s.featuresMm.lipGap<=.0800001);
  assert.ok(a.at(p,1.6).weights.seal>0);
});

test('rejects shared actuator budget even when each feature can be realized separately',()=>{
  const b=easy();b.mixBudget={mask:{controls:['x','y'],maxWeight:1}};
  const p=a.plan(b);assert.equal(p.state,'blocked');assert.equal(p.reason,'joint-numeric-model-infeasible');
  b.mixBudget.mask.maxWeight=1.3;
  const good=a.plan(b);assert.equal(good.state,'planned');
  near(a.at(good,1).weights.x,.6);near(a.at(good,1).weights.y,.6);
});

test('considers future timing and records an unavoidable opposing cue rate failure',()=>{
  const b=easy();b.controls.x.ratePerS=1;
  b.targets=[{id:'small',withinS:[.45,.65],bands:{xx:[0,.2]}},
    {id:'big',withinS:[.8,1.1],bands:{xx:[.45,1]}}];
  assert.equal(a.plan(b).state,'blocked');
  b.controls.x.ratePerS=2;
  const p=a.plan(b);assert.equal(p.state,'planned');
  const track=a.curve(p,{controls:['x']}).keys;
  for(let i=1;i<track.length;i++) {
    const l=track[i-1],r=track[i];
    assert.ok(Math.abs(r.weights.x-l.weights.x)<=(r.atS-l.atS)*2+1e-7);
  }
  near(a.at(p,.65).featuresMm.xx,.15);
  near(a.at(p,.8).featuresMm.xx,.45);
});

test('names an impossible feature independent of the joint solve',()=>{
  const b=reaction();b.targets[0].bands.cornerLift=[4,5];
  const p=a.plan(b);assert.equal(p.state,'blocked');assert.equal(p.reason,'feature-outside-rig-range');
  assert.deepEqual(p.obstruction,{target:'react',feature:'cornerLift',requestedMm:[4,5],independentRangeMm:[-2,3]});assert.equal(p.search.pivots,0);
});

test('picks the lower-cost shape when two controls produce identical projected motion',()=>{
  const b=easy();b.controls={expensive:{deltas:{a:[1,0,0]},cost:4},cheap:{deltas:{a:[1,0,0]},cost:.25}};
  b.targets[0].bands={xx:[.7,.9]};
  const p=a.plan(b);assert.equal(p.state,'planned');near(a.at(p,1).weights.cheap,.7);near(a.at(p,1).weights.expensive,0);
});

test('artist knots create quieter pauses and an exported crop preserves the interpolation',()=>{
  const b=reaction();
  b.knotsS=[.45,1.55];const p=a.plan(b);assert.equal(p.state,'planned');
  assert.deepEqual(p.keysS,[0,.45,.65,1.35,1.55,2]);near(a.at(p,.45).weights.smile,0);near(a.at(p,1.55).weights.smile,0);
  const c=a.curve(p,{fromS:.5,toS:1.55,controls:['seal']});
  assert.equal(c.interpolation,'linear');
  assert.deepEqual(c.keys.map(k=>k.atS),[.5,.65,1.35,1.55]);
  near(c.keys[0].weights.seal,a.at(p,.5).weights.seal);
  assert.deepEqual(Object.keys(c.keys[0].weights),['seal']);assert.equal(c.rigBound,null);
});

test('supports explicit non-neutral opening and exact point marks',()=>{
  const b=easy();b.controls.x.ratePerS=2;b.neutralEnds=false;
  b.targets=[{id:'start',withinS:[0,0],bands:{xx:[.5,.5]}},{id:'hold',withinS:[.234,.234],bands:{xx:[.85,.85]}}];
  const p=a.plan(b);assert.equal(p.state,'planned');near(a.at(p,0).weights.x,.5);near(a.at(p,.234).featuresMm.xx,.85);
  assert.deepEqual(a.at(p,.233).targets,[]);
  b.neutralEnds=true;
  assert.equal(a.plan(b).state,'blocked');
});

test('rejects malformed or forged inputs and returns immutable modeled geometry',()=>{
  const b=reaction(),p=a.plan(b);b.markers.corner[2]=82;p.keysS[0]=.8;
  near(a.at(p,1).markersMm.corner[2],1);
  assert.throws(()=>a.at({...p},1),/original successful/);
  const raw=easy();Object.defineProperty(raw,'targets',{get:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(raw),/invalid field/);
  assert.throws(()=>a.plan(new Proxy(easy(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
  const dup=easy();dup.controls.X={deltas:{b:[1,0,0]}};
  assert.throws(()=>a.plan(dup),/controls size or names/);
  const axis=easy();axis.features.xx.axis=[0,0,0];
  assert.throws(()=>a.plan(axis),/axis too small/);
});

test('solves 24 generated coupled signed rigs with authored feasible witnesses',()=>{
  let seed=2989129;
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const names=['eye','cheek','brow','jaw'], marks=['left','right','upper','lower'];
  for(let specimen=0;specimen<24;specimen++) {
    const mix=marks.map(()=>names.map(()=>Math.round((rnd()-.5)*12)));
    const witness=Array.from({length:3},()=>names.map(()=>.15+rnd()*.45));
    const spec={durationS:2.4,markers:{anchor:[0,0,0],...Object.fromEntries(marks.map(k=>[k,[0,0,0]]))},
      controls:Object.fromEntries(names.map((k,j)=>[k,{ratePerS:2.5,deltas:Object.fromEntries(marks.map((t,i)=>[t,[0,0,mix[i][j]]]))}])),
      features:Object.fromEntries(marks.map(k=>[k,{a:k,b:'anchor',axis:[0,0,1]}])),
      mixBudget:{all:{controls:names,maxWeight:2.41}},targets:witness.map((w,j)=>{
        const t=.6+j*.6;
        return {id:'pose'+j,withinS:[t,t],bands:Object.fromEntries(marks.map((k,i)=>{
          const f=mix[i].reduce((a,c,n)=>a+c*w[n],0);
          return [k,[f-.0002,f+.0002]];
        }))};
      })};
    const p=a.plan(spec);assert.equal(p.state,'planned','coupled specimen '+specimen);
    for(const cue of spec.targets)for(const [k,[lo,hi]] of Object.entries(cue.bands)){
      const measured=a.at(p,cue.withinS[0]).featuresMm[k];
      assert.ok(measured>=lo-1e-6&&measured<=hi+1e-6);
    }
  }
});

test('public MCP help and disconnected run solve a protected expression with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-face-rig-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-face-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?face-rig');
  try{
    const help=await call('help',{goal:'faceRig.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/faceRig\.plan/);
    const code='const p=faceRig.plan('+JSON.stringify(reaction())+'); return {p,frame:faceRig.at(p,1),exported:faceRig.curve(p,{fromS:.5,toS:1.5})};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"lipGap":\s*0\.12/);
    assert.match(s,/"interpolation":\s*"linear"/);assert.match(s,/"visualConfirmed":\s*null/);
  }finally{close();}
});
