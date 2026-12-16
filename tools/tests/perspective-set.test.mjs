import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/perspective_set.mjs';
import {install as setLayoutInstall} from '../../mcp/lang/modules/set_layout.mjs';

const context={GtaError:Error};
const {perspectiveSet:p}=install(context).globals;
const {setLayout:s}=setLayoutInstall(context).globals;
const hero={pos:[0,0,1.2],target:[0,1,1.2],fov:48};
const side={pos:[.55,0,1.2],target:[.55,1,1.2],fov:48};
const art=()=>({
  anchors:{deck:{pos:[0,0,1.2]},trim:{from:'deck',offset:[.13,10.04,0],yawDeg:81}},
  assets:{
    facade:{model:'facade_off_pivot',source:'model',box:{min:[-1,-.28,-.04],max:[.7,.28,1.6]}},
    cap:{model:'ceramic_cap',source:'estimate',box:{min:[-.09,-.13,-.04],max:[.12,.09,.26]}},
    extra:{model:'stay_put',source:'model',box:{min:[-.17,-.16,-.02],max:[.2,.15,.65]}},
  },
  props:{
    arch:{asset:'facade',anchor:'deck',offset:[.15,10,0],yawDeg:11},
    lamp:{asset:'cap',anchor:'trim',offset:[.035,0,0],yawDeg:20,scale:1.04,on:'arch',insetM:.06},
    witness:{asset:'extra',anchor:'deck',offset:[2.2,9,0],yawDeg:15},
  },
  clearanceM:.025,
});
const brief=()=>({hero,groups:{facade:{roots:['arch'],ratios:[.5,.65]}},depthM:[4,8],witnesses:{slide:side}});
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const plus=(a,b)=>a.map((x,i)=>x+b[i]);
const fixture={
  anchors:{deck:{pos:[0,0,1.2]}},
  assets:{rear:{model:'rear_flat',source:'model',box:{min:[-1,-.2,0],max:[1,.2,2]}},
    front:{model:'front_flat',source:'model',box:{min:[-.5,-.1,0],max:[.5,.1,1]}}},
  props:{background:{asset:'rear',anchor:'deck',offset:[0,10,0]},foreground:{asset:'front',anchor:'deck',offset:[0,4,0]}},
};

test('compress an off-pivot tower and its scaled topper while independently preserving each hero ray',()=>{
  const input=art(),original=s.plan(input), out=p.plan(input,brief());
  assert.equal(out.state,'planned',JSON.stringify(out));
  assert.deepEqual(out.choice,{facade:.5});
  const now=s.plan(out.spec);
  assert.equal(now.ok,true);
  assert.deepEqual(JSON.parse(JSON.stringify(out.spec.props.witness)),input.props.witness);
  assert.deepEqual(JSON.parse(JSON.stringify(out.spec.anchors)),input.anchors);
  const corners=mark=>{
    const a=mark.headingDeg*Math.PI/180, {min,max}=mark.box;
    return [min[0],max[0]].flatMap(x=>[min[1],max[1]].flatMap(y=>
      [min[2],max[2]].map(z=>plus(mark.pos,[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),z]))));
  };
  for(const name of ['arch','lamp']){
    const a=corners(original.marks[name]),b=corners(now.marks[name]);
    for(const [i,[x,y,z]] of a.entries()){
      const [u,v,w]=b[i];
      approx(u/v,x/y);
      approx((w-1.2)/v,(z-1.2)/y);
      approx(v/y,.5);
    }
    approx(now.marks[name].scale,original.marks[name].scale*.5);
  }
  approx(out.spec.props.lamp.insetM,.03);
  approx(now.marks.arch.pos[2]+now.marks.arch.box.max[2],now.marks.lamp.pos[2]+now.marks.lamp.box.min[2]);
  assert.ok(out.witnesses.slide.maxDriftUV>.01);
  assert.equal(out.hero.state,'measured');
  assert.equal(p.check(input,brief(),JSON.parse(JSON.stringify(out.spec))).state,'checked');
  assert.equal(s.export(out.spec,{anchor:'deck'}).state,'blocked');
  assert.equal(s.export(out.spec,{anchor:'deck',allowEstimates:true}).spec.parts.length,3);
  assert.equal(out.visualConfirmed,null);
});

test('a lifted, yawed stage with a pitched hero camera still matches the independent world homothety',()=>{
  const a=art();
  a.anchors.deck={pos:[12,30,2.4],yawDeg:35};
  const b={...brief(),hero:{pos:[12,30,2.4],target:[11.4,31,2.6],fov:42,aspect:1.55},witnesses:{}};
  const original=s.plan(a), out=p.plan(a,b);
  assert.equal(out.state,'planned',JSON.stringify(out));
  assert.equal(out.hero.state,'measured');
  const now=s.plan(out.spec), factor=out.choice.facade;
  for(const name of ['arch','lamp'])for(const [i,p0] of original.marks[name].pos.entries()){
    approx(now.marks[name].pos[i],b.hero.pos[i]+factor*(p0-b.hero.pos[i]));
  }
  assert.deepEqual(now.marks.witness.pos,original.marks.witness.pos);
});

test('a keep-out vetoes the first ratio, and a clear solution is never inferred beyond a truncated search',()=>{
  const layout=art();layout.keepOut={reserve:{pos:[0,5,1.2],box:{min:[-.12,-.12,0],max:[.12,.12,.65]}}};
  const b=brief(), result=p.plan(layout,b);
  assert.equal(result.state,'planned',JSON.stringify(result));
  assert.equal(result.choice.facade,.65);
  assert.equal(result.failures[0].reason,'candidateGeometry');
  assert.equal(result.failures[0].conflicts[0].keepOut,'reserve');
  assert.equal(result.stats.tried,2);
  assert.equal(p.plan(layout,{...b,maxAttempts:1}).state,'inconclusive');
  b.groups.facade.ratios=[.5];
  assert.equal(p.plan(layout,b).state,'blocked');
});

test('a clear miniature may not jump through the established foreground ordering',()=>{
  const b={hero,groups:{backdrop:{roots:['background'],ratios:[.25,.7]}},strictOrder:true};
  const wrong=s.plan({...fixture,props:{...fixture.props,background:{asset:'rear',anchor:'deck',offset:[0,2.5,0],scale:.25}}});
  assert.equal(wrong.ok,true,'it is not a clearance collision');
  const r=p.plan(fixture,b);
  assert.equal(r.state,'planned',JSON.stringify(r));
  assert.equal(r.failures[0].reason,'foregroundOrder');
  assert.equal(r.choice.backdrop,.7);
  assert.equal(r.ordering.state,'checked');
  assert.equal(r.ordering.checkedPairs,1);
  assert.ok(r.ordering.minimumGapM>2);
});

test('an ambiguous cross-stack depth interval is partial, or blocks when complete ordering is required',()=>{
  const s0={
    anchors:fixture.anchors,
    assets:{long:{model:'long_screen',source:'model',box:{min:[-.2,-1.5,0],max:[.2,1.5,1]}}},
    props:{a:{asset:'long',anchor:'deck',offset:[1,5,0]},b:{asset:'long',anchor:'deck',offset:[1.5,7,0]}},
  };
  const b={hero,groups:{near:{roots:['a'],ratios:[.95]}}};
  const r=p.plan(s0,b);
  assert.equal(r.state,'planned',JSON.stringify(r));
  assert.equal(r.ordering.state,'partial');
  assert.deepEqual(r.ordering.unknown,[{a:'a',b:'b',reason:'overlappingReferenceDepth'}]);
  assert.equal(p.plan(s0,{...b,strictOrder:true}).reason,'uncertainReferenceOrder');
  const same=p.plan(s0,{...b,strictOrder:true,groups:{pair:{roots:['a','b'],ratios:[.95]}}});
  assert.equal(same.state,'planned');
  assert.equal(same.ordering.unknownCount,0,'a single positive homothety preserves all within-group ray orders');
});

test('independent cameras quantify parallax, gate a match and never excuse a near-plane crossing',()=>{
  const layout=art(), b=brief();
  const a=p.plan(layout,b);
  const q=p.plan(layout,{...b,groups:{facade:{roots:['arch'],ratios:[.65]}}});
  assert.ok(a.witnesses.slide.maxDriftUV>q.witnesses.slide.maxDriftUV);
  const cap=(a.witnesses.slide.maxDriftUV+q.witnesses.slide.maxDriftUV)/2;
  const r=p.plan(layout,{...b,witnesses:{slide:{...side,maxErrorUV:cap}}});
  assert.equal(r.state,'planned');
  assert.equal(r.choice.facade,.65);
  assert.equal(r.failures[0].reason,'witnessBudget');
  assert.equal(r.failures[0].witnesses.slide.state,'outsideBudget');
  const v={pos:[0,5.7,1.2],target:[0,6.7,1.2],fov:48};
  const x=p.plan(layout,{...b,witnesses:{beyond:v}});
  assert.equal(x.witnesses.beyond.state,'unprojectable');
  assert.equal(x.witnesses.beyond.maxDriftUV,null);
  assert.equal(p.plan(layout,{...b,witnesses:{beyond:{...v,maxErrorUV:4}}}).choice.facade,.65);
});

test('vertical bands check actual lower faces, and depth constraints cover corners, not pivots',()=>{
  const a=art(),b=brief();
  const r=p.plan(a,{...b,depthM:[5,8]});
  assert.equal(r.choice.facade,.65);
  assert.equal(r.failures[0].reason,'depthBand');
  assert.equal(p.plan(a,{...b,groups:{facade:{roots:['arch'],ratios:[.5,.65],rootBandZ:[1.1738,1.1742]}}}).choice.facade,.65);
  const impossible=p.plan(a,{...b,groups:{facade:{roots:['arch'],ratios:[.5,.65],rootBandZ:[1.175,1.176]}}});
  assert.equal(impossible.state,'blocked');
  assert.equal(impossible.failures[0].reason,'rootHeight');
  const bad=art();bad.props.arch.offset[1]=.055;bad.props.lamp.offset=[0,0,0];bad.anchors.trim.offset[1]=.055;
  const fail=p.plan(bad,b);
  assert.equal(fail.reason,'referenceNearPlane',JSON.stringify(fail));
});

test('joint search preserves both groups without accepting an individually tempting pair',()=>{
  const example=structuredClone(fixture);
  example.props.foreground.offset[1]=5;
  const b={hero,strictOrder:true,groups:{
    rear:{roots:['background'],ratios:[.5,.8]},
    near:{roots:['foreground'],ratios:[1,.6]},
  }};
  const r=p.plan(example,b);
  assert.equal(r.state,'planned',JSON.stringify(r));
  assert.deepEqual(r.choice,{rear:.5,near:.6},'tie uses listed group order');
  assert.equal(r.rank,1);
  assert.equal(r.stats.tried,2);
  assert.equal(r.failures[0].reason,'foregroundOrder');
});

test('recheck rejects changed stock, a slide along the wrong ray, changed reserves and a new stage anchor',()=>{
  const o=art(), b=brief(), a=p.plan(o,b);
  const edit=f=>{const x=JSON.parse(JSON.stringify(a.spec));f(x);return p.check(o,b,x);};
  assert.equal(edit(x=>x.props.arch.offset[1]+=.15).reason,'changedDraft');
  assert.equal(edit(x=>x.props.witness.offset[0]+=.12).reason,'changedDraft');
  assert.equal(edit(x=>x.assets.facade.model='different').reason,'changedDraft');
  assert.equal(edit(x=>x.props.arch.scale=.57).reason,'unofferedScale');
  assert.equal(edit(x=>x.anchors.trim.offset[2]+=.08).reason,'changedDraft');
  assert.equal(edit(x=>x.keepOut={new:{pos:[0,5,0],box:{min:[-1,-1,0],max:[1,1,3]}}}).reason,'changedDraft');
  assert.equal(p.check(o,{...b,depthM:[6,8]},a.spec).reason,'depthBand');
});

test('malformed group, degenerate camera, unsupported range and executable input fail distinctly',()=>{
  const a=art(),b=brief();
  assert.throws(()=>p.plan(a,{...b,groups:{a:{roots:['lamp'],ratios:[.5]}}}),/top-level prop/);
  assert.throws(()=>p.plan(a,{...b,groups:{a:{roots:['arch'],ratios:[.5]},b:{roots:['arch'],ratios:[.6]}}}),/multiple groups/);
  assert.throws(()=>p.plan(a,{...b,hero:{...hero,target:[0,0,2]}}),/nonvertical aim/);
  assert.throws(()=>p.plan(a,{...b,groups:{a:{roots:['arch'],ratios:[.5,.50000003]}}}),/distinct scale ratios/);
  assert.equal(p.plan(a,{...b,groups:{a:{roots:['arch'],ratios:[3]}}}).failures[0].reason,'setLayoutRange');
  const getter={...b};
  let used=false;
  Object.defineProperty(getter,'hero',{enumerable:true,get(){used=true;return hero;}});
  assert.throws(()=>p.plan(a,getter),/own data fields/);
  assert.equal(used,false);
});

test('real disconnected MCP fits a miniature and check/exports its prefab input with no addon requests',{timeout:45_000},async()=>{
  const id='auteur-perspective-set-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const a=art();a.keepOut={reserve:{pos:[0,5,1.2],box:{min:[-.12,-.12,0],max:[.12,.12,.65]}}};
    const r=await call('run',{code:'const s='+JSON.stringify(a)+',b='+JSON.stringify(brief())+';\n'+
      'const p=perspectiveSet.plan(s,b);if (!p.spec) return p; const c=perspectiveSet.check(s,b,JSON.parse(JSON.stringify(p.spec)));'+
      'const e=setLayout.export(p.spec,{anchor:"deck",allowEstimates:true});return {mode:p.state,ratio:p.choice.facade,'+
      'check:c.state,first:p.failures[0].reason,parts:e.spec.parts.length,shift:p.witnesses.slide.maxDriftUV>0,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',ratio:.65,check:'checked',first:'candidateGeometry',parts:3,shift:true,visual:null});
  }finally{close();}
});
