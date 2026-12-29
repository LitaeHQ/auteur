import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install } from '../../mcp/lang/modules/dialogue.mjs';

const {dialogue} = install(new Proxy({GtaError:Error},{get(obj,k) {
  assert.equal(k,'GtaError'); // There is no game, capture or filesystem input.
  return obj[k];
}})).globals;
const spec = {
  durationMs:2500, quietMs:150, maxGapMs:240,
  turns:[
    {id:'welcome',role:'guide',cue:'0x080AD4ED',voice:'jason',atMs:300,startByMs:750,endByMs:1100},
    {id:'answer',role:'guest',cue:'0x3780E306',voice:'lucia',variant:2,atMs:1450,startByMs:1800,endByMs:2200},
  ],
};
const start=50000;
function evidence(p=dialogue.plan(spec)) {
  return {
    clock:{startMs:start,endMs:start+spec.durationMs},
    receipts:p.turns.map(t=>({id:t.id,role:t.role,cue:t.cue,voice:t.voice,variant:t.variant,
      startMs:start+t.atMs+40,endMs:start+t.atMs+140,accepted:true,before:false})),
    samples:Array.from({length:25},(_,i)=>({startMs:start+i*100,endMs:start+i*100+10,
      speaking:{guide:i>=5 && i<=8, guest:i>=16 && i<=19}})),
  };
}

test('reusable dialogue slate validates author choices, not recorded line availability or playback',()=>{
  const p=dialogue.plan(spec);
  assert.equal(p.state,'planned');
  assert.equal(p.executed,false);
  assert.equal(p.audioVerdict,null);
  assert.equal(p.turns[0].cue,'0x80AD4ED');
  assert.match(p.turns[0].voice,/^0x[0-9A-F]+$/);
  const x = structuredClone(spec);
  x.turns[1].atMs=1175;
  const bad=dialogue.plan(x);
  assert.equal(bad.state,'blocked');
  assert.deepEqual(bad.turns,[]);
  assert.deepEqual(bad.blockers,[{turn:'answer',reason:'ordered-turns-lack-quiet-gap'}]);
  assert.throws(()=>dialogue.audit(bad,evidence()),/original planned slate/);
  const exhausted=dialogue.plan({...spec,durationMs:30000,maxGapMs:50});
  assert.ok(exhausted.blockers.some(r=>r.reason==='sample-budget-too-small'));
});

test('common-clock activity, matching receipts and quiet samples do not certify words or actual speaker',()=>{
  const p=dialogue.plan(spec), e=evidence(p), a=dialogue.audit(p,e);
  assert.equal(a.state,'sampled');
  assert.equal(a.runtimeTrusted,false);
  assert.equal(a.audioVerdict,null);
  assert.equal(a.semanticVerdict,null);
  assert.deepEqual(a.turns.map(t=>[t.id,t.receipt,t.state]),[
    ['welcome','accepted','sampled'],['answer','accepted','sampled'],
  ]);
  assert.deepEqual(a.turns[0].witnesses.first,{startMs:50500,endMs:50510});
  assert.deepEqual(a.turns[0].witnesses.stop,{startMs:50900,endMs:50910});
  assert.deepEqual(a.quietWindows.map(q=>q.state),['sampled','sampled','sampled']);
  assert.deepEqual(a.manualWindows[1],{turn:'answer',role:'guest',fromMs:1300,toMs:2200,review:'required'});
  assert.equal(a.turns[0].heard,undefined);
  e.receipts[0].cue='0xDD';
  assert.equal(dialogue.audit(p,e).turns[0].reason,'mismatch');
  assert.equal(dialogue.audit(p,e).state,'contradicted');
});

test('interruptions and pre-existing activity survive partial unrelated evidence',()=>{
  const p=dialogue.plan(spec), e=evidence(p);
  e.receipts[1].before=true;
  assert.equal(dialogue.audit(p,e).turns[1].reason,'already-speaking');
  e.receipts.splice(1,1);
  e.samples[12].speaking.guide=true; // full bracket inside inter-turn gap
  e.samples[6].speaking.guest=true;  // role active in someone else's reserved turn
  const a=dialogue.audit(p,e);
  assert.equal(a.state,'contradicted');
  assert.equal(a.turns[1].receipt,'missing');
  assert.deepEqual(a.unexpected.map(r=>r.role),['guide','guest']);
  assert.equal(a.quietWindows[1].state,'contradicted');
});

test('receipt-only, late, missing and out-of-window readbacks do not pass',()=>{
  const p=dialogue.plan(spec), e=evidence(p);
  assert.equal(dialogue.audit(p,{...e,samples:[]}).state,'inconclusive');
  const silent=structuredClone(e);
  for (const row of silent.samples) row.speaking.guide=false;
  const missing=dialogue.audit(p,silent);
  assert.equal(missing.state,'not-observed');
  assert.equal(missing.turns[0].reason,'start-not-observed-by-deadline');
  const sparse={...e,samples:e.samples.filter((_,i)=>i<6 || i>8)};
  assert.equal(dialogue.audit(p,sparse).state,'inconclusive');
  const gap=structuredClone(e);
  gap.samples[11].speaking.guest=null;
  gap.samples[12].speaking.guest=null;
  gap.samples[13].speaking.guest=null;
  gap.samples[14].speaking.guest=null;
  assert.equal(dialogue.audit(p,gap).quietWindows[1].state,'inconclusive');
  const premature=structuredClone(e);
  premature.samples[4].speaking.guest=true;
  assert.equal(dialogue.audit(p,premature).state,'contradicted');
  const late=structuredClone(e);
  late.receipts[1].startMs=start+1850;
  late.receipts[1].endMs=start+1890;
  assert.equal(dialogue.audit(p,late).turns[1].reason,'outside-window');
});

test('bounded dialogue reports fit the MCP display budget across eight turns and six roles',()=>{
  const opt={durationMs:8500,quietMs:160,maxGapMs:150,turns:Array.from({length:8},(_,i)=>({
    id:'turn-'+i,role:'actor-'+i%6,cue:'0x080AD4ED',voice:'jason',
    atMs:300+i*1000,startByMs:620+i*1000,endByMs:850+i*1000,
  }))};
  const p=dialogue.plan(opt);
  assert.equal(p.state,'planned');
  const actors=p.roles;
  const receipts=p.turns.map(t=>({id:t.id,role:t.role,cue:t.cue,voice:t.voice,variant:t.variant,
    startMs:t.atMs+10,endMs:t.atMs+80,before:false,accepted:true}));
  const samples=Array.from({length:85},(_,i)=>{
    const startMs=i*100;
    return {startMs,endMs:startMs+10,speaking:Object.fromEntries(actors.map(role=>[role,
      opt.turns.some(t=>t.role===role && startMs>=t.atMs+70 && startMs<t.atMs+300)
    ]))};
  });
  const result=dialogue.audit(p,{clock:{startMs:0,endMs:8500},receipts,samples});
  assert.equal(result.state,'sampled');
  assert.equal(result.turns.length,8);
  assert.equal(result.quietWindows.length,9);
  assert.equal(result.coverage.length,6);
  assert.ok(JSON.stringify(result,null,1).length<14000);
});

test('same-script original required; rejects unknown, altered, unsafe or unbounded inputs without invoking a getter',()=>{
  const p=dialogue.plan(spec), e=evidence(p);
  assert.throws(()=>dialogue.audit(structuredClone(p),e),/original planned slate/);
  p.turns[0].endByMs=0;
  assert.equal(dialogue.audit(p,e).state,'sampled');
  assert.throws(()=>dialogue.audit(p,{...e,capture:'somefile.wav'}),/unknown fields/);
  assert.throws(()=>dialogue.plan({...spec,turns:new Array(2)}),/plain value fields/);
  assert.throws(()=>dialogue.plan({...spec,turns:[{...spec.turns[0],voice:'invented voice'}]}),/explicit voice/);
  let calls=0;
  const malicious={...spec,get turns(){calls++;return spec.turns;}};
  assert.throws(()=>dialogue.plan(malicious),/plain value fields/);
  assert.throws(()=>dialogue.audit(p,{...e,samples:new Proxy(e.samples,{get(){calls++;}})}),/samples needs/);
  assert.equal(calls,0);
  assert.throws(()=>dialogue.audit(p,{...e,samples:e.samples.slice().reverse()}),/ordered and non-overlapping/);
  assert.throws(()=>dialogue.audit(p,{...e,samples:Array(241).fill(e.samples[0])}),/240/);
});

test('real disconnected MCP: plan a new exchange and distinguish observed roles, absent speech and extra activity', {timeout:300000}, async()=>{
  const name='auteur-dialogue-'+randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'dialogue.plan'});
    assert.match(help.content[0].text,/recorded game-cue turns/);
    const p0=dialogue.plan(spec), ev0=evidence(p0);
    const response=await call('run',{code:[
      'const p=dialogue.plan('+JSON.stringify(spec)+');',
      'const e='+JSON.stringify(ev0)+';',
      'const c=await game.contracts(["dialogue.plan","dialogue.audit"]);',
      'const a=dialogue.audit(p,e);',
      'for (const row of e.samples) row.speaking.guest=false;',
      'const b=dialogue.audit(p,e);',
      'e.samples[10].speaking.guest=true;',
      'const d=dialogue.audit(p,e);',
      'return {calls:c.available.map(x=>x.name),planned:[p.state,p.executed], audit:[a.state,a.source,a.audioVerdict,a.quietWindows.map(x=>x.state)],',
      '  missed:[b.state,b.turns[1].reason],early:[d.state,d.unexpected[0].role,d.unexpected[0].reason]};',
    ].join('\n')});
    const msg=response.content.find(c=>c.type==='text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep/);
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{
      calls:['dialogue.plan','dialogue.audit'],planned:['planned',false],
      audit:['sampled','supplied',null,['sampled','sampled','sampled']],
      missed:['not-observed','start-not-observed-by-deadline'],
      early:['contradicted','guest','speaking-outside-its-turn'],
    });
  } finally { close(); }
});
