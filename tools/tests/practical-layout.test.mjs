import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install } from '../../mcp/lang/modules/practical_layout.mjs';
import { install as practical } from '../../mcp/lang/modules/practical.mjs';

const p=install({GtaError:Error}).globals.practicalLayout;
const patch=x=>({center:[x,10,1.5],right:[1,0,0],up:[0,0,1],sizeM:[2,2]});
const fixture=()=>({
  view:{pos:[0,0,1.5],target:[0,10,1.5],fov:48,width:640,height:360},
  target:patch(-2.5),control:patch(3),fixture:{min:[-.2,-.2,-.3],max:[.2,.2,.3]},colour:[255,0,128],
});
const fixed=[-5.5,1.2,1.6];
const defaultPlan=()=>p.plan(fixture());

test('a recommended off-frame prop mark produces valid, unbound take parameters, not a result', () => {
  const x=defaultPlan();
  assert.equal(x.state,'planned');
  assert.equal(x.source,'supplied-geometry');
  assert.equal(x.visualConfirmed,null);
  assert.equal(x.summary.eligible,1);
  assert.equal(x.candidates[0].frame,'outside-frame');
  const next=x.recommendation.takeArguments;
  assert.deepEqual(next.at,[-8,8.8,3.1]);
  assert.equal(Object.hasOwn(next,'camera'),false);
  assert.equal(Object.hasOwn(next,'storyMode'),false);
  assert.deepEqual(x.recommendation.binds,['fresh leased camera ID','explicit offline Story Mode']);
  assert.ok(x.regions.target.areaPx>16 && x.regions.control.areaPx>16);
  assert.equal(practical({GtaError:Error}).globals.practical.plan({...next,camera:5}).state,'planned');
});

test('reject a fixture envelope that can intrude even when its pivot alone fits outside the shot', () => {
  const spec={...fixture(),offsets:[fixed]};
  const valid=p.plan(spec);
  assert.equal(valid.state,'planned');
  const bad=p.plan({...spec,fixture:{min:[-.2,-.2,-.3],max:[1.8,.2,.3]}});
  assert.equal(bad.state,'blocked');
  assert.equal(bad.recommendation,null);
  assert.deepEqual(bad.candidates[0].at,valid.candidates[0].at);
  assert.equal(bad.candidates[0].frame,'in-or-near-frame');
  assert.ok(bad.candidates[0].reasons.includes('fixture-may-enter-frame'));
});

test('reject a keep-out collision and reject distance to the entire control patch, not only its centre', () => {
  const spec={...fixture(),offsets:[fixed]};
  const blocked=p.plan({...spec,keepOut:[{min:[-8.1,8.7,3.05],max:[-7.9,8.9,3.15]}]});
  assert.equal(blocked.state,'blocked');
  assert.ok(blocked.candidates[0].reasons.includes('keep-out 1'));
  const close=p.plan({...spec,control:patch(-5.4)});
  assert.equal(close.state,'blocked');
  assert.ok(close.candidates[0].reasons.includes('control-not-geometrically-separated'));
  assert.ok(close.candidates[0].controlNearM<close.candidates[0].targetFarM);
});

test('the actual analyzer integer crop stays within a perspective patch, not its enclosing rectangle', () => {
  const spec=fixture(), rad=Math.PI/4;
  const r=[Math.cos(rad),Math.sin(rad),0];
  spec.target.right=r;
  const q=p.plan(spec).regions.target;
  assert.equal(q.state,'sample-region');
  const [l,u,h,b]=q.pixels;
  const ty=Math.tan(spec.view.fov*Math.PI/360), tx=ty*640/360;
  for (const [px,py] of [[l,u],[h,u],[h,b],[l,b]]) {
    const ray=[(2*px/640-1)*tx,1,(1-2*py/360)*ty];
    const n=[r[1],-r[0],0];
    const scale=(n[0]*spec.target.center[0]+n[1]*spec.target.center[1])/(n[0]*ray[0]+n[1]);
    const q=[ray[0]*scale-spec.target.center[0],scale-10,ray[2]*scale];
    assert.ok(scale>0);
    assert.ok(Math.abs(q[0]*r[0]+q[1]*r[1])<1,'pixel edge falls off the patch laterally');
    assert.ok(Math.abs(q[2])<1,'pixel edge falls off the patch vertically');
  }
  assert.ok(l<h && u<b);
});

test('no recommendations for overlapping or clipped regions, back faces, or a near-plane sliver', () => {
  const spec=fixture();
  const overlap=p.plan({...spec,control:{...spec.target,center:[-2.7,10.5,1.5]}});
  assert.match(overlap.problems[0],/overlap/); assert.equal(overlap.summary.evaluated,0);
  const touch=p.plan({...spec,control:patch(-.51)});
  assert.match(touch.problems[0],/projections overlap/, 'disjoint ROI interiors still cannot resolve overlapping patch geometry');
  const clipped=p.plan({...spec,target:{...spec.target,center:[-7.5,10,1.5]}});
  assert.equal(clipped.regions.target.state,'clipped-or-too-close-to-frame');
  const reversed=p.plan({...spec,target:{...spec.target,right:[-1,0,0]}});
  assert.equal(reversed.regions.target.state,'back-face');
  const near=p.plan({...spec,target:{...spec.target,center:[0,.04,1.5]}});
  assert.equal(near.regions.target.state,'near-plane');
});

test('rank viable fallback marks after a rejection and keep bounded diagnostics', () => {
  const spec={...fixture(),offsets:[[-5.5,1.2,1.6],[-5.0,2.3,1.6],[0,-3,0]],limit:1,
    keepOut:[{min:[-8.1,8.7,3.05],max:[-7.9,8.9,3.15]}]};
  const report=p.plan(spec);
  assert.equal(report.recommendation.mark,2);
  assert.deepEqual(report.summary,{evaluated:3,eligible:1,omitted:2});
  assert.equal(report.candidates.length,1);
});

test('invalid input, adversarial getters/proxies and excessive grids fail closed without evaluation', () => {
  const spec=fixture();
  let invoked=false;
  const getter={...spec,get view(){invoked=true; throw Error('unexpected');}};
  const proxy=new Proxy(spec,{ownKeys(){invoked=true;throw Error('unexpected');}});
  assert.throws(()=>p.plan(getter),/accessors/);
  assert.throws(()=>p.plan(proxy),/plain data/);
  assert.equal(invoked,false);
  assert.throws(()=>p.plan({...spec,offsets:Array.from({length:25},(_,i)=>[i,0,0])}),/entries/);
  assert.throws(()=>p.plan({...spec,offsets:null}),/entries/);
  assert.throws(()=>p.plan({...spec,offsets:[fixed,fixed]}),/distinct/);
  assert.throws(()=>p.plan({...spec,target:{...spec.target,up:[1,0,0]}}),/perpendicular/);
  assert.throws(()=>p.plan({...spec,colour:[1,1,1]}),/non-grey/);
});

test('MCP stdio exposes geometrically planned and vetoed candidates with no game requests', {timeout:300000}, async () => {
  const name='lamp-layout-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const code='const spec='+JSON.stringify(fixture())+';'+
      'const a=practicalLayout.plan(spec), b=practicalLayout.plan({...spec,offsets:[[0,1,0]]});'+
      'const next=practical.plan({...a.recommendation.takeArguments,camera:5});'+
      'return [a.state,b.state,next.state,a.visualConfirmed,b.recommendation];';
    const r=await call('run',{code});
    const text=r.content.find(x=>x.type==='text').text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),['planned','blocked','planned',null,null]);
    const help=await call('help',{goal:'practicalLayout.plan'});
    assert.match(help.content[0].text,/does not guarantee an untouched control/);
  } finally { close(); }
});
