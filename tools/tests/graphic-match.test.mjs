import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/graphic_match.mjs';
import {install as setInstall} from '../../mcp/lang/modules/set_layout.mjs';

const setLayout=setInstall({GtaError:Error}).globals.setLayout;
const plan=install({GtaError:Error,globals:{setLayout}}).globals.graphicMatch.plan;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const same=(a,b,tol)=>a.forEach((v,k)=>close(v,b[k],tol));
const d=Math.PI/180;
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const add=(a,b)=>a.map((x,k)=>x+b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const unit=a=>a.map(x=>x/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const rotate=([x,y,z],yaw)=>[x*Math.cos(yaw*d)-y*Math.sin(yaw*d),x*Math.sin(yaw*d)+y*Math.cos(yaw*d),z];
const box={min:[-.8,-.08,-.55],max:[.8,.08,.55]};
const marks={high:[0,-.08,.38],left:[-.6,-.08,-.3],right:[.6,-.08,-.3],seal:[.22,-.08,.1]};
const fit=['high','left','right'],withheld=['seal'];
const base=()=>structuredClone({reference:{camera:{pos:[0,-5,1.4],target:[0,0,1.4],fov:48},box,marks,face:'back',pose:{pos:[0,0,1.4]}},
  replacement:{camera:{pos:[20,-5,1.4],target:[20,0,1.4],fov:48},asset:{model:'new_sign',source:'model',box},face:'back',marks,yaws:[0],scales:[1]},fit,withheld});
function independent(c,w,aspect) {
  const f=unit(sub(c.target,c.pos)),r=unit(cross(f,[0,0,1])),u=cross(r,f),delta=sub(w,c.pos),arc=Math.tan(c.fov*d/2),z=dot(delta,f);
  return [.5+dot(delta,r)/(2*z*arc*aspect),.5-dot(delta,u)/(2*z*arc)];
}
function stage() {
  const s=base(), shift=[.16,-.03,.05], scale=.85, worldFactor=1.3, phi=68, translate=[33,12,4];
  const transform=p=>add(translate,rotate(mul(p,worldFactor),phi));
  const local=p=>add(mul(p,scale),shift);
  s.aspect=1.55;
  s.reference.camera={pos:[3,-7,3.8],target:[0,0,1.4],fov:48};
  s.reference.pose={pos:[0,0,1.7],yawDeg:28};
  s.replacement.camera={pos:transform(s.reference.camera.pos),target:transform(s.reference.camera.target),fov:48};
  s.replacement.asset.box={min:local(box.min),max:local(box.max)};
  s.replacement.marks=Object.fromEntries(Object.entries(marks).map(([k,p])=>[k,local(p)]));
  s.replacement.yaws=[-84,45,96,120];s.replacement.scales=[.8,1.2,worldFactor/scale,1.7];
  s.replacement.floorZ=transform([0,0,s.reference.pose.pos[2]+box.min[2]])[2];
  return {s,expected:sub(transform(s.reference.pose.pos),rotate(mul(shift,worldFactor/scale),96))};
}

test('matches an oblique pitched view across stages with a different scale, pivot, yaw and fixed floor',()=>{
  const {s,expected}=stage(),p=plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p));
  same(p.pose.pos,expected); assert.equal(p.pose.yawDeg,96);close(p.pose.scale,1.3/.85);
  close(p.pose.bottomZ,s.replacement.floorZ);
  for(const a of p.fit.concat(p.withheld)) {
    const q=s.reference.pose, from=add(q.pos,rotate(s.reference.marks[a.id],q.yawDeg));
    const to=add(p.pose.pos,rotate(mul(s.replacement.marks[a.id],p.pose.scale),p.pose.yawDeg));
    same(a.referenceUV,independent(s.reference.camera,from,s.aspect));
    same(a.targetUV,independent(s.replacement.camera,to,s.aspect));same(a.targetUV,a.referenceUV);
  }
  assert.ok(p.diagnostics.tried===16 && p.diagnostics.reasons.face>0);
  assert.ok(p.boxAlignment.maxEdgeErrorUV<1e-9);
  const out=setLayout.export(p.spec,{anchor:'matchStage'});
  assert.equal(out.state,'ready');same(out.spec.at,expected);
  assert.equal(p.visualVerdict,null);assert.equal(p.executed,false);
});

test('a wrong withheld seal falsifies the best training-only fit rather than selecting a different candidate',()=>{
  const {s}=stage(),good=plan(s);
  s.replacement.marks.seal[0]+=.38;
  const bad=plan(s);
  assert.equal(bad.state,'blocked',JSON.stringify(bad));
  assert.match(bad.reason,/withheld mark disproves/);
  assert.equal(bad.spec,null);assert.equal(bad.proxies,null);assert.equal(bad.pose,null);
  assert.equal(bad.selectedTraining.yawDeg,good.pose.yawDeg);
  close(bad.selectedTraining.scale,good.pose.scale);
  same(bad.fit[0].targetUV,good.fit[0].targetUV);
  assert.ok(bad.withheld[0].errorUV>.018);assert.equal(bad.visualVerdict,null);
});

test('correctly aligned artwork is not a silhouette match; optional whole-box check rejects a wider carrier',()=>{
  const s=base();s.replacement.asset.box=structuredClone(box);s.replacement.asset.box.min[0]-=.40;s.replacement.asset.box.max[0]+=.40;
  const art=plan(s);
  assert.equal(art.state,'planned');close(art.worstWithheldUV,0);assert.ok(art.boxAlignment.maxEdgeErrorUV>.04);
  const whole=plan({...s,maxBoxEdgeErrorUV:.02});
  assert.equal(whole.state,'blocked');assert.equal(whole.diagnostics.reasons.boxAlignment,1);
  assert.equal(whole.spec,null);
});

test('independent model clearance can choose another scale-depth equivalent without changing screen marks',()=>{
  const s=base();s.replacement.scales=[1,.7];
  assert.equal(plan(s).pose.scale,1);
  s.keepOut={post:{pos:[20,0,1.4],box:{min:[-.25,-.25,-.25],max:[.25,.25,.25]}}};
  const a=plan(s);assert.equal(a.state,'planned');assert.equal(a.pose.scale,.7);
  assert.ok(a.diagnostics.reasons.keepOut>0 && a.worstFitUV<1e-8);
  assert.equal(setLayout.plan(a.spec).state,'planned');
  s.replacement.depthM=[4.3,5.4];
  const b=plan(s);assert.equal(b.state,'blocked');assert.equal(b.spec,null);
});

test('a hidden face, collinear marks, role alias, and executable fields fail closed',()=>{
  let s=base();s.replacement.face='front';s.replacement.marks=Object.fromEntries(Object.entries(marks).map(([k,p])=>[k,[p[0],.08,p[2]]]));
  const facing=plan(s);assert.equal(facing.state,'blocked');assert.equal(facing.diagnostics.reasons.face,1);
  s=base();s.reference.marks.high=[0,-.08,-.3];assert.match(plan(s).reason,/collinear/);
  s=base();s.replacement.marks.seal=s.replacement.marks.left;assert.throws(()=>plan(s),/alias/);
  s=base();Object.defineProperty(s.reference,'camera',{enumerable:true,get(){throw new Error('executed');}});
  assert.throws(()=>plan(s),/not getters/);
});

test('real disconnected MCP carries the fitted replacement into a two-source proxy match cut', {timeout:45_000},async()=>{
  const id='auteur-graphic-match-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'graphicMatch.plan'})).content[0].text.includes(api[0].sig));
    const s=base();s.replacement.camera.pos[0]=24;s.replacement.camera.target[0]=24;
    const result=await call('run',{code:'const s='+JSON.stringify(s)+';const p=graphicMatch.plan(s);'+
      'const e=editTime.plan({fps:24,sources:{a:{fps:24,frames:24},b:{fps:24,frames:24}},segments:[{id:"first",source:"a",outputFrames:9,holdFrame:6},{id:"cut",source:"b",outputFrames:12,holdFrame:0}]});'+
      'const a=animatic.render(e,{a:{view:s.reference.camera,boxes:{sign:{...p.proxies.reference,colour:"#34aabb"}}},b:{view:s.replacement.camera,boxes:{sign:{...p.proxies.replacement,colour:"#f95084"}}}},{fps:8,width:160,height:90,strip:false});'+
      'const b=setLayout.export(p.spec,{anchor:"matchStage"});'+
      'return {plan:p.state,visual:p.visualVerdict,withheld:p.worstWithheldUV,cut:e.cuts[0].atFrame,ready:b.state,animatic:a.state,word:a.visualConfirmed,sources:[...new Set(a.samples.map(q=>q.source))]};'});
    const t=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,t);assert.equal(result._meta.requests,0);
    const q=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(q,{plan:'planned',visual:null,withheld:0,cut:9,ready:'ready',animatic:'proxy_rendered',word:null,sources:['a','b']});
    assert.equal(result.content.filter(c=>c.type==='image').length,1);
  } finally { close(); }
});
