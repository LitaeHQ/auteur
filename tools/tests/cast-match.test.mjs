import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/cast_match.mjs';
import {install as makeSurvey} from '../../mcp/lang/modules/survey.mjs';

const world=makeSurvey({GtaError:Error}).into.world;
const M=install({globals:{world},GtaError:Error}).globals.castMatch;
const h=n=>'0x'+n.toString(16).toUpperCase()+':0xA';
const row=(i,kind,pos,...ext)=>({handle:h(i),kind,pos,model:kind==='ped'?'0xE':'0xF',id:kind+':'+i,owner:'auteur',
  headingDeg:0,...(kind==='ped'?{dead:false}:{}),...ext[0]});
function packet(rows,time=1000) {
  const counts=Object.fromEntries(['ped','vehicle','object'].map(k=>{
    const n=rows.filter(r=>r.kind===k).length;return [k+'s',{found:n,received:n,shown:n}];
  }));
  return {
    schema:'auteur.survey/1',source:{op:'world.discover',runtime:'simulator',session:'a'.repeat(32),build:33,receivedAtMs:time},
    query:{center:[0,0,0],radius:12,kinds:'all',limit:12},nearby:rows,
    me:row(1,'ped',[0,0,0],{isPlayer:true}),
    coverage:{engineComplete:true,complete:true,discarded:0,omitted:0,counts},links:[],
  };
}
const makeRows=()=>[
  row(2,'ped',[.1,0,0]),row(3,'ped',[.65,0,0],{vehicle:h(4)}),
  row(4,'vehicle',[1,0,0],{driver:h(3)}),
];
const spec=()=>({
  roles:{driver:{kind:'ped',near:[0,0,0],radiusM:3},car:{kind:'vehicle',near:[1,0,0],radiusM:3,models:['0xF']},
    courier:{kind:'ped',near:[.75,0,0],radiusM:2}},
  relations:[{kind:'driver',roles:['driver','car']},{kind:'distance',roles:['car','courier'],rangeM:[.3,1.2]}],
});
const single=()=>({roles:{extra:{kind:'ped',near:[0,0,0],radiusM:2}}});

test('casts distinct roles together rather than picking the nearest role or reusing the driver',()=>{
  const a=packet(makeRows()), p=M.suggest(a,spec());
  assert.equal(p.state,'candidate');
  assert.equal(p.cost,.541667);
  assert.deepEqual(Object.fromEntries(Object.entries(p.proposed).map(([id,q])=>[id,q.handle])),{
    driver:h(3),car:h(4),courier:h(2),
  });
  assert.equal(p.coverageCompleteForMarks,true);
  assert.equal(p.executed,false);
  assert.equal(p.currentIdentityVerified,false);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.options.driver.shown,2);
  assert.deepEqual(M.review(p,packet(makeRows(),1400)).relations.map(x=>x.state),['supports','supports']);
});

test('preserves a near tie across full cast solutions, excludes player and refuses an ambiguous review',()=>{
  const a=packet([row(2,'ped',[.1,0,0]),row(3,'ped',[-.1,0,0])]);
  const s={roles:{
    left:{kind:'ped',near:[-.04,0,0],radiusM:2},right:{kind:'ped',near:[.04,0,0],radiusM:2},
  },tieGap:.1};
  const p=M.suggest(a,s);
  assert.equal(p.state,'ambiguous');
  assert.equal(p.proposed,undefined);
  assert.deepEqual(p.options.left.alternatives.map(q=>q.handle),[h(3),h(2)]);
  assert.deepEqual(p.options.right.alternatives.map(q=>q.handle),[h(2),h(3)]);
  assert.throws(()=>M.review(p,a),/original unique candidate/);
  const strict=M.suggest(a,{...s,tieGap:0});
  assert.equal(strict.proposed.left.handle,h(3));
  assert.equal(strict.proposed.right.handle,h(2));
  assert.throws(()=>M.review({...strict},a),/original unique candidate/);
});

test('cannot convert missing driver, phase or shortlist evidence into a binding',()=>{
  const a=packet(makeRows());
  delete a.nearby[2].driver;
  a.links=[{ped:h(3),vehicle:h(4),status:'driver'}]; // ignore derived/forged link
  const p=M.suggest(a,spec());
  assert.equal(p.state,'inconclusive');
  assert.equal(p.proposed,undefined);
  assert.ok(p.search.possibleSolutions>0);
  const b=packet([row(2,'ped',[.4,0,0]),row(3,'ped',[.01,0,0],{dead:undefined})]);
  const provisional=M.suggest(b,single());
  assert.equal(provisional.state,'provisional');
  assert.equal(provisional.proposed.extra.handle,h(2));
  assert.equal(provisional.search.competitiveUnknown,true);
  const partial=packet([row(2,'ped',[.2,0,0])]);
  partial.coverage.complete=false;
  partial.coverage.omitted=2;
  assert.equal(M.suggest(partial,single()).state,'provisional');
  const clipped=packet([row(2,'ped',[.2,0,0])]);
  clipped.query.center=[11,0,0]; // all listed entities shown, but not the complete role zone
  assert.equal(M.suggest(clipped,single()).state,'provisional');
});

test('scores rotating role-local placement and keeps corrupted aliases outside definite results',()=>{
  const a=packet([
    row(2,'ped',[0,0,0],{headingDeg:90}),
    row(3,'object',[-1,0,0]),
    row(4,'object',[0,1,0]),
  ]);
  const s={roles:{
    human:{kind:'ped',near:[0,0,0],radiusM:2,heading:{deg:90,tolDeg:5}},
    carried:{kind:'object',near:[0,1,0],radiusM:3},
  },relations:[{kind:'offset',roles:['human','carried'],offsetM:[0,1,0],tolM:.05}]};
  const p=M.suggest(a,s);
  assert.equal(p.state,'candidate');
  assert.equal(p.proposed.carried.handle,h(3));
  const b=structuredClone(a);
  b.nearby[2].id='object:03';
  assert.equal(M.suggest(b,s).state,'inconclusive');
  b.nearby[2].handle='0x03:0x0A';
  assert.throws(()=>M.suggest(b,s),/ambiguous numeric handles/);
});

test('keeps strict later-session review pinned and does not silently swap a newly better cast',()=>{
  const p=M.suggest(packet(makeRows()),spec());
  assert.equal(M.review(p,packet(makeRows())).reason,'stale-or-unordered-survey');
  assert.equal(M.review(p,packet(makeRows(),900)).reason,'stale-or-unordered-survey');
  const moved=packet(makeRows(),1400);
  moved.source.session='b'.repeat(32);
  assert.equal(M.review(p,moved).reason,'different-or-unknown-reported-session');
  const different=packet(makeRows(),1400);
  different.nearby[0].id='ped:999';
  assert.equal(M.review(p,different).state,'contradicted');
  const missing=M.review(p,packet(makeRows().slice(1),1400));
  assert.equal(missing.state,'inconclusive');
  assert.equal(missing.roles.courier.reason,'not-resampled');
  const clear=M.review(p,packet(makeRows(),1400));
  assert.equal(clear.state,'consistent');
  assert.equal(clear.elapsedMs,400);
  const newExtra=row(5,'ped',[.4,.4,0]);
  const options=packet([...makeRows(),newExtra],1400);
  const revision=M.review(p,options);
  assert.equal(revision.state,'inconclusive');
  assert.match(revision.reason,/ranking-changed|after-sample-not-unique/);
  assert.equal(revision.roles.courier.handle,h(2));
  const onMark=packet(makeRows(),1400);
  delete onMark.nearby[2].driver;
  const half=M.review(p,onMark);
  assert.equal(half.state,'inconclusive');
  assert.equal(half.relations[0].reason,'driver-not-corroborated');
});

test('does not use ambient without explicit scope or promote a handle-only review',()=>{
  const ambient=row(2,'ped',[.2,0,0],{id:undefined,owner:'ambient'});
  assert.equal(M.suggest(packet([ambient]),single()).state,'blocked');
  const a=single();
  Object.assign(a.roles.extra,{owners:['ambient'],requiresLedger:false});
  const p=M.suggest(packet([ambient]),a);
  assert.equal(p.state,'candidate');
  assert.equal(M.review(p,packet([ambient],1400)).roles.extra.reason,'missing-stable-identity');
});

test('bounded global search and malformed survey never produce actionable partial results',()=>{
  const a=packet([row(2,'ped',[.1,0,0]),row(3,'ped',[-.1,0,0])]);
  const p=M.suggest(a,{...single(),visitBudget:1});
  assert.equal(p.state,'budget');
  assert.equal(p.search.completed,false);
  assert.equal(p.proposed,undefined);
  for(const x of [
    {...single(),relations:[{kind:'driver',roles:['extra','extra']}]},
    {roles:{extra:{...single().roles.extra,models:['0x000','0x0']}}},
    {roles:{extra:{...single().roles.extra,near:[0,,0]}}},
  ]) assert.throws(()=>M.suggest(a,x),/cast match:/);
  assert.throws(()=>M.suggest({nearby:a.nearby},single()),/world.survey/);
});

test('real language Engine composes two synthetic world discoveries, with no extra reads or mutation',async()=>{
  const {Engine}=await import('../../mcp/lang/engine.mjs');
  const actual=new Engine(), calls=[];
  const hello={protocol:4,pid:3,instance:'casting-fixture',game_build:33,simulator:true,player:h(1)};
  actual.bridge.hello=hello;
  actual.hello=async()=>hello;
  actual.bridge.connect=async()=>{};
  const discoveryRow=(n)=>({...n,exists:true});
  actual.bridge.request=async(op,params,{onSend})=>{
    calls.push(op);
    assert.equal(op,'world.discover');
    assert.equal(params.radius,40);
    onSend(null);
    const [a,b,c]=makeRows().map(discoveryRow);
    return {ok:true,state:'verified',value:{
      me:discoveryRow(row(1,'ped',[0,0,0],{isPlayer:true})),
      peds:[a,b],vehicles:[c],objects:[],counts:{found:{peds:2,vehicles:1,objects:0}},
      query:{center:[0,0,0],radius:{applied:40},clamped:[]},
      coverage:{complete:true,truncated:false,nearbyListsCapped:false,sources:['nearby','ledger']},
    }};
  };
  const r=await actual.run(`
    const a=await world.survey();
    const p=castMatch.suggest(a,${JSON.stringify(spec())});
    await sleep(20);
    const review=castMatch.review(p,await world.survey());
    return [p.state,review.state,review.reportedRuntime];
  `);
  assert.equal(r.ok,true,r.error?.message);
  assert.deepEqual([...r.value],['candidate','consistent','simulator']);
  assert.deepEqual(calls,['world.discover','world.discover']);
});

test('normal disconnected MCP casts and reviews archived surveys with zero addon requests',{timeout:300000},async()=>{
  const name='auteur-global-cast-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'castMatch.review'})).content[0].text,/castMatch\.review/);
    const r=await call('run',{code:`
      const p=castMatch.suggest(${JSON.stringify(packet(makeRows()))},${JSON.stringify(spec())});
      const w=castMatch.review(p,${JSON.stringify(packet(makeRows(),1400))});
      return {first:p.state,driver:p.proposed.driver.handle,second:w.state,source:w.source,
        executed:w.executed,visual:w.visualConfirmed};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(o,{first:'candidate',driver:h(3),second:'consistent',source:'provided',executed:false,visual:null});
  } finally { close(); }
});
