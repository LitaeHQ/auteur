import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/framing_follow.mjs';
const {framingFollow:f}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  durationS:2,eye:{pos:[0,0,1.3]},
  subjects:{lead:{keys:[[0,[-2,5,1.3]],[1,[0,5,1.3]],[2,[2,5,1.3]]],min:[-.25,-.2,-.6],max:[.25,.2,.6]}},
  presets:{favorLead:{weights:{lead:1}}},
  fovs:[30,44],beats:{walk:{fromS:0,toS:2,subjects:['lead'],safe:[.2,.15,.8,.85]}},
});
const close=()=>({
  durationS:4,eye:{pos:[0,0,0]},
  subjects:{lead:{keys:[[0,[-3,1,0]],[4,[3,1,0]]],min:[-.1,-.05,-.55],max:[.1,.05,.55]}},
  presets:{lead:{weights:{lead:1}}},fovs:[40,90],
  beats:{line:{fromS:0,toS:4,subjects:['lead'],safe:[.1,.1,.9,.9]}},
  limits:{panDegS:120,maxDepth:9},
});
const exchange=()=>({
  durationS:2,eye:{pos:[0,0,1.3]},
  subjects:{
    west:{pos:[-3,6,1.3],min:[-.3,-.17,-.55],max:[.3,.17,.55]},
    east:{pos:[3,6,1.3],min:[-.3,-.17,-.55],max:[.3,.17,.55]},
  },
  presets:{west:{weights:{west:1}},east:{weights:{east:1}}},
  fovs:[44],limits:{panDegS:400},
  beats:{
    a:{fromS:0,toS:.9,subjects:['west'],safe:[.4,.25,.6,.75]},
    b:{fromS:1.1,toS:2,subjects:['east'],safe:[.4,.25,.6,.75]},
  },
});

test('plan a pan through a fixed offered lens and sample a reviewable world view',()=>{
  const b=basic(), p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.fov,30);
  assert.deepEqual(p.draft.aims,['favorLead','favorLead','favorLead']);
  assert.equal(p.switches,0);
  assert.equal(f.audit(b,JSON.parse(JSON.stringify(p.draft))).state,'checked');
  const q=f.at(p,.5);
  assert.deepEqual(q.aim,[-1,5,1.3]);
  approx(q.view.rotDeg[2],Math.atan2(1,5)*180/Math.PI);
  assert.equal(q.visualConfirmed,null);
  assert.throws(()=>f.at({...p},.5),/original/);
  assert.throws(()=>f.at(p,3),/outside scene/);
});

test('a box can fit both end poses but fail halfway; try the wider lens instead',()=>{
  const b=close(), p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.fov,90);
  assert.equal(p.stats[0].state,'blocked');
  const q=f.audit(b,{fov:40,aims:['lead','lead']});
  assert.equal(q.state,'blocked',JSON.stringify(q));
  assert.equal(q.failure.reason,'frame');
  approx(q.failure.atS,2);
  assert.equal(q.failure.subject,'lead');
  assert.ok(['top','bottom'].includes(q.failure.edge));
  assert.equal(f.audit(b,p.draft).state,'checked');
});

test('global aim search finds a legitimate switch between inclusive narrative beats',()=>{
  const b=exchange(), p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.draft.aims,['west','west','east','east']);
  assert.equal(p.switches,1);
  assert.deepEqual(f.at(p,.9).active,['a']);
  assert.deepEqual(f.at(p,1).active,[]);
  assert.deepEqual(f.at(p,1.1).active,['b']);
  const bad=f.audit(b,{fov:44,aims:['west','east','east','east']});
  assert.equal(bad.state,'blocked');
  assert.equal(bad.failure.beat,'a');
});

test('the unwatched transition still has a pan limit, including its peak inside a key span',()=>{
  const b=exchange(), p=f.plan(b);
  b.limits.panDegS=180;
  const q=f.audit(b,p.draft);
  assert.equal(q.state,'blocked',JSON.stringify(q));
  assert.equal(q.failure.reason,'panRate');
  approx(q.failure.atS,1);
  assert.ok(q.failure.actualDegS>280);
  assert.equal(f.plan(b).state,'blocked');
});

test('vertical rate and a near-vertical aim degeneracy are distinct from framing failures',()=>{
  const b=basic();
  b.subjects.lead.keys=[[0,[0,4,.8]],[2,[0,4,3.8]]];
  b.limits={panDegS:60,tiltDegS:6};
  const p=f.plan(b);
  assert.equal(p.state,'blocked');
  assert.ok(p.diagnostics.some(x=>x.reason==='tiltRate'));
  b.subjects.lead.keys=[[0,[-1,0,2]],[2,[1,0,2]]];
  b.limits.tiltDegS=300;
  const q=f.audit(b,{fov:30,aims:['favorLead','favorLead']});
  assert.equal(q.failure.reason,'aimPole');
  approx(q.failure.atS,1);
});

test('render-independent check verifies every corner with a moving eye and an oblique tilted subject',()=>{
  const b=basic();
  b.eye={keys:[[0,[0,-.2,1.3]],[.5,[.3,.1,1.45]],[2,[.9,.4,1.1]]]};
  const model=b.subjects.lead;
  model.rotDeg=[0,0,32];
  model.keys=[[0,[-2,5,1.1]],[1,[0,4.7,1.4]],[2,[1.6,4.8,1.35]]];
  b.presets.favorLead.offset=[.08,0,.2];
  const p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const theta=32*Math.PI/180;
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0), len=a=>Math.hypot(...a);
  const xprod=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  for(let i=0;i<=200;i++){
    const s=i/100, row=f.at(p,s);
    const vv=row.aim.map((x,k)=>x-row.view.pos[k]), F=vv.map(v=>v/len(vv)), tmp=xprod(F,[0,0,1]), R=tmp.map(v=>v/len(tmp)), U=xprod(R,F);
    const j=s<=1?0:1, u=s-j, pos=model.keys[j][1].map((q,k)=>q+u*(model.keys[j+1][1][k]-q));
    for(const x of [model.min[0],model.max[0]])for(const y of [model.min[1],model.max[1]])for(const z of [model.min[2],model.max[2]]){
      const offset=[x*Math.cos(theta)-y*Math.sin(theta),x*Math.sin(theta)+y*Math.cos(theta),z];
      const ray=pos.map((q,k)=>q+offset[k]-row.view.pos[k]), d=dot(F,ray), ty=Math.tan(row.view.fov*Math.PI/360);
      const uv=[.5+dot(R,ray)/(2*d*ty*row.aspect),.5-dot(U,ray)/(2*d*ty)];
      assert.ok(d>.08&&uv[0]>=.2&&uv[0]<=.8&&uv[1]>=.15&&uv[1]<=.85,JSON.stringify({s,uv,d}));
    }
  }
});

test('a tight enclosure cap leaves a valid-looking shoot inconclusive; it never becomes a pass from samples',()=>{
  const b=basic();b.limits={maxDepth:0};
  const p=f.plan(b);
  assert.equal(p.state,'inconclusive',JSON.stringify(p));
  assert.equal(p.reason,'enclosureUnproven');
  assert.equal(p.draft,null);
  const normal=f.plan(basic());
  assert.equal(f.audit(b,normal.draft).state,'inconclusive');
  const budget={...basic(),limits:{maxWork:1}};
  assert.equal(f.plan(budget).reason,'searchBudget');
  assert.equal(f.audit(budget,normal.draft).reason,'searchBudget');
});

test('resurveying a changed proxy or submitted draft invalidates previous results independently',()=>{
  const b=basic(), p=f.plan(b);
  const revised=structuredClone(b);
  revised.subjects.lead.max[2]=2.2;
  const result=f.audit(revised,p.draft);
  assert.equal(result.state,'blocked',JSON.stringify(result));
  assert.equal(result.failure.reason,'frame');
  assert.throws(()=>f.audit(b,{...p.draft,fov:36}),/offered lens/);
  assert.throws(()=>f.audit(b,{...p.draft,aims:['bad','bad','bad']}),/unknown aim preset/);
  assert.throws(()=>f.plan({...b,fovs:[60,30]}),/ascending/);
});

test('real disconnected MCP plans, audits and renders a proxy frame with no addon calls',{timeout:45_000},async()=>{
  const id='auteur-framing-follow-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const b='+JSON.stringify(basic())+';const p=framingFollow.plan(b);'+
      'const c=framingFollow.audit(b,p.draft);const q=framingFollow.at(p,1);const s=playblast.sheet({view:q.view,'+
      'width:128,height:72,frames:[{atS:1}],focus:["lead"],boxes:{lead:{min:[-.25,-.2,-.6],max:[.25,.2,.6],pos:[0,5,1.3]}}});'+
      'return {mode:p.state,check:c.state,fov:q.view.fov,pixels:s.frames[0].stats[0][1]>0,visual:p.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',check:'checked',fov:30,pixels:true,visual:null});
    assert.ok(p.content.some(x=>x.type==='image'&&x.mimeType==='image/png'));
  }finally{close();}
});
