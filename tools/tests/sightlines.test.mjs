import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, checks, install } from '../../mcp/lang/modules/sightlines.mjs';
import { install as spatialInstall, toLocal, axesFromRotation } from '../../mcp/lang/modules/spatial.mjs';

class Entity { constructor(handle) { this.handle = handle; } }
const {compare} = install({Entity,GtaError:Error}).globals.sightlines;
const box = (y=10,rot=[0,0,0]) => ({min:[-1,-1,-1],max:[1,1,1],frame:{pos:[0,y,0],rot}});
const view = (x=0,y=0) => ({pos:[x,y,0],target:[0,10,0],fov:60});
const subject = new Entity('0x1:0xA');
const pane = new Entity('0x2:0xB');

test('compare box depth along each sample, not mere rectangle overlap',async () => {
  const snapshot = {...box(),entity:subject};
  for (const [y,status] of [[5,'ahead'],[20,'deeper'],[10,'overlap'],[0,'at-lens'],[-5,'miss']]) {
    const r = await compare(snapshot,[view()],{through:box(y)});
    assert.equal(r.source,'supplied');
    assert.equal(r.state,'planned');
    assert.equal(r.semanticVerdict,null);
    assert.equal(r.rays,0);
    assert.deepEqual(r.reviewOrder,status === 'ahead' ? [0] : []);
    assert.deepEqual(r.views[0].samples.map(p => p.layer),status === 'deeper' ? [status,...Array(4).fill('miss')] : Array(5).fill(status));
    assert.deepEqual(r.views[0].samples[0],{uv:[0.5,0.5],depthM:9,layer:status,result:'not-probed'});
  }
  const r = await compare(snapshot,[view(),view(0,6),view(0,8),view(0,9),{...view(),target:[0,-1,0]}]);
  assert.deepEqual(r.reviewOrder,[1,0]);
  assert.deepEqual(r.views.map(v => v.frame),['inside','inside','clipped','near-plane','outside']);
  assert.equal(r.views[2].samples.length,5);
  assert.equal(r.state,'partial');
});

test('projected samples back-project to rotated front faces, even for narrow, slanted boxes',async () => {
  for (const angle of [0,25,45,60,90,120,165,180,270]) {
    const b = {...box(10,[17,angle,9]),min:[-1,-0.5,-0.1],max:[1,0.5,0.1]};
    const f = {...b.frame,...axesFromRotation(b.frame.rot)};
    const {samples} = (await compare(b,[view()],{aspect:1})).views[0];
    assert.equal(samples.length,5);
    assert.equal(new Set(samples.map(p => String(p.uv))).size,5);
    for (const {uv:[u,v],depthM} of samples) {
      const d = [(2*u-1)/Math.sqrt(3),1,(1-2*v)/Math.sqrt(3)];
      const local = toLocal(f,d.map(n => depthM*n/Math.hypot(...d)));
      assert.ok(local.every((x,k) => x >= b.min[k]-0.00005 && x <= b.max[k]+0.00005));
      assert.ok(local.some((x,k) => Math.abs(Math.abs(x)-b.max[k]) < 0.00005));
    }
  }
});

test('a distant sliver with indistinguishable probes cannot have five supporting samples',async () => {
  const b = {...box(2000),min:[-0.00005,-1,-1],max:[0.00005,1,1]};
  const r = await compare(b,[view()]);
  assert.equal(r.views[0].samples[0].why,'precision');
  assert.equal(r.state,'partial');
  assert.deepEqual(r.reviewOrder,[]);
  const f = fixture();
  const offscreen = await f.compare(subject,[{...view(),target:[0,-2,0]}]);
  assert.equal(offscreen.rays,0);
  assert.equal(offscreen.state,'partial');
});

const miss = () => ({hit:false});
function hit(ray,entity,ratio=0.5) {
  const {from,to} = ray;
  const pos = from.map((n,k) => n+(to[k]-n)*ratio);
  return {hit:true,entity,pos,distanceM:Math.hypot(...pos.map((n,k) => n-from[k]))};
}

// Real spatial.box, scaled descriptors, simulator rotation units and ray
// requests; stand in only for native.batch and the addon request endpoint.
function fixture(reply=miss) {
  const hello = {pid:100,instance:'example',simulator:true,game_build:1};
  const E = {bridge:{hello:{...hello}}}, s = {h:hello};
  const shapes = new Map([[subject.handle,box()],[pane.handle,box(5)]]);
  const reads = [], probes = [];
  const globals = { native:{ batch:async calls => {
    const handle = calls[0][1].handle, b = shapes.get(handle);
    reads.push(handle);
    return [b.model ?? 17,{bufs:[{floats:b.min},{floats:b.max}]},b.frame.pos,b.frame.rot,3,true];
  }} };
  globals.spatial = spatialInstall({globals,s,GtaError:Error}).globals.spatial;
  const req = async (op,body) => {
    assert.equal(op,'world.raycast');
    assert.deepEqual(Object.keys(body).sort(),['flags','from','ignore','to']);
    assert.equal(body.flags,'all');
    probes.push(body);
    const lengthM = Math.hypot(...body.to.map((n,i) => n-body.from[i]));
    const out = reply(body,probes.length);
    return {ok:true,state:'verified',value:{collisionLoaded:true,flags:95,lengthM,...out},...out?.override};
  };
  return {shapes,E,reads,probes,...install({E,s,globals,req,Entity,handleOf:e => e.handle,GtaError:Error}).globals.sightlines};
}

test('a centre miss does not hide a collision near an edge; the other view gets priority',async () => {
  const f = fixture((ray,i) => i === 3 ? hit(ray,'0x3:0x4') : miss());
  const r = await f.compare({entity:subject,scale:0.5},[view(),view(0,-2)]);
  assert.equal(r.source,'simulator');
  assert.equal(r.state,'sampled');
  assert.equal(r.rays,10);
  assert.equal(r.boundsStable,true);
  assert.deepEqual(r.estimatedScales,[0.5]);
  assert.deepEqual(r.reviewOrder,[1]);
  assert.deepEqual(r.views[0].samples.map(p => p.result),['miss','miss','intercept','miss','miss']);
  assert.equal(r.views[0].samples[2].by,'0x3:0x4');
  assert.deepEqual(f.probes[0].to,[0,9.47,0]);
  assert.ok(f.probes.every(p => p.ignore === subject.handle));
});

const through = {through:pane};
const via = ray => ray.ignore === subject.handle ? hit(ray,'0x0002:0xb') : miss();
test('paired probes distinguish an expected foreground from a second obstacle and a missing collider',async () => {
  const f = fixture((ray,i) => i === 12 ? hit(ray,null,0.8) : i > 20 ? miss() : via(ray));
  const clearance = {clear:false,line:'approach',by:pane.handle};
  const r = await f.compare(subject,[{...view(),clearance},view(),view()],through);
  assert.equal(r.rays,25);
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.views[0].clearance,false);
  assert.equal(r.views[0].expectedApproach,true);
  assert.deepEqual(r.reviewOrder,[0]);
  const sample = i => r.views[i].samples[0];
  assert.equal(sample(0).result,'layer-only');
  assert.equal(sample(1).result,'layer-plus');
  assert.equal(sample(1).by,null);
  assert.ok(sample(1).hitM > sample(1).layerM);
  assert.equal(sample(2).layer,'ahead');
  assert.equal(sample(2).result,'miss');
  for (let i=0;i<20;i+=2)
    assert.deepEqual(f.probes[i+1],{...f.probes[i],ignore:pane.handle});
  const blocked = await fixture(via).compare(subject,[{...view(),clearance:{...clearance,line:'x'}}],through);
  assert.deepEqual(blocked.reviewOrder,[]);
});

test('unknowns or contradictory evidence never become miss votes',async () => {
  const cases = [
    () => ({hit:false,collisionLoaded:null}), () => ({hit:false,flags:1}), () => ({hit:false,lengthM:100}),
    () => ({hit:false,override:{state:'partial'}}), () => ({hit:false,override:{ok:false}}),
    () => ({hit:false,pos:[1,2,3]}),() => ({hit:false,override:{warnings:['unknown']}}),
    () => ({hit:'false'}), () => ({hit:true}), r => hit(r,subject.handle),
    r => hit(r,pane.handle,0.1), r => hit(r,'invalid'),r => hit(r,'0x0:0x0'),
    r => ({...hit(r,pane.handle),pos:[10,5,0]}),r => hit(r,null,1.3),
  ];
  for (const bad of cases) {
    const f = fixture((ray,i) => i === 1 ? bad(ray) : via(ray));
    const r = await f.compare(subject,[view()],through);
    assert.equal(r.state,'partial',String(bad));
    assert.equal(r.views[0].samples[0].result,'unknown');
    assert.deepEqual(r.reviewOrder,[]);
  }
  const f = fixture((ray,i) => i === 2 ? hit(ray,pane.handle) : via(ray));
  const r = await f.compare(subject,[view()],through);
  assert.equal(r.views[0].samples[0].why,'invalid-entity');
  assert.deepEqual(r.reviewOrder,[]);
});

test('the subject and layer are bounded by pose and model checks; abort on process changes',async () => {
  for (const who of [subject,pane]) for (const drift of [false,true]) {
    const f = fixture((ray,i) => {
      if (i===6) {
        const b = f.shapes.get(who.handle);
        if (drift) b.frame.pos[0] += 0.03;
        else b.model = 23;
      }
      return via(ray);
    });
    const r = await f.compare(subject,[view()],through);
    assert.equal(r.boundsStable,false);
    assert.equal(r.state,'partial');
    assert.deepEqual(r.reviewOrder,[]);
    assert.deepEqual(f.reads,[subject.handle,pane.handle,subject.handle,pane.handle]);
  }
  const f = fixture(() => { f.E.bridge.hello.instance = 'restart';return miss(); });
  await assert.rejects(f.compare(subject,[view()]),/session changed/);
  assert.equal(f.probes.length,1);
});

test('reject invalid combinations before reading anything; the largest paired report fits MCP',async () => {
  const f = fixture(via);
  for (const [a,b,c] of [
    [subject,[]],[subject,[,]],[subject,Array(9).fill(view())],[subject,[{...view(),roll:30}]],
    [subject,[{...view(),pos:[0,10,1]}]], [subject,[{...view(),target:[0,0,NaN]}]],
    [subject,[view()],{aspect:0}],[subject,[view()],{ignore:pane}],[subject,[view()],{through:box()}],
    [subject,[view()],{through:new Entity('0x001:0xa')}], [box(),[view()],through],
    [{...box(),min:[-1,,-1]},[view()]], [{entity:subject,scale:0},[view()]],
  ]) await assert.rejects(f.compare(a,b,c));
  assert.equal(f.reads.length+f.probes.length,0);
  const max = fixture(ray => ray.ignore === pane.handle ? hit(ray,'0x1111111111111111:0x2222222222222222',0.8) : via(ray));
  const r = await max.compare(subject,Array(8).fill(view()),through);
  assert.equal(r.rays,80);
  assert.ok(JSON.stringify(r,null,1).length < 14000,JSON.stringify(r,null,1).length.toString());
});

test('real stdio MCP: discover, replay and compare candidate views without the game', {timeout:300000}, async () => {
  const name = 'auteur-sight-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call,close } = await import('../mcp-call.mjs');
  try {
    const help = await call('help',{goal:api[0].name});
    assert.ok(help.content[0].text.includes(api[0].sig),help.content[0].text);
    async function run(code) {
      const r = await call('run',{code});
      const text = r.content.find(x => x.type === 'text').text;
      assert.ok(!r.isError,text);
      assert.equal(r._meta.requests,0);
      return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    }
    assert.equal(await run(checks[0].code),true);
    const demo = readFileSync(new URL('../../docs/sightlines.md',import.meta.url),'utf8').split('```js')[1].split('```')[0];
    const r = await run(demo);
    assert.deepEqual(r.reviewOrder,[0]);
    assert.equal(r.views[1].samples[0].layer,'miss');
    assert.equal(r.rays,0);
    assert.equal(r.semanticVerdict,null);
  } finally { close(); }
});
