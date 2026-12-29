import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api, install } from '../../mcp/lang/modules/dolly.mjs';

const fresh = () => install({ GtaError:Error }).globals.dolly;
const { plan,frame } = fresh();
const box = (x=0) => ({ min:[-.3,-.3,0], max:[.3,.3,2], frame:{pos:[x,0,0],rot:[0,0,0]} });
const key = (at,y,rest={}) => ({ at,pos:[0,y,1],target:[0,0,1],...rest });
const base = { boxes:{lead:box()}, keys:[key(0,-8),key(3,-4,{ease:'smooth'})] };
const close = (x,y) => assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const lenses = result => result.sequence.tracks[0].keys.map(k => k.fov);

test('reject incompatible interpolation even with individually feasible poses; solve after a lens key', () => {
  const size = { ...base,minHeight:.48,maxHeight:.52 };
  const failed = plan({ ...size,keys:[key(0,-8),key(3,-4)] });
  assert.equal(failed.state,'blocked');
  assert.equal(failed.sequence,undefined);
  assert.match(failed.blocked.reason,/interpolation/);
  assert.ok(failed.blocked.at > 0 && failed.blocked.at < 3);
  const move = plan({ ...size,keys:[key(0,-8),key(1.5,-6),key(3,-4)] });
  assert.equal(move.state,'planned');
  assert.equal(move.samples,93); // even subdivision; shared key counted once
  const [a,b,c] = lenses(move);
  assert.ok(a < b && b < c);
  for (let j=0;j<=92;j++) {
    const t = 3*j/92;
    const f = frame(move,t);
    assert.equal(f.state,'predicted');
    const height = f.subjects[0].height;
    // Independent centre-on-axis projection at nearest box face.
    close(height,1/((7.7-t*4/3)*Math.tan(f.view.fov*Math.PI/360)));
    assert.ok(height >= .48-1e-8 && height <= .52+1e-8);
  }
  assert.equal(move.semanticVerdict,null);
  assert.equal(move.visibility,null);
  assert.equal(move.clearance,null);
  assert.equal(move.executed,false);
});

test('solve backward across several segments, retain pins, respect easing and constant-lens constraints', () => {
  const s = { ...base,keys:[key(0,-8,{fov:30}),key(2,-8),key(4,-8),key(6,-8,{fov:90})],
    maxZoomDegSec:10,preferredFov:12 };
  assert.deepEqual(lenses(plan(s)),[30,50,70,90]);
  assert.match(plan({...s,maxZoomDegSec:9.99}).blocked.reason,/zoom limit/);
  const smooth = { ...s,keys:[key(0,-8,{fov:30}),key(2,-8,{ease:'smooth',fov:50})] };
  assert.equal(plan(smooth).state,'blocked');
  const possible = plan({...smooth,maxZoomDegSec:15});
  close(possible.segments[0].zoomDegSec,15);
  close(frame(possible,.5).view.fov,33.125);
  assert.deepEqual(lenses(plan({...base,maxZoomDegSec:0,keys:[key(0,-8),key(3,-4,{fov:60})]})),[60,60]);
  assert.equal(plan({...base,maxZoomDegSec:0,minHeight:.4,maxHeight:.7}).state,'blocked');
});

test('spline uses position only, checks non-key overshoot, and measures instantaneous derivatives', () => {
  const keys = [key(0,-29),key(2,-3),key(4,-3),key(6,-29)];
  assert.equal(plan({...base,keys}).state,'planned');
  const failure = plan({...base,keys,spline:true}).blocked;
  assert.equal(failure.segment,1);
  assert.equal(failure.lowerBy,'lead');
  assert.ok(failure.at > 2 && failure.at < 4);
  const pose = frame(plan({...base,spline:true,keys:[
    key(0,-9),key(1,-8),key(2,-6,{target:[.5,0,1]}),key(3,-4),
  ]}),1.5);
  close(pose.view.pos[1],-7.0625);
  close(pose.speedMps,2.125);
  close(pose.view.target[0],.25);
  const fast = plan({...base,maxSpeedMps:1.9}).blocked;
  assert.equal(fast.metric,'speedMps');
  assert.ok(fast.secondsAtLeast > 3);
  const pan = { ...base,keys:[key(0,-8),key(3,-8,{pos:[8,0,1]})] };
  close(frame(plan(pan),1.5).turnDegSec,2/3*180/Math.PI);
  assert.equal(plan({...pan,maxTurnDegSec:32}).blocked.metric,'turnDegSec');
});

test('fit the whole ensemble, rotated boxes and aspect; reject near-plane corners and ambiguous aim', () => {
  const s = { ...base,boxes:{left:box(-2),right:box(2)}, keys:[key(0,-5),key(2,-5)], aspect:1,preferredFov:10 };
  const fit = plan(s);
  close(fit.segments[0].margin,.05);
  const [left,right] = frame(fit,.5).subjects;
  close(left.left,.05);
  close(right.right,.95);
  assert.ok(lenses(plan({...s,aspect:2}))[0] < lenses(fit)[0]);
  const thin = { ...box(),min:[-2,-.1,0],max:[2,.1,2] };
  const spec = { ...s,boxes:{thin} };
  const initial = plan(spec);
  thin.frame.rot[2]=90;
  assert.notEqual(lenses(plan(spec))[0],lenses(initial)[0]);
  const tooClose = plan({...base, keys:[key(0,-.31),key(1,-3)]});
  assert.match(tooClose.blocked.reason,/near plane/);
  assert.equal(tooClose.blocked.role,'lead');
  assert.match(plan({...base,keys:[key(0,0),key(1,-3)]}).blocked.reason,/aim/);
  const conflict = plan({...s,minHeight:.8}).blocked;
  assert.match(conflict.reason,/no lens fits/);
  assert.ok(conflict.minFov > conflict.maxFov);
});

test('scrubbing catches unsampled failures and is independent of edits to inputs and returned keys', () => {
  const s = { ...base,boxes:{lead:box()},keys:[key(0,-8),key(1,-5)],fps:1,minHeight:.48,maxHeight:.507 };
  const move = plan(s);
  assert.equal(move.samples,5);
  assert.match(frame(move,.51).blocked.reason,/between samples/);
  assert.equal(frame(plan({...s,fps:100}),.51).state,'predicted');
  const before = frame(move,.5);
  s.boxes.lead.frame.pos[0] = 900;
  s.keys[0].target[0] = 900;
  move.sequence.tracks[0].keys[0].pos[0] = 900;
  move.sequence.tracks[0].keys[0].fov = 10;
  assert.deepEqual(frame(move,.5),before);
  assert.throws(() => frame(structuredClone(move),0),/original/);
  assert.throws(() => fresh().frame(move,0),/original/);
  assert.throws(() => frame(move,1.01),/outside/);
});

test('reject malformed or unsupported tracks, sparse arrays, unknown options and unbounded work', () => {
  for (const bad of [{keys:[,key(1,-3)]},{keys:[key(.2,-3),key(1,-3)]},{keys:[key(0,-3),key(0,-3)]},
    {keys:[key(0,-3),key(1,-3,{cut:true})]},{keys:[key(0,-3),key(1,-3,{pos:[,1,1]})]},
    {keys:[key(0,-3),key(1,-3,{target:[0,1,'t']})]},{keys:[key(0,-3),key(1,-3,{ease:'ease'})]},
    {keys:[key(0,-3),key(1,-3,{fov:NaN})]},{keys:[key(0,-3),key(60,-3)],fps:120},
    {boxes:{}},{boxes:{constructor:box()}},{boxes:{lead:{...box(),min:[0,0,3]}}},
    {boxes:{lead:{...box(),frame:{pos:[0,0,0]}}}},{maxHeight:.2,minHeight:.4},{fps:.1},{margin:.5},
    {aspect:0},{spline:1},{maxZoomDegSec:-1},{maxTurnDegSec:Infinity},{maxSpeedMps:0},{execute:true}])
    assert.throws(() => plan({...base,...bad}),/dolly:/);
  const keys = Array.from({length:16},(_,i) => key(i*Math.PI,-6,{
    pos:[Math.sin(i),-6.123456789012345,1.123456789012345],target:[Math.cos(i),.123456789012345,1.123456789012345],
  }));
  const r = plan({...base,keys});
  assert.equal(r.state,'planned');
  assert.ok(JSON.stringify(r,null,2).length < 14000);
});

test('real disconnected MCP: discover the dolly calls, run examples and documented lens correction', {timeout:300000}, async () => {
  const name = 'auteur-dolly-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call,close } = await import('../mcp-call.mjs');
  try {
    async function run(code) {
      const r = await call('run',{code});
      const text = r.content.find(x => x.type === 'text').text;
      assert.ok(!r.isError,text);
      assert.equal(r._meta.requests,0);
      return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    }
    for (const entry of api) {
      const r = await call('help',{goal:entry.name});
      assert.ok(r.content[0].text.includes(entry.sig),r.content[0].text);
      const result = await run(entry.example);
      assert.equal(result.state,{ 'dolly.plan':'planned', 'dolly.frame':'predicted', 'dolly.audit':'inconclusive' }[entry.name]);
      assert.equal(result.executed,false);
      assert.equal(result.visibility,null);
    }
    const demo = readFileSync(new URL('../../docs/dolly.md',import.meta.url),'utf8').split('```js')[1].split('```')[0];
    const result = await run(demo);
    assert.match(result.conflict.reason,/interpolation/);
    assert.equal(result.halfway.state,'predicted');
    assert.equal(result.sequence.tracks[0].keys.length,3);
  } finally { close(); }
});
