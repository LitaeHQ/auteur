import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/backdrop.mjs';
import {install as setInstall} from '../../mcp/lang/modules/set_layout.mjs';

const setLayout=setInstall({GtaError:Error}).globals.setLayout;
const plan=install({GtaError:Error,globals:{setLayout}}).globals.backdrop.plan;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const d=Math.PI/180;
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const unit=a=>a.map(x=>x/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const example=()=>({panel:{model:'fabric_wall',source:'model',box:{min:[-2,-.08,-2],max:[2,.08,2]}},
  planes:[{id:'rear',pos:[0,3,1],envelope:[-5,-4,5,4]}],scales:[1],shots:[{
    id:'wide',view:{pos:[0,-5,1],target:[0,0,1],fov:48},subjects:{subject:{min:[-.4,-.2,0],max:[.4,.2,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},
  }]});
const preserve=()=>{const s=example();s.shots[0].preserve={detail:[.30,.3,.36,.7]};return s;};

function multi() {
  const s=example(); s.panel.box={min:[-.85,-.045,-.1],max:[2.95,.13,4.1]};
  s.planes[0].yawDeg=22;s.planes[0].bottomM=[-3,-3];s.scales=[.65,.85,1,1.15,1.4];
  s.shots[0].view={pos:[-1,-5,1.9],target:[.1,0,1.1],fov:56,aspect:1.55};
  s.shots[1]={...structuredClone(s.shots[0]),id:'oblique',view:{pos:[2,-6,2.2],target:[-.1,0,1.15],fov:52,aspect:1.8}};
  s.shots[1].subjects.subject.frame={pos:[.3,.15,0],rot:[12,-9,24]};
  return s;
}
function ray(view,x,y) {
  const f=unit(sub(view.target,view.pos)),r=unit(cross(f,[0,0,1])),u=cross(r,f),h=Math.tan(view.fov*d/2);
  return f.map((j,k)=>j+(2*x-1)*h*(view.aspect??16/9)*r[k]+(1-2*y)*h*u[k]);
}
// An independent ray test in the actual pivot-centred local asset box. It does
// not use the solver's plane chart, footprint hull, or all-corners argument.
function slab(view,uv,proxy) {
  const a=proxy.rotDeg[2]*d, co=Math.cos(a),si=Math.sin(a);
  const inverse=([x,y,z])=>[x*co+y*si,-x*si+y*co,z];
  const p=inverse(sub(view.pos,proxy.pos)),r=inverse(ray(view,...uv));
  let lo=0,hi=500;
  for(let k=0;k<3;k++) {
    if (Math.abs(r[k])<1e-9) {if (p[k]<proxy.min[k]||p[k]>proxy.max[k]) return null;continue;}
    const near=(proxy.min[k]-p[k])/r[k],far=(proxy.max[k]-p[k])/r[k];
    lo=Math.max(lo,Math.min(near,far));hi=Math.min(hi,Math.max(near,far));
    if (lo>hi) return null;
  }
  return lo;
}
function farDepth(b,view) {
  const corners=[],f=unit(sub(view.target,view.pos)),[a,j,y]=b.frame.rot.map(x=>x*d);
  for(const x of [b.min[0],b.max[0]])for(const t of [b.min[1],b.max[1]])for(const z of [b.min[2],b.max[2]]) {
    const px=x*Math.cos(j)+z*Math.sin(j), pz=-x*Math.sin(j)+z*Math.cos(j);
    const qy=t*Math.cos(a)-pz*Math.sin(a),qz=t*Math.sin(a)+pz*Math.cos(a);
    const w=[px*Math.cos(y)-qy*Math.sin(y),px*Math.sin(y)+qy*Math.cos(y),qz].map((x,k)=>x+b.frame.pos[k]);
    corners.push(dot(sub(w,view.pos),f));
  }
  return Math.max(...corners);
}
function eachPoint([l,t,r,b],fn) {
  for (let a=0;a<=10;a++) for (let q=0;q<=10;q++) fn([l+(r-l)*a/10,t+(b-t)*q/10]);
}

test('one offset-pivot rotated panel covers two differently tilted and sized shots at a fixed bottom height',()=>{
  const s=multi(),r=plan(s);
  assert.equal(r.state,'planned',JSON.stringify(r.failure));
  assert.equal(r.panel.scale,1.15);close(r.panel.bottomM,-3);
  assert.notDeepEqual(r.panel.pivot,s.planes[0].pos);
  assert.ok(r.diagnostics.counts.tooSmallOrOutsideEnvelope>=3);
  const layout=setLayout.plan(JSON.parse(JSON.stringify(r.spec)));
  assert.equal(layout.state,'planned');close(layout.marks.backdrop.pos[0],r.panel.pivot[0]);
  close(layout.marks.backdrop.pos[1],r.panel.pivot[1]); close(layout.marks.backdrop.pos[2],r.panel.pivot[2]);
  assert.equal(setLayout.export(r.spec,{anchor:'backdropPlane'}).state,'ready');
  for (const [i,shot] of r.shots.entries()) for (const wanted of shot.targets) {
    assert.ok(wanted.depthGapM>.15);
    const far=farDepth(s.shots[i].subjects[wanted.id],s.shots[i].view), gaps=[];
    eachPoint(wanted.uv,p=>{const distance=slab(s.shots[i].view,p,r.proxy);assert.ok(distance!==null&&distance>=far+.15);gaps.push(distance-far);});
    close(Math.min(...gaps),wanted.depthGapM);
  }
  assert.equal(r.visualConfirmed,null); assert.equal(r.worldClearance,null); assert.equal(r.executed,false);
});

test('a protected doorway/window forces a shifted panel while still covering the masked subject',()=>{
  const ordinary=plan(example());assert.equal(ordinary.state,'planned');
  const s=preserve(),p=plan(s);assert.equal(p.state,'planned');
  assert.ok(slab(s.shots[0].view,[.355,.5],ordinary.proxy)>0);
  assert.ok(p.panel.chartCentre[0]>.24 && p.diagnostics.counts.screenWindow>0);
  eachPoint(s.shots[0].preserve.detail,uv=>assert.equal(slab(s.shots[0].view,uv,p.proxy),null));
  eachPoint(p.shots[0].targets[0].uv,uv=>assert.ok(slab(s.shots[0].view,uv,p.proxy)>0));
  assert.deepEqual(p.shots[0].clear,['detail']);
  s.shots[0].preserve.detail=[.45,.4,.55,.6];
  const contradiction=plan(s);
  assert.equal(contradiction.state,'blocked');assert.equal(contradiction.spec,null);
  assert.match(contradiction.reason,/also has to remain clear/);
});

test('a requested extra part of the picture is fully backed and references the farthest declared subject',()=>{
  const s=example();s.scales=[1,1.25];
  const q=s.shots[0],far=structuredClone(q.subjects.subject);
  far.frame.pos=[.32,1.6,.1];q.subjects.second=far;
  q.include={title:[.47,.15,.53,.20]};
  const p=plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p.diagnostics));
  const target=p.shots[0].targets.find(t=>t.id==='title');
  assert.equal(target.kind,'include');
  let min=Infinity;
  eachPoint(q.include.title,uv=>{const dist=slab(q.view,uv,p.proxy);assert.ok(dist!==null);min=Math.min(min,dist);});
  close(min-farDepth(far,q.view),target.depthGapM);
  assert.ok(p.shots[0].screen[1]<.15);
});

test('a large-looking panel in front of cast is not an eligible backdrop; choose rear geometry',()=>{
  const s=example();s.planes.unshift({...s.planes[0],id:'front',pos:[0,-1,1]});
  const r=plan(s);
  assert.equal(r.state,'planned');assert.equal(r.plane,'rear');
  assert.equal(r.diagnostics.examples[0].why,'depthOrder');
  assert.ok(r.diagnostics.examples[0].predictedGapM<0);
  s.planes=[s.planes[0]];
  const p=plan(s);
  assert.equal(p.spec,null);assert.equal(p.proxy,undefined);assert.equal(p.diagnostics.centresChecked,0);
});

test('every staged pivot is independently rechecked against supplied world keep-outs',()=>{
  const s=example();s.keepOut={post:{pos:[-1.85,3,1],box:{min:[-.3,-.3,-.9],max:[.3,.3,.9]}}};
  const r=plan(s);
  assert.equal(r.state,'planned');assert.ok(r.diagnostics.counts.worldKeepOut>0 && r.diagnostics.layoutChecks>1);
  assert.equal(setLayout.plan(r.spec).state,'planned');
  assert.ok(r.panel.pivot[0]>.5);
  s.keepOut.post.box={min:[-10,-.3,-3],max:[10,.3,3]};
  const bad=plan({...s,maxChecks:64});
  assert.equal(bad.state,'blocked');assert.equal(bad.spec,null);
  assert.equal(bad.diagnostics.searchTruncated,true);assert.equal(bad.diagnostics.centresChecked,64);
});

test('rejects cliff edges, deceptive input, and unsupported shot/camera assumptions',()=>{
  const s=example();s.shots[0].subjects.subject.frame.pos=[0,-5,0];
  let r=plan(s);assert.equal(r.state,'blocked');assert.match(r.reason,/camera-depth/);
  s.shots[0].subjects.subject.frame.pos=[0,0,1.5];r=plan(s);
  assert.equal(r.state,'blocked');assert.match(r.reason,/extends outside/);
  const fixed=example();fixed.planes[0].face='positive';
  assert.equal(plan(fixed).diagnostics.counts.wrongFace,1);
  const poor=example();poor.panel.source='estimate';
  const p=plan(poor);assert.equal(p.state,'planned');
  assert.equal(setLayout.export(p.spec,{anchor:'backdropPlane'}).state,'blocked');
  const traps=example();Object.defineProperty(traps.planes[0],'pos',{enumerable:true,get(){throw new Error('executed');}});
  assert.throws(()=>plan(traps),/not getters/);
});

test('real disconnected MCP exports checked scenery and the proxy maintains the visible window', {timeout:45_000},async()=>{
  const id='auteur-backdrop-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'backdrop.plan'})).content[0].text.includes(api[0].sig));
    const result=await call('run',{code:'const s='+JSON.stringify(preserve())+';const p=backdrop.plan(s);'+
      'const e=setLayout.export(p.spec,{anchor:"backdropPlane",name:"window-flat"});'+
      'const prop=s.shots[0].subjects.subject;'+
      'const b=playblast.sheet({boxes:{wall:p.proxy,actor:{pos:prop.frame.pos,rotDeg:prop.frame.rot,min:prop.min,max:prop.max}},'+
      'view:s.shots[0].view,frames:[{atS:0}],width:256,height:144,focus:["wall","actor"],attach:false});'+
      'return {state:p.state,export:e.state,proxy:b.state,outside:p.shots[0].screen[0]>.36,seen:b.frames[0].stats.map(a=>a[1]),'+
      'preserved:p.shots[0].clear,visual:[p.visualConfirmed,b.visualConfirmed],world:p.worldClearance};'});
    const t=result.content[0].text;
    assert.ok(!result.isError,t);assert.equal(result._meta.requests,0);
    const q=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(q.state,'planned');assert.equal(q.export,'ready');assert.equal(q.proxy,'proxy_rendered');
    assert.equal(q.outside,true);assert.ok(q.seen.every(n=>n>0));assert.deepEqual(q.preserved,['detail']);
    assert.deepEqual(q.visual,[null,null]);assert.equal(q.world,null);
  } finally { close(); }
});
