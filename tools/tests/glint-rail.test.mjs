import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/glint_rail.mjs';

const G=install({GtaError:Error}).globals.glintRail,rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const v=(pos,mode,angle,opts={})=>({view:'shot',pos,normal:[0,-1,0],mode,angleDeg:angle,...opts});
const spec=()=>({views:{shot:{eye:[0,-5,2]}},patches:{hero:v([0,0,2],'inside',19)},
  rails:{front:{from:[-5,-4,2],to:[5,-4,2]}},radiusM:.3});
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),N=v=>Math.hypot(...v),unit=v=>v.map(x=>x/N(v));
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);

test('finite hero volume has a closed-form cone intersection across a level rail',()=>{
  const p=G.plan(spec()),theta=19*rad,x=(4*Math.sin(theta)-.3)/Math.cos(theta),r=p.rails[0].allowed[0];
  assert.equal(p.state,'planned');near(p.choice.t,.5);near(p.choice.reserveM,x);
  near(r.t[0],(5-x)/10);near(r.t[1],(5+x)/10);
  assert.ok(r.safeTppb[0]/1e9>r.t[0]&&r.safeTppb[1]/1e9<r.t[1]);
  assert.equal(G.at(p,'front',r.t[1]+.002).withinGoals,false);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('a point-valid control becomes contaminated by the finite emitter footprint',()=>{
  const s=spec();s.patches.control=v([.42,0,2],'outside',8);
  const a=G.plan({...s,radiusM:0}),b=G.plan(s),base=G.at(a,'front',.5),spill=G.at(b,'front',.5);
  assert.equal(base.withinGoals,true);assert.equal(spill.withinGoals,false);
  assert.ok(spill.patches.control.departureDeg>8&&spill.patches.control.angularRangeDeg[0]<8);
  assert.equal(b.choice.witness.edge,'cone');assert.ok(b.choice.center[0]<-.5);
  assert.equal(G.plan({...s,reserveM:.6}).reason,'adjustment-reserve');
});

test('a near-distance guard splits a continuous rail instead of erasing either interval',()=>{
  const s=spec();s.patches.hero=v([0,0,2],'outside',10,{rangeM:[2,15]});
  s.rails.front={from:[-5,-1,2],to:[5,-1,2]};
  const p=G.plan(s),r=p.rails[0].allowed,x=Math.sqrt(2.3**2-1);
  assert.equal(r.length,2);
  assert.deepEqual(G.intervals(p,'front').allowed,r);
  near(r[0].t[1],(5-x)/10);near(r[1].t[0],(5+x)/10);
  assert.equal(G.at(p,'front',.5).withinGoals,false);
  assert.equal(p.state,'planned');
});

test('far-off-axis control can be outside by apex distance; facing still applies separately',()=>{
  const s=spec();s.views.shot.eye=[-5,-.5,2];
  s.patches.hero=v([0,0,2],'outside',14);
  s.rails.front={from:[-6,-1,2],to:[-4,-1,2]};
  const p=G.plan(s),r=G.at(p,'front',.5).patches.hero;
  assert.equal(p.state,'planned');assert.ok(r.departureDeg>104);
  near(r.coneMarginM,Math.sqrt(26)-.3);
  s.rails.front={from:[-5,1,2],to:[-3,1,2]};
  const b=G.plan(s);
  assert.equal(b.state,'blocked');assert.equal(b.reason,'no-eligible-rail');
  assert.equal(G.at(b,'front',.5).witness.edge,'facing');
});

test('incompatible goals and a positive adjustment reserve each fail without fabricating a mark',()=>{
  const s=spec();s.patches.control=v([0,0,2],'outside',s.patches.hero.angleDeg);
  const p=G.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.choice,undefined);
  assert.equal(G.at(p,'front',.5).withinGoals,false);
  assert.equal(G.plan({...spec(),reserveM:10}).reason,'adjustment-reserve');
});

test('dense independent angular support checks agree with reported intervals across rotated layouts',()=>{
  let rng=94755;
  const rand=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
  const rnd=(a,b)=>a+(b-a)*rand();
  const rotate=(v,yaw)=>[v[0]*Math.cos(yaw)-v[1]*Math.sin(yaw),v[0]*Math.sin(yaw)+v[1]*Math.cos(yaw),v[2]];
  let accepted=0,blocked=0;
  for(let trial=0;trial<20;trial++){
    const s=spec(),a=rnd(-2,2),normal=rotate([0,-1,0],a),position=[rnd(-5,5),rnd(-5,5),rnd(-5,5)];
    const world=p=>rotate(p,a).map((w,i)=>w+position[i]);
    s.views.shot.eye=world([rnd(-.3,.3),-5,2]);
    s.patches={hero:v(world([0,0,2]),'inside',rnd(10,55),{normal,rangeM:[rnd(.2,2.1),rnd(4.5,9)]}),
      control:v(world([rnd(.3,2),rnd(-.3,.3),1.9]),'outside',rnd(4,22),{normal})};
    s.rails.front={from:world([-7,-rnd(1.7,5),2]),to:world([6,-rnd(2,7),2])};
    s.radiusM=rnd(.03,.5);
    const p=G.plan(s),arc=p.rails[0].allowed;
    for(let i=0;i<721;i++){
      const t=i/720,c=mix(s.rails.front.from,s.rails.front.to,t);
      const pass=Object.values(s.patches).every(patch=>{
        const eye=unit(sub(s.views.shot.eye,patch.pos)),mirror=sub(normal.map(v=>2*v*dot(normal,eye)),eye),
          v=sub(c,patch.pos),d=N(v),r=s.radiusM,half=Math.asin(r/d)/rad;
        const theta=Math.acos(Math.max(-1,Math.min(1,dot(unit(v),mirror))))/rad;
        const [lo,hi]=patch.rangeM??[.05,500];
        return dot(normal,v)>=r&&d-r>=lo&&d+r<=hi&&
          (patch.mode==='inside'?theta+half<=patch.angleDeg:theta-half>=patch.angleDeg);
      });
      assert.equal(arc.some(a=>t>=a.t[0]&&t<=a.t[1]),pass,'trial '+trial+', '+t);
      if(pass)accepted++;else blocked++;
    }
  }
  assert.ok(accepted>1500&&blocked>1500);
});

test('model stays scoped to original rail and safe JSON-like geometry',()=>{
  const s=spec(),p=G.plan(s),q=G.at(p,'front',.5);
  s.rails.front.from[0]=100;p.rails[0].allowed[0].t[0]=1;
  assert.deepEqual(G.at(p,'front',.5),q);
  assert.throws(()=>G.at({...p},'front',.5),/original/);
  const malformed=spec();malformed.patches.hero.normal=[0,1,0];
  assert.throws(()=>G.plan(malformed),/face must face/);
  let ran=false;
  const trap=spec();Object.defineProperty(trap.patches.hero,'normal',{get(){ran=true;return [0,-1,0];}});
  assert.throws(()=>G.plan(trap),/data fields/);assert.equal(ran,false);
});

test('real disconnected MCP selects and verifies a reusable synthetic highlight rail',async()=>{
  const n='auteur-glint-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    let c=api.find(x=>x.name==='glintRail.plan').example.replace('return p','').replace('pos:[0,0,2]','pos:set.marks.hero.pos');
    c=`
      const set=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{fixture:{label:"mock sign",source:"placeholder",box:{min:[-.1,-.05,-.3],max:[.1,.05,.3]}}},
        props:{hero:{asset:"fixture",anchor:"stage",offset:[0,0,2]}}});
    `+c+`
      const spill=glintRail.at(p,"front",.5);
      const mark=glintRail.at(p,p.choice.id,p.choice.t);
      return {state:p.state,glint:mark.patches.hero.angularRangeDeg,
        reserve:p.choice.reserveM,center:mark.center,control:mark.patches.control.angularRangeDeg,
        spill:spill.witness,wire:glintRail.intervals(p,"front").allowed[0].safeTppb,live:p.visualConfirmed};
    `;
    const r=await call('run',{code:c}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.state,'planned');assert.equal(q.live,null);
    assert.ok(q.reserve>.45&&q.center[0]<-.5);
    assert.ok(q.glint[1]<19&&q.control[0]>8);
    assert.equal(q.spill.patch,'control');assert.ok(q.spill.marginM<0);
    assert.ok(q.wire[0]<q.wire[1]);
  } finally {close();}
});
