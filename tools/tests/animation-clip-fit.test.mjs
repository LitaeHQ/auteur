import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as clips } from '../../mcp/lang/modules/clip_fit.mjs';
import { install as animation } from '../../mcp/lang/modules/animation.mjs';

const ctx={GtaError:Error,Ped:class Ped {}};
const {rehearse}=animation(ctx).into.anim;
const build=search=>clips({...ctx,globals:{anim:{rehearse,clips:search}}}).into.anim.fitClips;
const fitClips=build(()=>{throw Error('explicit candidates must not look up anything');});
const candidate=(dict,clip,seconds,accentPhase)=>({dict,clip,seconds,...(accentPhase===undefined?{}:{accentPhase})});
const score={
  duration:4,actors:['lead','guest'],maxDictionaries:1,cues:[
    {id:'raise',actor:'lead',window:[.25,2.25],accentAt:1.25,candidates:[candidate('gestures','raise',1.6,.5)]},
    {id:'answer',actor:'guest',window:[.5,2.5],accentAt:1.25,candidates:[candidate('gestures','answer',1.5,.4)]},
  ],
};

test('synchronize two different known clip accents while preserving independently checkable playback windows',async()=>{
  const r=await fitClips(score);
  assert.equal(r.state,'planned');
  assert.equal(r.source,'supplied');
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.choices.length,2);
  assert.notEqual(r.choices[0].at,r.choices[1].at);
  for(const [i,p] of r.choices.entries()) {
    assert.ok(Math.abs(p.at+p.seconds*p.accentPhase/p.rate-1.25)<1e-8);
    assert.ok(p.at>=score.cues[i].window[0]&&p.end<=score.cues[i].window[1]);
    assert.ok(p.checkAt.every(t=>t>p.at&&t<p.end));
  }
  assert.ok(r.rehearsal.batches.find(b=>b.at===1.25).cues.every(x=>x.kind==='checkClip'));
  assert.deepEqual(r.rehearsal.dictionaries,['gestures']);
});

test('one shared dictionary can win globally when two local best choices cannot fit that budget',async()=>{
  const s={duration:3,actors:['lead','guest'],maxDictionaries:1,cues:[
    {id:'lead',actor:'lead',window:[0,1],candidates:[candidate('solo_a','a',1),candidate('joint','a',1.12)]},
    {id:'guest',actor:'guest',window:[0,1],candidates:[candidate('solo_b','b',1),candidate('joint','b',1.1)]},
  ]};
  const first=await fitClips(s);
  assert.equal(first.feasible,1);
  assert.deepEqual(first.choices.map(x=>[x.dict,x.rate]),[['joint',1.12],['joint',1.1]]);
  const free=await fitClips({...s,maxDictionaries:2});
  assert.equal(free.feasible,4);
  assert.deepEqual(free.choices.map(x=>[x.dict,x.rate]),[['solo_a',1],['solo_b',1]]);
  const failed=await fitClips({...s,cues:s.cues.map(c=>({...c,candidates:c.candidates.slice(0,1)}))});
  assert.equal(failed.state,'blocked');
  assert.match(failed.reason,/dictionary budget/);
  assert.equal(failed.draft,undefined);
});

test('end alignment targets a cut without turning partial and short-blend candidates into an accent',async()=>{
  const s={duration:3,actors:['lead'],cues:[
    {id:'walkaway',actor:'lead',window:[1,3],align:'end',candidates:[candidate('say','body_end',1.2)]},
  ]};
  const r=await fitClips(s);
  assert.equal(r.choices[0].at,1.8);
  assert.equal(r.choices[0].end,3);
  assert.equal(r.choices[0].rate,1);
  const clipped=await fitClips({...s,blendS:.35,cues:[
    {id:'nod',actor:'lead',window:[1,2],accentAt:1.5,candidates:[
      candidate('say','short',.22,.5), candidate('say','unknown',null,.5),
      candidate('say','looksright',.9),candidate('say','too_long',8,.5),
    ]},
  ]});
  assert.equal(clipped.state,'blocked');
  assert.deepEqual(clipped.missing,['nod']);
  assert.deepEqual(clipped.assets[0].options.map(x=>x.reason),[
    'scale, accent or blend cannot fit this window at permitted rates','clip duration is unknown',
    'clip accent phase is not annotated','scale, accent or blend cannot fit this window at permitted rates',
  ]);
});

test('local catalogue candidates are bounded, source-labeled and cannot invent clip durations or accent phases',async()=>{
  const calls=[];
  const fromLocal=build(async (...args)=>{
    calls.push(args);
    return {available:true,dicts:[
      {dict:'ambient',clips:[{clip:'head_turn',duration:null},{clip:'head_turn_slow',duration:1.5}]},
      {dict:'unknown',clips:[{clip:'head_turn_short',duration:1.2}]},
    ]};
  });
  const s={duration:3,actors:['lead'],cues:[
    {id:'turn',actor:'lead',window:[0,2],query:'turn head'},
  ]};
  const r=await fromLocal(s);
  assert.equal(r.state,'planned');
  assert.equal(r.source,'local-index');
  assert.deepEqual(calls,[['turn head',{limit:6,clipsPerDict:6}]]);
  assert.match(r.assets[0].options[0].reason,/duration is unknown/);
  assert.equal(r.choices[0].clip,'head_turn_short');
  assert.equal((await fromLocal({...s,cues:[{...s.cues[0],accentAt:1}]})).state,'blocked');
  const absent=await build(async()=>({available:false}))(s);
  assert.equal(absent.state,'blocked');
  assert.equal(absent.assets[0].issue,'local clip index unavailable');
});

test('reject unsupported input before any local search or sequence draft',async()=>{
  for(const x of [
    {...score,execute:true},
    {...score,cues:[{...score.cues[0],candidates:[candidate('d','c',1,0)]}]},
    {...score,cues:[{...score.cues[0],query:'turn head'}]},
    {...score,cues:[{...score.cues[0],align:'end'}]},
    {...score,cues:[...score.cues,{...score.cues[0],id:'overlap'}]},
    {...score,cues:[{...score.cues[0],window:[.1,,2]}]},
    {...score,cues:[{...score.cues[0],candidates:Array(7).fill(candidate('d','c',1))}]},
  ]) await assert.rejects(()=>fitClips(x),/animation clip fit:/);
});

test('normal disconnected MCP produces and independently rehearses the clip draft, with zero addon requests',{timeout:300000},async()=>{
  const name='auteur-animation-fit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'anim.fitClips'})).content[0].text,/anim\.fitClips/);
    const r=await call('run',{code:`
      const p=await anim.fitClips(${JSON.stringify(score)}), preview=anim.rehearse(p.draft);
      return {state:p.state,accentChecks:preview.batches.find(x=>x.at===1.25).cues.map(x=>x.actor),
        dictionaries:preview.dictionaries,executed:p.executed,visualConfirmed:p.visualConfirmed};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),{
      state:'planned',accentChecks:['lead','guest'],dictionaries:['gestures'],executed:false,visualConfirmed:null,
    });
  } finally { close(); }
});
