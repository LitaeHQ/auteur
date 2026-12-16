// Real offline MCP, independent synthetic camera poses and live-compatible timeline.status shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/dolly.mjs';

const fixture = String.raw`
const Bp = ([x,y,z]) => [30-y,15+x,2+z];
const b = blocking.plan({origin:[30,15,2],headingDeg:90,marks:{
  archivist:{offset:[-1.4,.8,0],face:'visitor'},visitor:{offset:[1.4,0,0],face:'archivist'}
}});
const boxes = Object.fromEntries(Object.entries(b.marks).map(([role,mark])=>[role,{
  min:[-.28,-.22,.04],max:[.28,.22,1.86],frame:{pos:mark.pos,rot:[0,0,mark.headingDeg]}
}]));
const move = dolly.plan({boxes,keys:[[0,-9,1],[1.5,-7.5,1.05],[4.5,-6,1]].map((p,i)=>({
    at:i*1.75,pos:Bp(p),target:Bp([0,.25,1.02])})),spline:true,fps:24,margin:.1,minHeight:.25,maxHeight:.38,
  maxSpeedMps:3,maxTurnDegSec:24,maxZoomDegSec:15});
const id='timeline-1', required={id,state:'verified',ok:true,duration:3.5,loop:false,cycles:0};
const clock={playingMs:10000,requestedMs:9990};
const final={...required,seconds:3.5,playback:'completed',endedBy:'completed',clock:{...clock,nowMs:13520,endedMs:13510}};
const samples = [
  [.05,[38.97736,15.02204,3.00079],[.11925,0,90.13686],42.09369],
  [1.75,[37.5,16.5,3.05],[-.21775,0,100.95406],45.789],
  [3.45,[36.02264,19.45413,3.00079],[.14304,0,125.37817],45.789]
].map(([seconds,pos,rot,fov])=>({...required,seconds,playback:'playing',
  clock:{...clock,nowMs:clock.playingMs+seconds*1000+5},
  camera:{exists:true,rendering:true,leaseHeld:true,leaseOwner:id,camId:7,pos,rot,fov}}));
const baseline={samples,final,maxGapMs:1800};
`;


test('actual MCP accepts the archive dolly midpoint and diagnoses stale, held, and out-of-window controls', {timeout:45_000}, async()=>{
  const id = 'auteur-dolly-audit-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\'+id : join(tmpdir(),id);
  process.env.AUTEUR_DATA = join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'dolly.audit'})).content[0].text,/timeline.status/);
    const r = await call('run',{code:fixture+String.raw`
      const replaceMid = f=>[samples[0],f(samples[1]),samples[2]];
      const describe = ({state,matched,mismatched,unresolved,gaps,firstMismatch,firstIssue,largestGap,complete,
        source,executed,visibility,semanticVerdict})=>({state,matched,mismatched,unresolved,gaps,firstMismatch,
        firstIssue,largestGap,complete,source,executed,visibility,semanticVerdict});
      const run = edit=>describe(dolly.audit(move,{...baseline,samples:replaceMid(edit)}));
      return {
        full:describe(dolly.audit(move,baseline)),
        held:run(x=>({...x,camera:samples[0].camera})),
        stale:run(x=>({...x,clock:{...x.clock,nowMs:12000}})),
        outside:run(x=>({...x,clock:{...x.clock,nowMs:13511}})),
        wrongCam:run(x=>({...x,camera:{...x.camera,camId:23}})),
        paused:run(x=>({...x,playback:'paused'})),
        incomplete:describe(dolly.audit(move,{...baseline,final:{...final,playback:'stopped',endedBy:'stop'}})),
        sparse:describe(dolly.audit(move,{...baseline,samples:[samples[1]],maxGapMs:500})),
      };
    `});

    const text = r.content[0].text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    const report = JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(report.full.state,'sampled');
    assert.equal(report.full.complete,true);
    assert.equal(report.full.matched,3);
    assert.equal(report.full.gaps,0);
    assert.equal(report.full.source,'provided');
    assert.equal(report.full.executed,false);
    assert.equal(report.full.visibility,null);
    assert.equal(report.full.semanticVerdict,null);
    assert.equal(report.held.state,'contradicted');
    assert.equal(report.held.firstMismatch.at,1.75);
    assert.ok(report.held.firstMismatch.error.m>2);
    assert.ok(report.held.firstMismatch.error.fov>3.5);
    for (const [k,v] of Object.entries({stale:/stale/,outside:/outside/,wrongCam:/identity/,paused:/playback/})) {
      assert.equal(report[k].state,'inconclusive');
      assert.equal(report[k].matched,2);
      assert.equal(report[k].unresolved,1);
      assert.match(report[k].firstIssue.issue,v);
      assert.equal(report[k].largestGap.ms,3400);
    }
    assert.equal(report.incomplete.state,'inconclusive');
    assert.equal(report.incomplete.complete,false);
    assert.equal(report.sparse.state,'inconclusive');
    assert.equal(report.sparse.gaps,2);
  } finally { close(); }
});

const fresh = () => install({GtaError:Error}).globals.dolly;
const dolly = fresh();
const box = {min:[-.3,-.3,0],max:[.3,.3,2],frame:{pos:[0,0,0],rot:[0,0,0]}};
const spec = { boxes:{lead:box}, keys:[{at:0,pos:[0,-8,1],target:[0,0,1],fov:50},
  {at:1,pos:[0,-5,1],target:[0,0,1],fov:50}] };
const c0 = {playingMs:1000,requestedMs:990};
const base = {id:'t',state:'verified',ok:true,duration:1,loop:false,cycles:0};
const final = {...base,seconds:1,playback:'completed',endedBy:'completed',clock:{...c0,endedMs:2005,nowMs:2010}};
const status = (seconds,rest={})=>({...base,playback:'playing',seconds,clock:{...c0,nowMs:1000+seconds*1000+5},
  camera:{exists:true,rendering:true,leaseHeld:true,leaseOwner:'t',camId:2,
    pos:[0,-8+3*seconds,1],rot:[0,0,0],fov:50,...rest}});

test('bounded row paging does not hide a later mismatch, including camera roll and lens', () => {
  const move = dolly.plan(spec);
  const a = dolly.audit(move,{samples:[status(.12),status(.4,{rot:[0,0,360]}),
    status(.84,{rot:[0,3,-360],fov:51})],final,start:0,limit:1});
  assert.equal(a.state,'contradicted');
  assert.equal(a.matched,2);
  assert.equal(a.mismatched,1);
  assert.equal(a.rows.length,1);
  assert.equal(a.next,1);
  assert.equal(a.firstMismatch.index,2);
  assert.ok(Math.abs(a.firstMismatch.error.deg-3)<1e-8);
  assert.equal(a.firstMismatch.error.fov,1);
  assert.equal(a.gaps,2);
  assert.equal(a.largestGap.after,1);
});

test('missing, reused, unrelated, partial or failed readbacks are not credited', () => {
  const move = dolly.plan(spec);
  for (const [row,why] of [
    [null,/timeline/],[status(.1,{rendering:false}),/pose/],
    [{...status(.1),duration:4},/duration/],[{...status(.1),loop:true},/loop/],
    [{...status(.1),cycles:1},/loop/],[{...status(.1),id:'unrelated'},/timeline/],
    [{...status(.1),clock:{...c0,requestedMs:995,nowMs:1105}},/clock/],
    [{...status(.1),state:'failed'},/pose/],
    [{...status(.1),state:'partial'},/partial/],[status(.6,{leaseOwner:'elsewhere'}),/pose/],
  ]) {
    const r=dolly.audit(move,{samples:[row],final});
    assert.equal(r.state,'inconclusive');
    assert.match(r.firstIssue.issue,why);
  }
  assert.match(dolly.audit(move,{samples:[status(.2),status(.2)],final}).firstIssue.issue,/repeated/);
  assert.match(dolly.audit(move,{samples:[status(.2),status(.1)],final}).firstIssue.issue,/out-of-order/);
  const negative=dolly.audit(move,{samples:[{...status(.55,{pos:[8,8,8]}),state:'partial',ok:false}],final});
  assert.equal(negative.state,'contradicted');
  assert.equal(negative.firstMismatch.at,.55);
});

test('in-between geometry conflicts and final validity stay separate from pose mismatch', () => {
  const original=dolly.plan({...spec,keys:spec.keys.map(({fov,...k})=>k),minHeight:.48,maxHeight:.507,fps:1});
  assert.equal(original.state,'planned');
  const r=dolly.audit(original,{samples:[status(.51)],final});
  assert.equal(r.state,'inconclusive');
  assert.match(r.firstIssue.conflict,/between samples/);
  const move = dolly.plan(spec);
  assert.throws(()=>dolly.audit(structuredClone(move),{samples:[],final}),/original/);
  assert.throws(()=>dolly.audit(move,{samples:new Array(121),final}),/120/);
  assert.throws(()=>dolly.audit(move,{samples:[],final,maxGapMs:Infinity}),/timing/);
  assert.throws(()=>dolly.audit(move,{samples:[],final,limit:100}),/page/);
  const one=dolly.audit(move,{samples:[status(.5)],maxGapMs:1000,final});
  assert.equal(one.matched,1);
  assert.equal(one.state,'inconclusive');
  const noClock=dolly.audit(move,{samples:[status(.5)],final:null});
  assert.equal(noClock.matched,0);
  assert.equal(noClock.complete,false);
  assert.equal(noClock.state,'inconclusive');
});
