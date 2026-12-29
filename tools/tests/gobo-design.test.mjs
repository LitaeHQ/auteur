import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/gobo_design.mjs';

const make=(opts={})=>install({GtaError:Error,...opts}).globals.gobo;
const spec={
  light:[0,0,0],gate:{origin:[0,2,0],u:[1,0,0],v:[0,0,1],size:[2,2]},
  receiver:{origin:[0,8,0],u:[.8,.6,0],v:[0,0,1],size:[7,4]},
  loops:[
    {id:'outer',points:[[-2,-1],[2,-1],[2,1],[-2,1]]},
    {id:'window',points:[[-.5,-.4],[.5,-.4],[.5,.4],[-.5,.4]]},
  ],
  checks:[
    {id:'logo',at:[1.2,.25],want:'open'},
    {id:'window',at:[0,0],want:'closed'},
    {id:'outside',at:[2.35,0],want:'closed'},
  ],
  lamps:[{id:'left',at:[-.04,0,0]},{id:'right',at:[.04,0,0]}],
};
const counters=rows=>rows.map(r=>[r.id,r.checks.map(q=>q.status)]);

test('inverse-project an oblique graphic with a hole; geometry, not lit pixels',()=>{
  const g=make(),p=g.plan(spec);
  assert.equal(p.state,'planned');
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
  assert.equal(p.vertexErrorM,0);
  assert.equal(p.stencil[0].points[0][0],-.4705882);
  assert.equal(p.stencil[0].points[1][0],.3478261);
  assert.equal(p.stencil[1].points.length,4);
  assert.deepEqual(counters(p.audit.checks),[
    ['logo',['open','open','open']],['window',['closed','closed','closed']],['outside',['closed','closed','closed']],
  ]);
});

test('a displaced lamp can leak through the same gate; no silent retune or SVG export for a failed design',()=>{
  const g=make(),p=g.plan(spec);
  const a=g.audit(p,{checks:[spec.checks[1]],lamps:[{id:'spill',at:[.35,0,0]}]});
  assert.equal(a.state,'outside');
  assert.deepEqual(counters(a.checks),[['window',['closed','open']]]);
  const b=g.plan({...spec,lamps:[{id:'spill',at:[.35,0,0]}]});
  assert.equal(b.state,'blocked');
  assert.equal(b.reason,'witness_mismatch');
  assert.throws(()=>g.svg(b),/passing supplied/);
  assert.deepEqual(g.svg(p,{view:'receiver'}).svg.match(/<path[^>]+d="([^"]+)/)[1],
    'M1.5,3 L5.5,3 L5.5,1 L1.5,1 Z M3,2.4 L4,2.4 L4,1.6 L3,1.6 Z');
  assert.notEqual(g.svg(p,{view:'receiver',lamp:'right'}).svg,g.svg(p,{view:'receiver'}).svg);
});

test('boundary and off-gate checks are unknown, not dark',()=>{
  const g=make(),p=g.plan(spec);
  const b=g.audit(p,{checks:[{id:'edge',at:[-.5,0],want:'closed'}],lamps:[]});
  assert.equal(b.state,'outside');
  assert.equal(b.checks[0].checks[0].status,'boundary');
  const c=g.audit(p,{checks:[spec.checks[1]],lamps:[{id:'far',at:[1.6,0,0]}]});
  assert.equal(c.checks[0].checks[1].status,'unresolved');
  assert.equal(c.checks[0].checks[1].why,'ray_misses_gate');
});

test('gate fit, scale collapse, ray order and grazing are honest blockers',()=>{
  const g=make();
  const tight=g.plan({...spec,gate:{...spec.gate,size:[.8,2]}});
  assert.equal(tight.reason,'outside_gate_margin');
  assert.equal(tight.stencil,null);
  assert.equal(g.plan({...spec,gate:{...spec.gate,origin:[0,10,0]}}).reason,'invalid_ray_order');
  assert.equal(g.plan({...spec,gate:{...spec.gate,origin:[.01,2,0],u:[0,1,0]},minIncidence:.9}).reason,'grazing_ray');
  assert.equal(g.plan({...spec,gate:{...spec.gate,origin:[0,.000001,0]},gateMarginM:0}).reason,'collapsed_stencil');
});

test('reject intersecting rings, self-crosses, coincident marks, skewed planes and evaluated inputs',()=>{
  const g=make();
  const overlap={id:'bad',points:[[1,0],[2.25,0],[2.25,.25],[1,.25]]};
  assert.throws(()=>g.plan({...spec,loops:[...spec.loops,overlap]}),/touch or cross/);
  const self={id:'bad',points:[[-2,-1],[1,.8],[-1,1],[2,-.8]]};
  assert.throws(()=>g.plan({...spec,loops:[self]}),/self-intersecting|empty polygon/);
  const fold={id:'bad',points:[[-2,-1],[1,-1],[0,-1],[2,1],[-2,1]]};
  assert.throws(()=>g.plan({...spec,loops:[fold]}),/folded/);
  assert.throws(()=>g.plan({...spec,gate:{...spec.gate,u:[1,0,.1]}}),/unit vectors|plane/);
  assert.throws(()=>g.plan({...spec,checks:[spec.checks[0],{...spec.checks[0],id:'b',want:'closed'}]}),/unique/);
  assert.throws(()=>g.plan({...spec,checks:spec.checks.slice(1)}),/opening/);
  let touched=0;
  assert.throws(()=>g.plan({...spec,get gate(){touched++;return spec.gate;}}),/computed/);
  assert.equal(touched,0);
});

test('one vector output is immutable by editing its displayed stencil or supplying a foreign receipt',()=>{
  let context={};
  const g=make({E:{als:{getStore:()=>context}}}), p=g.plan(spec);
  const f=g.svg(p);
  assert.equal(f.state,'drawn');
  assert.match(f.svg,/fill-rule="evenodd"/);
  assert.doesNotMatch(f.svg,/script|<image/);
  p.stencil[0].points[0][0]=200;
  p.gateSize[1]=100;
  p.audit.checks[0].checks[0].stencil[0]=10;
  assert.equal(g.svg(p).svg,f.svg);
  assert.throws(()=>g.svg({...p}),/original/);
  context={};
  assert.throws(()=>g.svg(p),/this script/);
});

test('actual disconnected MCP plans, guards and emits SVG path geometry',{timeout:300000},async()=>{
  const token='gobo-offline-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const h=await call('help',{goal:'gobo.plan'});
    assert.match(h.content[0].text,/gobo\.plan/);
    const r=await call('run',{code:`
const s=${JSON.stringify(spec)},p=gobo.plan(s);
return {state:p.state, contour:p.stencil,visual:p.visualConfirmed,
  center:gobo.audit(p,{checks:[s.checks[1]],lamps:[{id:"spill",at:[.35,0,0]}]}).checks[0],
  v:gobo.svg(p,{view:"receiver",lamp:"right"})};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(v.state,'planned');
    assert.equal(v.visual,null);
    assert.equal(v.contour.length,2);
    assert.equal(v.center.ok,false);
    assert.equal(v.center.checks[1].status,'open');
    assert.match(v.v.svg,/M[\s\S]+Z M[\s\S]+Z" fill="#f3f5f7" fill-rule="evenodd"/);
  } finally { close(); }
});
