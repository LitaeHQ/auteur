import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install, checks } from '../../mcp/lang/modules/handoff.mjs';
import { install as continuity } from '../../mcp/lang/modules/continuity.mjs';
import { commandEntry } from '../../mcp/lang/scene-routes.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { ser } from '../../mcp/lang/engine.mjs';

const {handoff} = install({GtaError:Error}).into.game;
const row = (method,result) => ({method,result});
const hidden = 'C:/private/secret';
const survey = (session='a',runtime='game',receivedAtMs=12) => row('world.survey',{
  schema:'auteur.survey/1',source:{op:'world.discover',runtime,session:session.repeat(32),build:35,receivedAtMs},
  query:{radius:12,limit:2,kinds:'all',center:[1,2,3]},me:{kind:'ped',dead:false,id:hidden},
  coverage:{complete:false,engineComplete:true,discarded:0,omitted:7},
  nearby:[{kind:'ped',handle:hidden},{kind:'vehicle',catalogueLabel:hidden}],links:[hidden],
});
const observation = (i,opts={}) => row('capture.observe',{
  via:'helper',state:'captured',requested:1,attached:1,settings:{maxAgeMs:100,region:[0,0,1,1]},
  process:{pid:9779,build:35},frames:[{image:i,index:i+5,clockMs:i*100,requestedMs:i*100-20,receivedMs:i*100+10,
    sha256:String(i).repeat(64),ageMs:8,fresh:true,repeated:false,issues:[],crop:'client',notes:[hidden],
    window:{coveredBy:hidden,hwnd:hidden},camera:{targetEntity:hidden},data:hidden,...opts}],
});
const measure = () => row('capture.colourChange',{state:'measured',issues:[],isolatedGain:true,backToBaseline:true,
  images:[1,2,3], frames:[1,2,3].map(i=>({image:i,clockMs:i*100,sha256:String(i).repeat(64)})),
  applied:{target:{pixels:100,gained:31,drifted:42},control:{pixels:100,gained:1,drifted:3}},
  restoration:{target:{pixels:100,gained:0,drifted:1},control:{pixels:100,gained:0,drifted:0}},
  settings:{rgb:[1,0,1],target:[0,0,.4,.4],control:[.6,.6,1,1],minGain:12,minFraction:.3,maxDrift:.04}});

function conservative(c) {
  assert.equal(c.source,'supplied');
  assert.equal(c.executed,false);
  assert.equal(c.currentState,null);
  assert.equal(c.cleanupConfirmed,null);
  assert.equal(c.semanticVerdict,null);
  assert.ok(!('ok' in c));
  assert.doesNotMatch(JSON.stringify(c),/private|9779|nested too deep/);
  assert.ok(JSON.stringify(ser(c),null,1).length < 14000);
  for (const n of [...c.records.map(r=>r.method), ...c.next.flatMap(x=>x.methods)]) assert.ok(commandEntry(API,n),n);
}

test('limited surveys, mixed sessions, contradictory reports and incomplete cleanup stay separate', () => {
  const c = handoff([survey(),survey('b','simulator',11),
    row('world.changes',{compared:1,notResampled:[hidden],changed:[],newlySeen:[],ambiguous:[],playerChanged:false}),
    row('blocking.take',{state:'completed',ok:true,check:{ok:true,conflicts:[],problems:[]},
      result:{visualConfirmed:true},cleanup:{ok:true,uncertain:true,failed:[hidden]},undo:hidden}),
    row('intent.correct',{state:'partial',ok:false,passed:['a'],failed:[{why:hidden}],undo:hidden,bestAttempt:0,attempts:2}),
    row('intent.undo',{token:hidden,ok:true,undone:[hidden],checked:[],failed:[]}),
    row('game.readiness',{phase:'player-readable',state:'observed',source:'fixture',liveWorldObserved:true,issues:[]}),
  ],{source:'game',revision:'4d6b2b7'});
  conservative(c);
  assert.deepEqual(c.records[0].shown,{ped:1,vehicle:1,object:0});
  assert.equal(c.records[2].notResampled,1);
  assert.equal(c.records[3].cleanup.tokenPresent,true);
  assert.equal(c.records[4].bestAttempt,0);
  assert.equal(c.records[5].checked,0);
  for (const k of ['limited-survey','survey-reused-or-unordered','mixed-session-or-build','mixed-sources',
    'readiness-not-observed','checks-incomplete','cleanup-risk','identity-uncertain','undo-recorded','no-observation-frames'])
    assert.ok(c.gaps.includes(k),k);
  assert.match(c.next[0].check,/Stop/);
});

test('measurements match exact supplied tuples, not just reused attachment numbers or repeated bytes', () => {
  const original = [survey(),observation(1),observation(2),observation(3),measure()];
  const c = handoff(original);
  conservative(c);
  assert.deepEqual(c.records[4].observationRows,[1,2,3]);
  assert.deepEqual(c.records[4].applied.target,{pixels:100,gained:31,drifted:42});
  assert.equal(c.records[4].restoration.control.drifted,0);
  assert.ok(!c.gaps.includes('pixel-counts-incomplete'));
  const forged = measure();
  forged.result.applied.target.gained = 102;
  assert.ok(handoff([...original.slice(0,4),forged]).gaps.includes('pixel-counts-incomplete'));
  assert.ok(!c.gaps.includes('colour-frames-unlinked'));
  assert.doesNotMatch(JSON.stringify(c),/1111111111|aaaaaaaaaa|sha256|hwnd/);
  const replay = handoff([...original,observation(1)]);
  assert.deepEqual(replay.records[4].observationRows,[null,2,3]);
  assert.ok(replay.gaps.includes('frames-reused-or-unordered'));
  assert.ok(replay.gaps.includes('colour-frames-unlinked'));
  for (const patch of [{clockMs:201},{sha256:'f'.repeat(64)},{sha256:hidden}]) {
    const changed = handoff([observation(1),observation(2,patch),observation(3),measure()]);
    assert.deepEqual(changed.records[3].observationRows,[0,null,2]);
    assert.ok(changed.gaps.includes('colour-frames-unlinked'));
  }
  for (const patch of [{fresh:false},{requestedMs:1},{ageMs:Infinity},{crop:'uncertain'},{issues:[hidden]},{repeated:true}]) {
    const c = handoff([observation(1),observation(2,patch),observation(3),measure()]);
    conservative(c);
    assert.ok(c.gaps.includes('unreliable-frame'));
  }
});

test('verified bindings, failed pixel return and pending material cleanup cannot mask one another', () => {
  const colour = measure();
  Object.assign(colour.result,{backToBaseline:false,isolatedGain:false,issues:[hidden]});
  const c = handoff([observation(1),row('materials.palette',{ok:true,state:'verified',isolationConfirmed:true,
    edits:[{target:hidden}],controls:[{handle:hidden}],problems:[],undo:hidden}),observation(2),
    row('materials.undoPalette',{state:'partial',ok:false,pending:[hidden],restored:[],undo:hidden,problems:[hidden]}),
    observation(3),colour,row('coverage.audit',{state:'sampled',source:'provided',complete:true,frames:[{image:1,issue:hidden}],
      beats:[{images:[1],cues:[{image:null}]}]})]);
  conservative(c);
  assert.equal(c.records[1].isolation,true);
  assert.deepEqual(c.records[5].observationRows,[0,2,4]);
  assert.equal(c.records[6].firstMissingBeat,0);
  for (const k of ['pixel-return-unknown','colour-not-isolated','cleanup-risk','coverage-incomplete']) assert.ok(c.gaps.includes(k));
});

test('preserves actual counterexamples and dwell requirements from the continuity analyser, not role names', () => {
  const {analyse} = continuity({GtaError:Error}).globals.continuity;
  const frames = [0,2,0].map((x,i) => ({startMs:100*i,endMs:100*i,poses:{secret:{pos:[x,0,0],rotDeg:[0,0,0]}}}));
  const r = analyse(frames,{always:[{role:'secret',metric:'travelM',max:1}],
    sequence:[{all:[{role:'secret',metric:'travelM',min:2}],holdMs:200}]});
  const c = handoff([row('continuity.analyse',r),row('continuity.watch',{source:'simulator',sampled:2,requested:3,gaps:[1],roles:['secret'],state:'partial'})]);
  conservative(c);
  assert.doesNotMatch(JSON.stringify(c),/secret/);
  assert.deepEqual(c.records[0].firstProblem,{rule:0,metric:'travelM',at:1,value:2,min:null,max:1});
  assert.deepEqual(c.records[0].firstMissingBeat,{beat:0,holdMs:200});
  assert.ok(c.gaps.includes('motion-sampling') && c.gaps.includes('motion-not-established'));
});

test('format 2: keep failed checks alongside passes by invocation and runtime, never credit mentions or old entries', () => {
  const early = '2026-01-02T00:00:00.000Z', late = '2026-02-02T00:00:00.000Z';
  const base = {ok:true,at:early,where:'sim',invoked:['world.survey','world.survey'],methods:['intent.expect']};
  const verification = {format:2,game_build:4,entries:{'intent.expect':{ok:true}},checks:{
    [hidden]:base,later:{...base,ok:false,note:hidden,at:late},other:{...base,where:'game'},
    bad:{...base,at:hidden},absent:{...base,invoked:[]},
  }};
  const c = handoff([survey(),row('intent.expect',{ok:true,passed:['red'],failed:[]})],{revision:'abc1234',verification});
  conservative(c);
  assert.equal(c.tests.revision,null);
  assert.equal(c.tests.unclassified,1);
  assert.deepEqual(c.tests.missing,['intent.expect']);
  assert.deepEqual(c.tests.rows,[{method:'world.survey',where:'sim',passed:1,failed:1,latest:late,lastFailure:late},
    {method:'world.survey',where:'game',passed:1,failed:0,latest:early,lastFailure:null}]);
  for (const k of ['check-build-differs','failed-check','no-matching-check','unclassified-checks']) assert.ok(c.gaps.includes(k));
});

test('rejects unknown methods and unbounded batches without leaking strings, reading getters or invoking callbacks', () => {
  let invoked = false;
  const trap = () => { invoked = true; throw Error(hidden); };
  const proxy = new Proxy({}, {get:trap,getOwnPropertyDescriptor:trap,ownKeys:trap});
  for (const [a,b] of [[[]],[Array(9).fill(survey())],[[row(hidden,{})]],[[proxy]],[[row('intent.expect',proxy)]],
    [[survey()],{revision:hidden}],[[survey()],{source:hidden}],[[survey()],{verification:{format:1}}],[[survey()],proxy]]) {
    assert.throws(() => handoff(a,b),e => /^game.handoff:/.test(e.message) && !e.message.includes(hidden));
  }
  const f = observation(1);
  f.result.frames[0].toJSON = trap;
  Object.defineProperty(f.result.frames[0],'image',{get:trap});
  f.result.frames[0].delta = proxy;
  const c = handoff([f,row('blocking.check',{get roles(){return trap()}, state:hidden, ok:true, problems:[hidden]})]);
  conservative(c);
  assert.ok(c.gaps.includes('unreliable-frame'));
  assert.equal(invoked,false);
});

test('real MCP stdio: discover, process an actual offline survey preflight and analyser, and preserve the card through JSON',
  {timeout:45000}, async () => {
    const name = 'auteur-handoff-' + randomUUID();
    process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(),name);
    process.env.AUTEUR_DATA = join(tmpdir(),name + '-absent');
    process.env.AUTEUR_BENCH = '1';
    const {call,close} = await import('../mcp-call.mjs');
    async function ask(tool,args) {
      const r = await call(tool,args);
      const text = r.content.find(x => x.type === 'text').text;
      assert.ok(!r.isError,text);
      assert.equal(r._meta.requests,0);
      assert.doesNotMatch(text,/\(cut:|nested too deep/);
      return text;
    }
    try {
      assert.match(await ask('help',{goal:'game.handoff'}),/ordered .method,result/);
      assert.match(await ask('run',{code:checks[0].code}),/=> true/);
      const text = await ask('run',{code:`
        const r = await game.readiness("world.survey");
        const frames = [0,2].map((x,i) => ({startMs:i*100,endMs:i*100,poses:{a:{pos:[x,0,0],rotDeg:[0,0,0]}}}));
        const a = continuity.analyse(frames,{always:[{role:"a",metric:"travelM",max:1}]});
        const data = [{method:"game.readiness",result:r},{method:"continuity.analyse",result:a}];
        const p = await observations.open(data);
        return game.handoff(observations.read(p.snapshot));
      `});
      const c = JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
      conservative(c);
      assert.equal(c.records[0].runtime,'unavailable');
      assert.equal(c.records[1].firstProblem.at,1);
      assert.ok(c.gaps.includes('motion-not-established'));
    } finally { close(); }
  });

test('only completed earlier observations ending in the exact measured frame can be linked', () => {
  const a = observation(1), b = observation(2), d = observation(3);
  const batch = observation(1);
  batch.result.frames.push(b.result.frames[0]);
  batch.result.attached = batch.result.requested = 2;
  for (const [rows,at] of [
    [[a,b,measure(),d],2], [[batch,d,measure()],2],
    [[a,observation(2,{fresh:false}),d,measure()],3],
    [[a,b,row('capture.observe',{...d.result,state:'partial'}),measure()],3]
  ]) {
    const c = handoff(rows);
    assert.ok(c.gaps.includes('colour-frames-unlinked'));
    assert.ok(c.records[at].observationRows.includes(null));
  }
});

test('recorded busy resources and observed sequence witnesses survive a separate ready-looking record', () => {
  const {analyse} = continuity({GtaError:Error}).globals.continuity;
  const frames = [0,2,2].map((x,i) => ({startMs:100*i,endMs:100*i,poses:{lead:{pos:[x,0,0],rotDeg:[0,0,0]}}}));
  const r = analyse(frames,{sequence:[{all:[{role:'lead',metric:'travelM',min:2}],holdMs:100}]});
  const ready = {source:'game',phase:'player-readable',state:'observed',liveWorldObserved:true,evidence:{status:{build:35}}};
  const c = handoff([row('game.readiness',{...ready,state:'blocked',issues:[{code:'camera-busy'}, {code:hidden}]}),
    row('game.readiness',{...ready,issues:[]}),row('continuity.analyse',r)]);
  conservative(c);
  assert.ok(c.gaps.includes('busy-at-readiness'));
  assert.deepEqual(c.records[0].busy,['camera-busy']);
  assert.deepEqual(c.records[2].firstWitness,{beat:0,holdMs:100,from:1,to:2});
});
