import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/eyeline.mjs';
import {install as coverageInstall} from '../../mcp/lang/modules/coverage.mjs';

const plan=install({GtaError:Error}).globals.eyeline.plan;
const edit=coverageInstall({GtaError:Error}).globals.coverage.edit;
const actor=(x,z)=>({frame:{pos:[x,0,0],rot:[0,0,z]},eye:[0,0,1.66],portrait:{min:[-.28,-.16,1.28],max:[.28,.16,1.83]}});
const base=()=>({axis:['host','guest'],cast:{host:actor(0,-90),guest:actor(2,90)}});
const blockLeft = s => ({...s,keepOut:{galleryWall:{frame:{pos:[0,.40,1.7],rot:[0,0,0]},box:{min:[-6,-.15,-3],max:[8,.15,3]}}}});
const d=Math.PI/180;
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const unit=a=>a.map(x=>x/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const seq=(a,b)=>a.forEach((v,k)=>close(v,b[k]));
function projector(view,aspect=16/9) {
  const f=unit(sub(view.target,view.pos)), r=unit(cross(f,[0,0,1])), u=cross(r,f), focal=.5/Math.tan(view.fov*d/2);
  return p=>{
    const v=sub(p,view.pos), depth=dot(v,f);
    assert.ok(depth>.05);
    return [.5+focal*dot(v,r)/(aspect*depth),.5-focal*dot(v,u)/depth];
  };
}
function world(b,v) {
  const [a,y,z]=b.frame.rot.map(x=>x*d);
  const w1=[v[0]*Math.cos(y)+v[2]*Math.sin(y),v[1],-v[0]*Math.sin(y)+v[2]*Math.cos(y)];
  const w2=[w1[0],w1[1]*Math.cos(a)-w1[2]*Math.sin(a),w1[1]*Math.sin(a)+w1[2]*Math.cos(a)];
  return [w2[0]*Math.cos(z)-w2[1]*Math.sin(z),w2[0]*Math.sin(z)+w2[1]*Math.cos(z),w2[2]].map((x,k)=>x+b.frame.pos[k]);
}

test('matches two shots for uneven heights and rotated asymmetrical portrait proxies; independently projects exact geometry',()=>{
  const s=base();
  s.cast.guest.frame.pos=[2.6,.4,.32]; s.cast.guest.eye=[.06,.02,1.4];
  s.cast.guest.portrait={min:[-.34,-.16,1.03],max:[.43,.2,1.64]};
  s.cast.host.eye=[-.04,.035,1.57]; s.cast.host.frame.rot=[12,-5,-85]; s.cast.guest.frame.rot=[-8,8,102];
  s.framing={aspect:1.55};
  s.duration=4; s.beats=[{at:0,role:'host'},{at:1.25,role:'guest'},{at:2.6,role:'guest'},{at:3.3,role:'host'}];
  const out=plan(s);
  assert.equal(out.state,'planned',out.reason);
  const attentions=out.shots.map(o=>world(s.cast[o.role],s.cast[o.role].eye));
  const sides=[];
  for (const [i,o] of out.shots.entries()) {
    const p=projector(o.view,s.framing.aspect), ey=attentions[i];
    seq(o.uv,p(ey));
    close(o.uv[1],.38);
    close(o.uv[0],o.lookScreen==='left'?.62:.38);
    const dx=p(ey.map((x,k)=>.999*x+.001*attentions[1-i][k]))[0]-p(ey)[0];
    assert.equal(o.lookScreen,dx>0?'right':'left');
    sides.push(Math.sign(cross(sub(attentions[1],attentions[0]),sub(o.view.pos,attentions[0]))[2]));
    const b=s.cast[o.role], vs=[];
    for (const x of [b.portrait.min[0],b.portrait.max[0]])
      for (const y of [b.portrait.min[1],b.portrait.max[1]])
        for (const z of [b.portrait.min[2],b.portrait.max[2]]) vs.push(p(world(b,[x,y,z])));
    const u=vs.map(x=>x[0]), v=vs.map(x=>x[1]);
    seq(o.portrait,[Math.min(...u),Math.min(...v),Math.max(...u),Math.max(...v)]);
    const lr=o.lookScreen==='left'?Math.min(...u)-.05:.95-Math.max(...u);
    close(o.leadRoom,lr);
    assert.ok(lr>=.16);
    assert.equal(o.counterpartFootprint,null);
  }
  assert.equal(sides[0],sides[1]);
  assert.notEqual(out.shots[0].lookScreen,out.shots[1].lookScreen);
  assert.ok(out.match.heightDelta<=.10 && out.match.angleDeltaDeg<=12 && out.match.fovDeltaDeg<=18);
  const c=edit(JSON.parse(JSON.stringify(out.coverage)));
  assert.equal(c.state,'planned',JSON.stringify(c.blocked));
  assert.deepEqual(c.beats.map(b=>b.view),[0,1,1,0]);
  assert.deepEqual(c.cuts,[1.25,3.3]);
  assert.ok(c.beats.every(b=>b.clearance===null));
  assert.equal(out.gazeVerdict,null); assert.equal(out.visualVerdict,null); assert.equal(out.worldClearance,null);
  assert.equal(out.executed,false);
});

test('declared gallery wall blocks lens and eye segments; only the reversed axis side is feasible',()=>{
  const s=blockLeft(base());
  const r=plan(s);
  assert.equal(r.state,'planned'); assert.equal(r.side,'right');
  assert.equal(r.diagnostics.left.roles.host.feasible,0);
  assert.ok(r.diagnostics.left.roles.host.failures['lensOrSight:keepOut:galleryWall']>0);
  assert.ok(r.shots.every(x=>x.view.pos[1]<0));
  const reverse=plan({...s,axis:['guest','host']});
  assert.equal(reverse.side,'left');
  assert.ok(reverse.shots.every(x=>x.view.pos[1]<0));
  const impossible=plan({...s,side:'left'});
  assert.equal(impossible.state,'blocked'); assert.equal(impossible.coverage,null);
  assert.equal(impossible.diagnostics.right,null);
});

test('two independently feasible singles can fail the cross-shot scale constraint',()=>{
  const s=base(); s.cast.guest.portrait.min[2]=1.05; s.cast.guest.portrait.max[2]=1.94;
  const r=plan({...s,side:'left',matching:{maxHeightDelta:.0000000001}});
  const l=r.diagnostics.left;
  assert.ok(l.roles.host.feasible>0 && l.roles.guest.feasible>0);
  assert.equal(l.pairs.failedHeight,l.pairs.tested);
  assert.equal(r.reason,'no matched pair within bounds'); assert.equal(r.shots,null); assert.equal(r.coverage,null);
  assert.equal(plan(s).state,'planned');
});

test('opposite projected eye directions alone cannot certify a camera cut',()=>{
  const off=70, distance=1/Math.cos(off*d), focus=1/Math.tan(off*d), fov=2*Math.atan(focus/(.24*16/9))/d;
  const opt={...base(),side:'left',framing:{eyeY:.5,cleanSingles:false,height:[.05,.9]},
    candidates:{offsetDeg:[off],distanceM:[distance],heightM:[0],fov:[fov]}};
  const r=plan(opt);
  assert.equal(r.diagnostics.left.roles.host.feasible,1);
  assert.equal(r.diagnostics.left.roles.guest.feasible,1);
  assert.equal(r.diagnostics.left.pairs.failedDistinct,1);
  assert.equal(r.state,'blocked');
});

test('counterpart body envelopes fail a clean-single constraint instead of conflating portrait proxies with whole bodies',()=>{
  const s=base(); s.cast.guest.body={min:[-2,-.8,0],max:[2,.8,2.4]};
  const clean=plan(s);
  assert.equal(clean.state,'planned');
  assert.equal(clean.body.guest,'supplied-body-box'); assert.equal(clean.body.host,'portrait-proxy');
  assert.ok(clean.diagnostics.left.roles.host.failures.counterpartInFrame>0);
  assert.equal(clean.shots[0].counterpartFootprint,null);
  const loose=plan({...s,framing:{cleanSingles:false}});
  assert.equal(loose.state,'planned');
  assert.ok(loose.shots[0].counterpartFootprint[2]>0);
  assert.equal(loose.visualVerdict,null);
});

test('wrong nominal body direction, missing rigid geometry and executable input do not pass as eye reads',()=>{
  const r=plan({...base(),framing:{maxBodyTurnDeg:10},cast:{host:actor(0,90),guest:actor(2,90)}});
  assert.equal(r.state,'blocked');
  close(r.attention[0].bodyTurnDeg,180);
  assert.equal(r.diagnostics.left.roles.host.failures.bodyTurn,480);
  assert.throws(()=>plan({...base(),beatss:[]}), /spec fields/);
  const sparse=base(); sparse.axis=Array(2); sparse.axis[1]='guest';
  assert.throws(()=>plan(sparse),/dense/);
  const source=base();
  Object.defineProperty(source.cast.host,'eye',{enumerable:true,get(){throw new Error('getter executed');}});
  assert.throws(()=>plan(source),/not getters/);
  const malformed=base(); malformed.cast.host.body=false;
  assert.throws(()=>plan(malformed),/invalid box/);
});

test('a real disconnected MCP uses the alternate matched pair and exports an auditable cut plan, with zero addon requests', {timeout:45_000},async()=>{
  const id='auteur-eyeline-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent'); process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'eyeline.plan'})).content[0].text.includes(api[0].sig));
    const result=await call('run',{code:'const s='+JSON.stringify(blockLeft(base()))+';const p=eyeline.plan(s);'+
      'const e=coverage.edit(JSON.parse(JSON.stringify(p.coverage)));const w=coverage.cutWindows(e);'+
      'const wrong=eyeline.plan({...s,side:"left"});return {side:p.side,wrong:wrong.state,coverage:e.state,direction:p.shots.map(x=>x.lookScreen),'+
      'cuts:e.cuts,windows:w.cuts.length,nulls:[p.visualVerdict,p.worldClearance,p.gazeVerdict]};'});
    const t=result.content[0].text;
    assert.ok(!result.isError,t); assert.equal(result._meta.requests,0);
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{
      side:'right',wrong:'blocked',coverage:'planned',direction:['right','left'],cuts:[1],windows:1,nulls:[null,null,null],
    });
  } finally { close(); }
});
