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

test('a remaining temporary swatch or a failed rollback requires reconciliation even without an undo token', () => {
  const verified = {ok:true,state:'verified',pending:[],problems:[],restored:[hidden],undo:null};
  const base = {ok:false,state:'partial',isolationConfirmed:false,edits:[],controls:[],problems:[hidden],undo:null};
  for (const result of [{...base,temporarySource:hidden,rollback:verified},
    {...base,rollback:{...verified,ok:false,problems:[hidden]}}]) {
    const c = handoff([row('materials.palette',result)]);
    conservative(c);
    assert.ok(c.gaps.includes('cleanup-risk'));
    assert.equal(c.records[0].temporarySourcePresent,!!result.temporarySource);
    assert.equal(c.records[0].rollback.problems,result.rollback.problems.length);
    assert.match(c.next[0].check,/Stop/);
    assert.doesNotMatch(JSON.stringify(c),/private/);
  }
  assert.ok(!handoff([row('materials.palette',{...base,state:'failed',rollback:verified})]).gaps.includes('cleanup-risk'));
  const r = row('intent.correct',{...base,failed:[],passed:['sample'],rounds:Array(65).fill({unrecorded:[]})});
  const bounded = handoff([r]);
  assert.equal(bounded.records[0].cleanup,null);
  assert.ok(bounded.gaps.includes('cleanup-risk'));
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
  const gap = analyse(frames,{maxGapMs:50,always:[
    {role:'secret',metric:'travelM',max:3},{role:'secret',metric:'travelM',max:1},
  ]});
  assert.equal(gap.always[0].state,'inconclusive');
  const contradicted = handoff([row('continuity.analyse',gap)]);
  assert.equal(contradicted.records[0].state,'contradicted');
  assert.deepEqual(contradicted.records[0].firstProblem,{rule:1,metric:'travelM',at:1,value:2,min:null,max:1});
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
  {timeout:300000}, async () => {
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
      const scopedText = await ask('run',{code:`
        const rehearsal = anim.rehearse({duration:5,actors:['lead'],
          cues:Array.from({length:13},(_,i)=>({at:i*.25,actor:'lead',scenario:i%2?'reply':'talk'}))});
        const e = coverage.edit({
          boxes:{lead:{min:[-.3,-.3,0],max:[.3,.3,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},
          views:[{pos:[0,-4,1],target:[0,0,1],fov:45}],
          beats:[{at:0,roles:['lead']},{at:3.5,roles:['lead']},{at:4,roles:['lead']}],
          rehearsal
        });
        const pass = coverage.samplePlan(e,{maxImages:12,cueWindowMs:150}).passes[1];
        const clock = {playingMs:1000,endedMs:6000};
        const audit = windows => {
          const frames = windows.map((w,i)=>{
            const at = clock.playingMs + w.fromMs + 35;
            return {image:i+1,index:i+11,clockMs:at,requestedMs:at-10,receivedMs:at+5,ageMs:2,
              window:{hwnd:10,minimized:false},sourceWidth:1920,sourceHeight:1080,crop:'client',
              fresh:true,issues:[],camera:{status:'verified',camId:3,rendering:true,exists:true,pos:[0,-4,1],rot:[0,0,0],fov:45}};
          });
          return coverage.audit(e,{clock,pass,observation:{state:'captured',via:'helper',
            process:{pid:12,build:10},settings:{maxAgeMs:250},requested:frames.length,attached:frames.length,frames}});
        };
        const good = audit(pass.windows);
        const missing = audit(pass.windows.slice(0,2));
        const p = await observations.open([{method:'coverage.audit',result:good}]);
        const saved = game.handoff(observations.read(p.snapshot),{source:'fixture'});
        const failed = game.handoff([{method:'coverage.audit',result:missing}],{source:'fixture'});
        return {total:e.evidence.minImages,saved,failed};
      `});
      const {total,saved,failed} = JSON.parse(scopedText.slice(scopedText.indexOf('=> ')+3,scopedText.lastIndexOf('\n(')));
      assert.equal(total,15);
      conservative(saved); conservative(failed);
      assert.deepEqual(saved.records[0],{method:'coverage.audit',runtime:'provided',state:'pass_sampled',scope:'pass',
        passIndex:1,passCount:2,evidence:{minImages:3,matchedWindows:3,maxImages:12},frames:3,badFrames:0,beats:3,firstMissingBeat:null});
      assert.ok(saved.gaps.includes('coverage-subset-only'));
      assert.ok(!saved.gaps.includes('coverage-incomplete') && !saved.gaps.includes('report-incomplete'));
      assert.equal(failed.records[0].state,'inconclusive');
      assert.equal(failed.records[0].firstMissingBeat,2);
      assert.deepEqual(failed.records[0].evidence,{minImages:3,matchedWindows:2,maxImages:12});
      assert.ok(failed.gaps.includes('coverage-subset-only') && failed.gaps.includes('coverage-incomplete'));
      const cleanupText = await ask('run',{code:`
        let x = 0;
        const r = await intent.correct([{name:'privateSample',read:()=>x,want:1,fix:()=>{x=1}}],
          {keepBest:true,settleMs:0,maxAttempts:1});
        return game.handoff([{method:'intent.correct',result:r}],{source:'fixture'});
      `});
      const cleanup = JSON.parse(cleanupText.slice(cleanupText.indexOf('=> ')+3,cleanupText.lastIndexOf('\n(')));
      conservative(cleanup);
      assert.equal(cleanup.records[0].failed,0);
      assert.equal(cleanup.records[0].tokenPresent,false);
      assert.deepEqual(cleanup.records[0].cleanup,{rounds:1,unrecorded:1,failedRollbacks:1,rollbackProblems:2});
      assert.ok(cleanup.gaps.includes('cleanup-risk'));
      assert.match(cleanup.next[0].check,/Stop/);
      assert.doesNotMatch(cleanupText,/privateSample/);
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

test('authoring cards separate stage stop, pose rollback, removal, and lamp absence', () => {
  const prop = {ok:false,posErrorM:.36,yawErrorDeg:8,levelErrorDeg:0,handle:hidden,pos:[100,200,300]};
  const stage = row('stage.motionTake',{ok:false,state:'failed',source:'simulator',timeline:'timeline-7',
    tag:hidden,reason:hidden,plan:{models:{privateModel:hidden},moves:[{beat:1},{beat:2},{beat:3}]},baseline:{ok:true},
    beats:[{beat:1,ok:true,firstS:1,lastS:1.2},{beat:2,ok:false,firstS:2,lastS:2.2,poses:{privateModel:prop}}],
    cleanup:{ok:false,status:'incomplete',timelineStopped:true,baselineRestored:false,restoration:{privateModel:prop},
      removed:[hidden],uncertain:[hidden],cameraIdle:true}});
  const practical = row('practical.take',{ok:false,state:'partial',source:'game',stage:{positionRead:true,id:hidden},
    frames:[{phase:'off',image:1,clockMs:10},{phase:'colour',image:2,clockMs:20},{phase:'off',image:3,clockMs:30}],
    measurement:{state:'measured',score:.44,isolatedGain:true,backToBaseline:false},
    cleanup:{ok:false,state:'unconfirmed',undo:hidden,take:hidden,receipt:{id:hidden}}});
  const c = handoff([stage,practical]);
  conservative(c);
  assert.doesNotMatch(JSON.stringify(c),/privateModel|timeline-7|100,200,300/);
  assert.equal(c.records[0].firstMissingBeat,3);
  assert.deepEqual(c.records[0].firstFailedBeat,{beat:2,firstS:2,lastS:2.2,
    problem:{prop:0,posErrorM:.36,yawErrorDeg:8,levelErrorDeg:0}});
  assert.deepEqual(c.records[0].cleanup,{ok:false,status:'incomplete',timelineReceiptPresent:true,timelineStopped:true,baselineRestored:false,
    removed:1,uncertain:1,cameraIdle:true,restoreProblem:{prop:0,posErrorM:.36,yawErrorDeg:8,levelErrorDeg:0}});
  assert.equal(c.records[1].cleanup.scopedUndoPresent,true);
  assert.ok(c.gaps.includes('cleanup-risk') && c.gaps.includes('pixel-return-unknown') && c.gaps.includes('mixed-sources'));
  assert.match(c.next[0].check,/Stop before retrying/);
});

test('blocked no-write lamp does not invent cleanup; ordered phases and unknown absence cannot pass', () => {
  const base = {ok:false,state:'blocked',source:'simulator',frames:[],cleanup:{ok:true,state:'not-needed'}};
  const c = handoff([row('practical.take',base)]);
  conservative(c);
  assert.ok(c.gaps.includes('practical-light-unconfirmed') && !c.gaps.includes('cleanup-risk'));
  const lab = {ok:true,state:'measured',source:'game',stage:{positionRead:true},
    frames:[{phase:'off',image:1,clockMs:1},{phase:'colour',image:2,clockMs:2},{phase:'off',image:3,clockMs:3}],
    measurement:{state:'measured',score:.54,isolatedGain:true,backToBaseline:true},cleanup:{state:'verified-absent',ok:true}};
  assert.ok(!handoff([row('practical.take',lab)]).gaps.includes('practical-light-unconfirmed'));
  lab.frames[2].clockMs = 2;
  const reusable = handoff([row('practical.take',lab)]);
  assert.equal(reusable.records[0].firstMissingOrInvalidPhase,2);
  assert.ok(reusable.gaps.includes('practical-light-unconfirmed'));
  lab.cleanup.state = 'not-needed';
  assert.ok(handoff([row('practical.take',lab)]).gaps.includes('cleanup-risk'));
});

test('layout geometry, build readback and independent deletion are not the same receipt', () => {
  const c = handoff([row('setLayout.export',{state:'ready',ok:true,spec:{root:{name:hidden},parts:[{model:hidden}]},
    omitted:[hidden],estimateNames:[],reasons:[]}),
    row('prefab.build',{report:{state:'partial',ofParts:2,made:2,attached:0,settings:{mismatched:1,sentNoGetter:1},
      parts:[{made:true,exists:true},{made:true,exists:true,attach:{toParent:false,posErrorM:1.42,reason:hidden}}]}}),
    row('Assembly.delete',{assembly:hidden,state:'verified',ok:true,deleted:2,left:[]}),
    row('Assembly.delete',{assembly:hidden,state:'partial',ok:true,deleted:1,left:[hidden]}),
  ],{source:'fixture'});
  conservative(c);
  assert.equal(c.records[0].omitted,1);
  assert.deepEqual(c.records[1].firstProblem,{part:1,exists:true,posErrorM:1.42});
  assert.equal(c.records[2].left,0);
  assert.equal(c.records[3].left,1);
  for (const k of ['set-model-only','set-props-omitted','materialized-set-unconfirmed','assembly-cleanup-unlinked','cleanup-risk'])
    assert.ok(c.gaps.includes(k),k);
});

test('real disconnected MCP packages authored scenes and preserves disagreement and bounded check history', {timeout:300000}, async () => {
  const name = 'auteur-authoring-handoff-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs?authoring-handoff');
  const code = `
    const input={anchors:{privateAnchor:{pos:[100,200,300]}},
      assets:{base:{model:"private_stand",source:"model",box:{min:[-.5,-.5,0],max:[.5,.5,1]}},
        fake:{label:"private_model_label",source:"placeholder",box:{min:[-1,-1,0],max:[1,1,1]}}},
      props:{base:{asset:"base",anchor:"privateAnchor",offset:[0,0,0]},
        fake:{asset:"fake",anchor:"privateAnchor",offset:[4,0,0]}}};
    const conflicting = JSON.parse(JSON.stringify(input));
    conflicting.props.fake.offset = [0,0,0];
    const layout=setLayout.plan(conflicting), exported=setLayout.export(input,{omitPlaceholders:true});
    const {spec} = blocking.walkPlan({role:"privateActor",from:[0,0,0],to:[2,0,0]});
    const walk = blocking.walkCheck(spec,[0,3].map((x,i)=>({startMs:i*200,endMs:i*200+5,
      poses:{privateActor:{pos:[x,0,0],rotDeg:[0,0,0]}}})));
    const slate = composition.plan({durationMs:2000,lanes:[{id:"privateTravel",kind:"travel",role:"privateActor",spanMs:[0,2000],metres:4},
      {id:"privateHold",kind:"hold",role:"privateOther",spanMs:[0,1500],metres:.1},
      {id:"privateVisual",kind:"visual",role:"privateOther",spanMs:[0,1500]}],
      together:[{lanes:["privateTravel","privateHold","privateVisual"],minMs:1000}]});
    const late = composition.audit(slate,{clock:{startMs:10000,endMs:12000},poses:slate.windows.map(({spanMs:[a,b]})=>{
      const t=(a+b)/2; return {startMs:10000+t-1,endMs:10000+t+1,poses:{privateActor:{pos:[+(t>1500)*5,0,0]},privateOther:{pos:[1,0,0]}}};
    })});
    const proof = await game.readiness("world.survey");
    const rows = [
      {method:"setLayout.plan",result:layout}, {method:"setLayout.export",result:exported},
      {method:"blocking.walkCheck",result:walk},{method:"composition.audit",result:late},
      {method:"game.readiness",result:proof},
      {method:"prefab.build",result:{state:"verified",ofParts:2,made:2,attached:1,parts:[{made:true,exists:true},{made:true,exists:true,attach:{attached:true,toParent:true,posOk:true}}],
        settings:{mismatched:0,sentNoGetter:0}}},
      {method:"Assembly.delete",result:{state:"verified",ok:true,deleted:1,left:[]}},
      {method:"practical.take",result:{ok:false,state:"partial",source:"game",frames:[{phase:"off",image:1,clockMs:11000}],
        cleanup:{state:"unconfirmed",ok:false,undo:"private_token",receipt:{id:"private_handle"}}}}
    ];
    const checks=Object.fromEntries(Array.from({length:1024},(_,i)=>["private_log_"+i,{
      where:i%2?"game":"sim",ok:i!==1,at:"2026-01-01T10:00:00.000Z",invoked:rows.map(x=>x.method)
    }]));
    return game.handoff(rows,{source:"fixture",revision:"3986ee4",verification:{format:2,game_build:35,checks}});
  `;
  try {
    const r = await call('run',{code});
    const t = r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep|private/);
    const c = JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    conservative(c);
    assert.equal(c.records.length,8);
    assert.equal(c.records[0].firstConflict.kind,'clearance');
    assert.equal(c.records[0].firstConflict.gapM,-1);
    assert.equal(c.records[1].state,'ready');
    assert.equal(c.records[2].reason,'left_corridor');
    assert.equal(c.records[2].witnesses.invalid,1);
    assert.equal(c.records[2].measured.maxOffM,1);
    assert.equal(c.records[3].wholeLaneProblem,null);
    assert.deepEqual(c.records[3].overlapProblem.spanMs,[0,1500]);
    assert.equal(c.records[3].overlapProblem.lane.state,'not-observed');
    assert.equal(c.records[3].overlapProblem.lane.maxDisplacementM,0);
    assert.equal(c.records[3].overlapProblem.lane.wholeLaneState,'sampled');
    assert.equal(c.records[7].firstMissingOrInvalidPhase,1);
    assert.match(c.next[0].check,/Stop before retrying/);
    assert.equal(c.tests.rows.length,16);
    assert.ok(c.tests.rows.filter(r=>r.where==='game').every(r=>r.passed===511 && r.failed===1));
  } finally { close(); }
});

test('composition prioritizes a measured contradiction over earlier missing lanes', () => {
  const absent = {id:hidden,kind:'travel',state:'inconclusive',missingWindows:4,samples:0};
  const shifted = {id:'private_shifted',kind:'hold',state:'contradicted',missingWindows:0,samples:6,
    maxDisplacementM:.71,firstProblem:{reason:'outside-hold-radius',spanMs:[420,434],metres:.71}};
  const c = handoff([row('composition.audit',{source:'provided',state:'contradicted',complete:true,
    lanes:[absent,shifted],overlaps:[{state:'inconclusive',spanMs:[10,200],lanes:[absent]},
      {state:'contradicted',spanMs:[400,800],minPlannedMs:300,lanes:[absent,shifted]}],manualLanes:[]})]);
  conservative(c);
  assert.deepEqual(c.records[0].wholeLaneProblem.problem,{reason:'outside-hold-radius',spanMs:[420,434],metres:.71});
  assert.equal(c.records[0].overlapProblem.overlap,1);
  assert.equal(c.records[0].overlapProblem.lane.lane,1);
});

test('set mark counters survive paging; assign ordinals only for a matching role in the supplied page', () => {
  const name = 'private_role';
  const base = {source:'supplied',state:'contradicted',ok:false,modeled:3,posedSolids:2,mismatches:1,uncertain:2,
    excludedPlaceholders:[hidden],comparedGaps:1,observedConflictCount:1,
    firstMismatch:{kind:'mark',role:name,reason:hidden},
    observedConflicts:[{prop:name,keepOut:hidden,gapM:-.2,shortM:.3}],
    sample:'private_sample',runtimeTrusted:true};
  const partial = {expected:{pos:[21281,2,3]},actual:{pos:[21283,2,3]},mark:'mismatch',
    errors:{posErrorM:2,yawErrorDeg:0,tiltErrorDeg:0}};
  const sample1 = { ...base,roles:{private_other:{identity:'match'}},next:1 };
  const sample2 = { ...base,roles:{[name]:partial},next:2 };
  const c = handoff([row('setLayout.check',sample1), row('setLayout.check',sample2)]);
  conservative(c);
  assert.doesNotMatch(JSON.stringify(c),/21281|21283|runtimeTrusted|private/);
  assert.ok(c.gaps.includes('set-check-contradicted'));
  assert.ok(c.gaps.includes('set-check-inconclusive'));
  assert.ok(c.gaps.includes('set-check-partial-detail'));
  assert.deepEqual(c.records[0].page,{start:0,shown:1,next:1});
  assert.deepEqual(c.records[0].firstMismatch,{kind:'mark',roleOrdinal:null});
  assert.deepEqual(c.records[1].page,{start:1,shown:1,next:2});
  assert.deepEqual(c.records[1].firstMismatch,{kind:'mark',roleOrdinal:1,posErrorM:2,yawErrorDeg:0,tiltErrorDeg:0});
  assert.deepEqual(c.records[1].firstClearanceConflict,{kind:'keep-out',roleOrdinal:1,gapM:-.2,shortM:.3});
  for (const patch of [{next:-1},{next:3},{roles:{...sample2.roles,other:partial},next:1},
    {source:'game'},{posedSolids:4},{comparedGaps:0}]) {
    const bad = handoff([row('setLayout.check',{...sample2,...patch})]);
    assert.ok(bad.gaps.includes('set-check-report-incomplete'));
    assert.equal(bad.currentState,null);
  }
  const clean = handoff([row('setLayout.check',{...base,ok:true,state:'sampled',mismatches:0,uncertain:0,modeled:1,posedSolids:1,
    observedConflictCount:0,observedConflicts:[],firstMismatch:null,roles:{[name]:{mark:'match'}},next:null})]);
  assert.ok(!clean.gaps.some(k=>k.startsWith('set-check-')));
  assert.equal(clean.currentState,null);
});

test('real MCP: a held 2 m wrong mark and failed cleanup survive the same card', {timeout:300000}, async()=>{
  const name = 'auteur-set-handoff-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs?set-handoff');
  const code = `
    const box={min:[-.5,-.5,0],max:[.5,.5,1.5]};
    const spec={anchors:{private_anchor:{pos:[12345,23456,34567]}},assets:{plinth:{model:"private_plinth",source:"model",box}},
      props:{private_prop:{asset:"plinth",anchor:"private_anchor",offset:[0,0,0]}}};
    const identity={id:"obj:876543",handle:"0xABCD:0xEF"};
    const bindings={session:"private_session",roles:{private_prop:identity}};
    const pos=[12347,23456,34567];
    const sample="private_read";
    const absolute=setLayout.check(spec,{bindings,observation:{session:bindings.session,sample,rows:[{
      ...identity,kind:"object",model:"private_plinth",exists:true,pos,rotDeg:[0,0,0],
      baseBox:{...box,model:"private_plinth"},scaleEvidence:{method:"collision-top",sample,hit:identity.handle,
        point:[pos[0],pos[1],pos[2]+1.5]}
    }]}});
    const p=composition.plan({durationMs:2000,lanes:[{id:"private_lane",kind:"hold",role:"private_prop",spanMs:[0,2000],metres:.1}]});
    const held=composition.audit(p,{clock:{startMs:1000,endMs:3000},poses:p.windows.map(({spanMs:[a,b]})=>{
      const t=1000+(a+b)/2;return {startMs:t-1,endMs:t+1,poses:{private_prop:{pos}}};
    })});
    return game.handoff([{method:"composition.audit",result:held},{method:"setLayout.check",result:absolute},
      {method:"Assembly.delete",result:{ok:true,state:"partial",deleted:0,left:["private_part"],assembly:"private_assembly"}}],
      {source:"fixture",revision:"da7596a"});
  `;
  try {
    const r = await call('run',{code});
    const text = r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.length,1);
    assert.doesNotMatch(text,/\(cut:|nested too deep|private|12345|12347|23456|34567|ABCD|876543/);
    const c = JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    conservative(c);
    assert.equal(c.records[0].state,'sampled');
    assert.equal(c.records[0].wholeLaneProblem,null);
    assert.equal(c.records[1].evidenceSource,'supplied');
    assert.equal(c.records[1].state,'contradicted');
    assert.equal(c.records[1].modeled,1);
    assert.equal(c.records[1].posedSolids,1);
    assert.deepEqual(c.records[1].firstMismatch,{kind:'mark',roleOrdinal:0,posErrorM:2,yawErrorDeg:0,tiltErrorDeg:0});
    assert.equal(c.records[2].left,1);
    assert.ok(c.gaps.includes('set-check-contradicted') && c.gaps.includes('cleanup-risk'));
    assert.ok(!c.gaps.includes('set-check-report-incomplete'));
    assert.match(c.next[0].check,/Stop before retrying/);
    assert.ok(c.next.some(n=>n.methods.includes('setLayout.check')));
  } finally { close(); }
});

test('owned set handoff does not guess the anchor or reuse a report whose cleanup rows are reordered', () => {
  const part = 'private_role';
  const base = {source:'supplied',execution:'blocked',state:'sampled',
    scope:{state:'sampled',objects:2,assembly:hidden},anchor:{state:'sampled',frozen:null},
    marks:{state:'sampled',roles:{[part]:{expected:{pos:[21281,2,3]},identity:'match'}}},
    settings:[{state:'sampled',role:part}],cleanup:{state:'sampled',checked:[{role:'set-anchor',state:'absent'},{role:part,state:'absent'}]}};
  const expectUnknown = bad => {
    const c = handoff([row('setLayout.auditTake',bad)]);
    conservative(c);
    assert.deepEqual(c.records[0].cleanup,{state:'inconclusive',reportedState:'sampled',detailAvailable:false,
      anchor:'unknown',parts:{absent:0,present:0,unknown:1},firstRetainedPart:null,firstUnknownPart:null});
    assert.ok(c.gaps.includes('cleanup-risk') && c.gaps.includes('set-take-report-incomplete'));
    assert.doesNotMatch(JSON.stringify(c),/private_role|set-anchor|21281/);
  };
  expectUnknown({...base,cleanup:{...base.cleanup,checked:[...base.cleanup.checked].reverse()}});
  expectUnknown({...base,cleanup:{...base.cleanup,checked:base.cleanup.checked.slice(1)}});
  expectUnknown({...base,cleanup:{...base.cleanup,checked:[base.cleanup.checked[0],base.cleanup.checked[0]]}});
  expectUnknown({...base,settings:[{role:part,state:'invented'}]});
  const found = handoff([row('setLayout.auditTake',{...base,cleanup:{...base.cleanup,checked:[
    base.cleanup.checked[0],{role:part,state:'present'},
  ]}})]);
  assert.equal(found.records[0].cleanup.state,'contradicted');
  assert.equal(found.records[0].cleanup.reportedState,'sampled');
  assert.equal(found.records[0].cleanup.firstRetainedPart,0);
  assert.ok(found.gaps.includes('cleanup-risk'));
});

test('real MCP: closed supplied set scope and missing anchor/part receipts remain distinct in handoff', {timeout:300000}, async()=>{
  const name = 'auteur-audit-take-handoff-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs?audit-take-handoff');
  const code = `
    const pos=[13579,24680,3], box={min:[-.5,-.5,0],max:[.5,.5,.75]};
    const name="private_set", part="private_part", session="private_session", sample="private_staged", assembly="asm587";
    const spec={anchors:{floor:{pos}},assets:{column:{model:"private_column",source:"model",box}},
      props:{[part]:{asset:"column",anchor:"floor",offset:[0,0,0]}}};
    const draft=setLayout.rehearse(spec,{name});
    const root=draft.draft.root.name;
    const rid={id:"obj:876543",handle:"0xABCD:0xEF"}, pid={id:"obj:876544",handle:"0xABCD:0xFF"};
    const rr={...rid,name:root,kind:"anchor",model:"private_anchor",parent:null,made:true,exists:true,
      settings:{visible:{asked:false,read:false,confirmed:true},collision:{asked:false,read:false,confirmed:true}}};
    const pp={...pid,name:part,kind:"object",model:"private_column",parent:root,made:true,exists:true,
      settings:{scale:{asked:1,read:1,confirmed:true}},attach:{attached:true,toParent:true,posOk:true}};
    const build={session,atMs:10,name,assembly,root:rid.handle,state:"partial",ofParts:2,made:2,attached:1,parts:[rr,pp]};
    const staged={session,sample,atMs:20,rows:[rr,pp].map((r,i)=>({
      id:r.id,handle:r.handle,exists:true,model:r.model,kind:"object",owner:"auteur",source:"assembly",pos,rotDeg:[0,0,0],
      visible:i>0,attached:i>0,...(i?{attachedTo:rid.id,baseBox:{model:r.model,...box},
        scaleEvidence:{method:"collision-top",sample,hit:r.handle,point:[pos[0],pos[1],3.75]}}:{}),
      tags:["assembly:"+assembly,"assemblyName:"+name,"part:"+r.name,...(i?["root:"+rid.id,"parent:"+root]:["assemblyRoot"])]
    }))};
    const before={session,atMs:5,complete:true,basis:"whole-ledger-including-gone",rows:[]};
    const after={session,atMs:30,sample:"private_after",rows:[rid,pid].map(r=>({...r,exists:false}))};
    const data={before,build,staged,after};
    const good=setLayout.auditTake(draft,data);
    const missingRoot=setLayout.auditTake(draft,{...data,after:{...after,rows:after.rows.slice(1)}});
    const missingPart=setLayout.auditTake(draft,{...data,after:{...after,rows:after.rows.slice(0,1)}});
    const retained=setLayout.auditTake(draft,{...data,after:{...after,rows:[after.rows[0],{...after.rows[1],exists:true}]}});
    const erased=setLayout.auditTake(draft,{...data,build:null});
    return game.handoff([{method:"setLayout.rehearse",result:draft},
      ...[good,missingRoot,missingPart,retained,erased].map(result=>({method:"setLayout.auditTake",result}))],
      {source:"fixture",revision:"ef98205"});
  `;
  try {
    const r=await call('run',{code});
    const t=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep|private|13579|24680|876543|876544|ABCD|asm587|set-anchor/);
    const c=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    conservative(c);
    const [draft,good,root,part,retained,erased]=c.records;
    assert.equal(draft.state,'planned');
    assert.equal(draft.execution,'blocked');
    assert.equal(draft.plannedProps,1);
    assert.deepEqual(good.scope,{state:'sampled',objectCount:2});
    assert.equal(good.staging.markState,'sampled');
    assert.deepEqual(good.cleanup,{state:'sampled',detailAvailable:true,anchor:'absent',parts:{absent:1,present:0,unknown:0},
      firstRetainedPart:null,firstUnknownPart:null});
    assert.equal(root.cleanup.state,'inconclusive');
    assert.equal(root.cleanup.anchor,'unknown');
    assert.equal(root.cleanup.parts.absent,1);
    assert.equal(part.cleanup.anchor,'absent');
    assert.equal(part.cleanup.parts.unknown,1);
    assert.equal(part.cleanup.firstUnknownPart,0);
    assert.equal(retained.cleanup.state,'contradicted');
    assert.equal(retained.cleanup.firstRetainedPart,0);
    assert.deepEqual(erased.scope,{state:'unconfirmed',objectCount:null});
    assert.equal(erased.cleanup.detailAvailable,false);
    assert.equal(erased.cleanup.parts,null);
    assert.ok(!c.gaps.includes('set-take-report-incomplete'));
    for (const k of ['cleanup-risk','set-take-scope-unconfirmed','set-take-execution-blocked']) assert.ok(c.gaps.includes(k));
    assert.match(c.next[0].check,/Stop before retrying/);
    assert.ok(c.next.some(n=>n.methods.includes('setLayout.auditTake') && /Keep execution blocked/.test(n.check)));
  } finally { close(); }
});
