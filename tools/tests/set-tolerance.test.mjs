import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/set_tolerance.mjs';
const {setTolerance:t}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  anchors:{deck:{pos:[0,0,0]}},
  assets:{stock:{model:'ceramic',source:'model',box:{min:[-.25,-.2,0],max:[.25,.2,.4]}}},
  props:{left:{asset:'stock',anchor:'deck',offset:[0,0,0]},right:{asset:'stock',anchor:'deck',offset:[.8,0,0]}},
  clearanceM:.1,
});
const supported=()=>({
  anchors:{deck:{pos:[10,20,3],yawDeg:35},center:{from:'deck',offset:[1,-1,.1],yawDeg:10}},
  assets:{
    base:{model:'box',source:'model',box:{min:[-.5,-.5,0],max:[.5,.5,1]}},
    cap:{model:'cowl',source:'model',box:{min:[-.1,-.15,-.05],max:[.2,.15,.4]}},
  },
  props:{
    base:{asset:'base',anchor:'deck',offset:[0,0,0]},
    crown:{asset:'cap',anchor:'deck',offset:[.2,0,0],on:'base',insetM:.05},
    companion:{asset:'cap',anchor:'deck',offset:[3,0,0],yawDeg:19},
  },
  clearanceM:.08,
});

test('common rigid calibration does not count twice against spacing, but two independent ones do',()=>{
  const a=basic(), g={members:['left','right'],translationM:[.5,.6,.35],yawDeg:65};
  const b={anchor:'deck',groups:{carry:g}};
  const p=t.audit(a,b);
  assert.equal(p.state,'certified',JSON.stringify(p));
  approx(p.critical[0].lowerM,.3);
  assert.equal(p.critical[0].sharedGroup,'carry');
  const q=t.probe(a,b,{groups:{carry:{translationM:[-.5,.6,-.35],yawDeg:65}}});
  assert.equal(q.state,'passed',JSON.stringify(q));
  approx(q.critical[0].observedM,.3);
  const x=t.audit(a,{anchor:'deck',groups:{left:{...g,members:['left']},right:{...g,members:['right']}}});
  assert.equal(x.state,'unproven');
  assert.equal(x.critical[0].sharedGroup,undefined);
});

test('directional bounds can certify arbitrarily large modeled jitter perpendicular to a dividing plane',()=>{
  const a=basic(), b={anchor:'deck',roles:{left:{translationM:[0,1.7,0]},right:{translationM:[0,1.7,0]}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'certified',JSON.stringify(p));
  approx(p.critical[0].lowerM,.3);
  const q=t.probe(a,b,{roles:{left:{translationM:[0,1.7,0]},right:{translationM:[0,-1.7,0]}}});
  assert.equal(q.state,'passed');
  assert.ok(q.critical[0].observedM>.3);
});

test('compute a portable downward-safe multiplier and exhibit real interference at the original bounds',()=>{
  const a=basic(), b={anchor:'deck',roles:{left:{translationM:[.2,0,0]},right:{translationM:[.2,0,0]}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'unproven');
  const f=t.fit(a,b);
  assert.equal(f.state,'fitted');
  assert.equal(f.factorPPM,500000);
  approx(f.safeFactor,.5);
  assert.equal(f.certificate,true);
  assert.ok(f.unprovenAbove>=f.safeFactor);
  const q=t.probe(a,b,{roles:{left:{translationM:[.2,0,0]},right:{translationM:[-.2,0,0]}}});
  assert.equal(q.state,'counterexample',JSON.stringify(q));
  approx(q.critical[0].observedM,-.1);
  assert.equal(t.probe(a,b,{}).state,'passed');
});

test('relative support slack and vertical error are checked without snapping a drifting child back to the support',()=>{
  const a=supported(), b={anchor:'deck',roles:{crown:{translationM:[.06,0,.035]}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'unproven',JSON.stringify(p));
  const contact=p.critical.find(x=>x.kind==='supportContact'), edge=p.critical.find(x=>x.kind==='supportInset');
  approx(contact.worstAbsGapM,.035);
  approx(edge.lowerM,.04);
  const extra=t.probe(a,b,{roles:{crown:{translationM:[.06,0,.035]}}});
  assert.equal(extra.state,'counterexample');
  const e=extra.critical.find(x=>x.kind==='supportInset'), c=extra.critical.find(x=>x.kind==='supportContact');
  approx(e.observedM,.04);
  approx(c.observedGapM,.035);
  assert.ok(extra.poses.crown.localPos[2]>1.05);
  assert.equal(extra.failCount,2);
});

test('rigid support stacks cancel common vertical and angular calibration uncertainty',()=>{
  const a=supported(), b={anchor:'deck',groups:{pair:{members:['base','crown','companion'],pivot:'center',
    translationM:[.2,.6,.3],yawDeg:55}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'certified',JSON.stringify(p));
  approx(p.critical.find(x=>x.kind==='supportContact').worstAbsGapM,0);
  approx(p.critical.find(x=>x.kind==='supportInset').lowerM,.1);
  const a0=t.probe(a,b,{groups:{pair:{translationM:[.2,.6,.3],yawDeg:-52}}});
  assert.equal(a0.state,'passed');
  approx(a0.critical.find(x=>x.kind==='supportContact').observedGapM,0);
});

test('off-pivot yaw and scale errors can invalidate a set without changing pivots',()=>{
  const a=basic();
  a.assets.stock.box={min:[-.12,-.1,0],max:[.5,.1,.4]};
  a.props.right.offset[0]=.8;
  a.clearanceM=.0;
  a.keepOut={north:{anchor:'deck',offset:[.35,.35,0],box:{min:[-.12,-.1,0],max:[.12,.1,.5]}}};
  const b={anchor:'deck',roles:{left:{yawDeg:62,scaleFraction:.3}}};
  assert.equal(t.audit(a,b).state,'unproven');
  const rotated=t.probe(a,b,{roles:{left:{yawDeg:47,scaleFraction:.2}}});
  assert.equal(rotated.state,'counterexample',JSON.stringify(rotated));
  assert.deepEqual(rotated.poses.left.localPos,[0,0,0]);
  assert.ok(rotated.critical.some(k=>k.keepOut==='north'&&k.slackM<0));
});

test('either world-fixed or relative anchored reserves stay fixed when scenery calibration moves',()=>{
  const a=basic();a.anchors.deck={pos:[20,40,5],yawDeg:90};
  a.keepOut={
    fixed:{pos:[20,39.5,5],box:{min:[-.2,-.08,0],max:[.2,.08,1]}},
    zone:{anchor:'deck',offset:[1.24,0,0],box:{min:[-.06,-.2,0],max:[.06,.2,1]}},
  };
  const b={anchor:'deck',groups:{carry:{members:['left','right'],translationM:[.42,0,0]}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'unproven',JSON.stringify(p));
  assert.ok(p.critical.some(x=>x.keepOut==='fixed'&&x.slackM<0));
  assert.ok(p.critical.some(x=>x.keepOut==='zone'&&x.slackM<0));
  assert.equal(t.probe(a,b,{groups:{carry:{translationM:[-.42,0,0]}}}).critical[0].keepOut,'fixed');
  assert.equal(t.probe(a,b,{groups:{carry:{translationM:[.42,0,0]}}}).critical[0].keepOut,'zone');
});

test('exact collision freedom does not silently authorize scale beyond setLayout range',()=>{
  const a=basic();
  a.props.right.offset[0]=3;a.props.right.scale=1.98;
  const b={anchor:'deck',roles:{right:{scaleFraction:.09}}};
  const p=t.audit(a,b);
  assert.equal(p.state,'unproven');
  assert.equal(p.scaleIssues[0].prop,'right');
  assert.equal(t.probe(a,b,{roles:{right:{scaleFraction:.09}}}).state,'counterexample');
});

test('all sampled in-budget perturbations agree with a certified robust enclosure',()=>{
  const a=supported(), g={members:['base','crown'],pivot:'center',translationM:[.08,.12,.02],yawDeg:3};
  const bounds={
    base:{translationM:[.002,.003,.001],scaleFraction:.001,yawDeg:.6},
    crown:{translationM:[.003,.002,.001],scaleFraction:.0013,yawDeg:.4},
    companion:{translationM:[.008,.005,.007],scaleFraction:.003,yawDeg:2},
  };
  const b={anchor:'deck',groups:{fixture:g},roles:bounds,contactM:.02};
  const p=t.audit(a,b);
  assert.equal(p.state,'certified',JSON.stringify(p));
  let seed=812287;
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1;};
  for(let i=0;i<140;i++){
    const role=Object.fromEntries(Object.entries(bounds).map(([k,v])=>[k,{
      translationM:v.translationM.map(x=>x*next()),yawDeg:v.yawDeg*next(),scaleFraction:v.scaleFraction*next(),
    }]));
    const ran=t.probe(a,b,{groups:{fixture:{translationM:g.translationM.map(x=>x*next()),yawDeg:g.yawDeg*next()}},roles:role});
    assert.equal(ran.state,'passed',JSON.stringify(ran));
  }
});

test('invalid uncertainty, collateral targets, and a nominally overconstrained brief fail closed',()=>{
  const a=basic(), b={anchor:'deck'};
  assert.throws(()=>t.audit(a,{...b,clearanceM:.03}),/may not be reduced/);
  assert.throws(()=>t.audit(a,{...b,roles:{left:{translationM:[-.03,0,0]}}}),/invalid uncertainty/);
  assert.throws(()=>t.audit(a,{...b,groups:{a:{members:['left']},b:{members:['left']}}}),/multiple calibration groups/);
  assert.throws(()=>t.probe(a,{...b,roles:{left:{yawDeg:2}}},{roles:{left:{yawDeg:2.1}}}),/exceeds/);
  assert.throws(()=>t.probe(a,b,{roles:{right:{yawDeg:1}}}),/unknown independent error role/);
  assert.equal(t.fit(a,{...b,clearanceM:.4}).reason,'nominalBudget');
});

test('real disconnected MCP certifies a repaired budget and produces an actual counterexample only on the supplied probe',{timeout:45_000},async()=>{
  const id='auteur-set-tolerance-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const s='+JSON.stringify(basic())+';const b={anchor:"deck",roles:{left:{translationM:[.2,0,0]},right:{translationM:[.2,0,0]}}};'+
      'const a=setTolerance.audit(s,b);const f=setTolerance.fit(s,b);const q=setTolerance.probe(s,b,{roles:{left:{translationM:[.2,0,0]},right:{translationM:[-.2,0,0]}}});'+
      'return {mode:a.state,ppm:f.factorPPM,fit:f.certificate,counterexample:q.state,gap:q.critical[0].observedM,visual:a.visualConfirmed};'});
    const msg=p.content[0].text;
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'unproven',ppm:500000,fit:true,counterexample:'counterexample',gap:-.1,visual:null});
  }finally{close();}
});
