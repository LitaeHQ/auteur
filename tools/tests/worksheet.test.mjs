// Real stdio and invented fixtures only. No live pipe, media, recipes or T3.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { worksheet } from '../../mcp/lang/modules/worksheet.mjs';
import { planScene } from '../../mcp/lang/modules/plan.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-worksheet-'));
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_BENCH = '1';
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-worksheet-' + randomUUID() : path.join(dir,'absent.sock');
after(() => fs.rmSync(dir,{recursive:true,force:true}));
const { API } = await import('../../mcp/lang/api.mjs');

const brief = 'Arrange a curved row of florists with an open aisle; then cut from a master shot to the lead and keep screen direction; then show their labels are readable';
const spanOf = (s, part) => [s.indexOf(part),s.indexOf(part)+part.length];
const argsOf = (y=0) => {
  const box = x => ({min:[-.3,-.25,0],max:[.3,.25,2],frame:{pos:[x,0,0],rot:[0,0,0]}});
  const view = (x,y) => ({pos:[x,y,1],target:[0,0,1],fov:45});
  return {
    layout:{origin:[0,y,0],clearanceM:.25,marks:{a:{offset:[-2,.5,0]},b:{offset:[0,0,0]},c:{offset:[2,.5,0]}},
      keepOut:[{pos:[0,0,0],radiusM:.65}]},
    frame:{duration:3,boxes:{left:box(-1),right:box(1)},views:[view(0,-8),view(1,-5)],axis:['left','right'],
      beats:[{at:0,roles:['left','right'],view:0},{at:1,roles:['right'],join:'cut',view:1}]},
  };
};
function spec(y, phrase=brief) {
  const {layout,frame}=argsOf(y);
  return {obligations:[
    {id:'show-shape',span:spanOf(phrase,'Arrange a curved row of florists'),check:{method:'blocking.plan',args:[layout]}},
    {id:'keep-corridor',span:spanOf(phrase,'open aisle')},
    {id:'cut-axis',span:spanOf(phrase,'cut from a master shot to the lead and keep screen direction'),
      check:{method:'coverage.edit',args:[frame]}},
    {id:'legibility',span:spanOf(phrase,'show their labels are readable')},
  ]};
}
const run = (input={},s=brief,registry=API) => worksheet(s,input,registry);
const report = p => p.obligations.map(r => [r.id,r.reading?.state ?? r.review,r.obligation]);
const noPlan = p => {
  for (const k of ['steps','preflight','finally','recheck']) assert.equal(Object.hasOwn(p,k),false);
  assert.equal(p.gameActions,false);
  assert.equal(p.semanticVerdict,null);
  assert.ok(p.obligations.every(r=>r.obligation==='open'));
};

test('separate a model miss, a usable projection and manual requirements without clearing the original blocker', () => {
  const original=planScene(brief,{},API);
  assert.equal(original.state,'blocked');
  const a=run(spec(0));
  const b=run(spec(2));
  assert.deepEqual(report(a),[
    ['show-shape','outside-model','open'],['keep-corridor','manual','open'],
    ['cut-axis','within-model','open'],['legibility','manual','open'],
  ]);
  assert.equal(b.obligations[0].reading.state,'within-model');
  assert.equal(a.obligations[2].reading.unknownClearance,2);
  assert.equal(a.briefHash,b.briefHash); // same text, different fixture
  const gap = a.clauses[0].unassigned.map(span=>brief.slice(...span));
  assert.deepEqual(gap,[' with an ']);
  for (const p of [a,b]) {
    noPlan(p);
    assert.equal(p.planState,original.state);
    assert.equal(p.blockerCount,original.blockers.length);
    assert.doesNotMatch(JSON.stringify(p),/florists|their labels|radiusM|clearanceM/);
  }
});

test('same explicit checks do not promote stale/dynamic bindings or impossible/invalid model inputs', () => {
  const {layout,frame}=argsOf(0);
  const input={obligations:[
    {id:'fit',span:[0,30],check:{method:'blocking.fit',args:[layout,{shifts:[[0,0,0],[0,2,0]]}]}},
    {id:'unprepared',span:[0,30],check:{method:'blocking.fit'}},
    {id:'bad-model',span:[0,30],check:{method:'blocking.plan',args:[{}]}},
    {id:'unresolved-cut',span:[0,30],check:{method:'coverage.edit',args:[{...frame,views:frame.views.slice(0,1),
      beats:[frame.beats[0],{...frame.beats[1],view:0}]}]}},
    {id:'incomplete-tones',span:[0,30],check:{method:'capture.matchTones',args:[null,[{}],{median:10}]}},
  ]};
  const partial=run(input);
  assert.deepEqual(partial.obligations.map(x=>x.reading?.state ?? x.review),
    ['within-model','needs-inputs','invalid-inputs','outside-model','inconclusive']);
  assert.deepEqual(partial.obligations[0].reading,
    {state:'within-model',tested:2,feasible:1,conflicts:0});
  assert.equal(partial.obligations[3].reading.beat,1);
  assert.equal(partial.obligations[4].reading.pick,null);
  const filtered=API.filter(r=>r.name!=='blocking.fit');
  const sparse=run(input,brief,[...filtered,{name:'blocking.fit',dynamic:true}]);
  assert.equal(sparse.obligations[0].review,'unavailable');
  assert.equal(sparse.obligations[1].review,'unavailable');
  noPlan(sparse);
});

test('a luma fit acts only on its supplied threshold and bounded summaries', () => {
  function tone(clockMs,median) {
    return {via:'helper',state:'captured',settings:{maxAgeMs:250},requested:1,attached:1,frames:[{
      image:1,index:1,clockMs,requestedMs:clockMs-3,receivedMs:clockMs+4,ageMs:1,
      fresh:true,repeated:false,issues:[],crop:'client',overlay:{requested:false,included:false},
      window:{exists:true,visible:true,minimized:false,cloaked:false,width:20,height:20},
      width:20,height:20,sourceWidth:20,sourceHeight:20,hdr:{display:false,toneMapped:false},
      tones:{regionPx:[0,0,20,20],pixels:400,p05:20,median,p95:170,nearBlack:2,nearWhite:6}
    }]};
  }
  const s='Compare a reference still and choose a luma match within 8 steps; then find the same violet hue';
  const options = n => ({ obligations: [
    {id:'tones',span:spanOf(s,'luma match within 8 steps'),check:{method:'capture.matchTones',args:[tone(100,80),[tone(200,n)],{median:8}]}},
    {id:'hue',span:spanOf(s,'same violet hue')},
  ] });
  const a=run(options(88),s), b=run(options(89),s);
  assert.deepEqual(a.obligations[0].reading,{state:'within-model',pick:0,candidates:1});
  assert.deepEqual(b.obligations[0].reading,{state:'outside-model',pick:null,candidates:1});
  for (const p of [a,b]) {
    assert.equal(p.planState,'blocked');
    assert.equal(p.obligations[1].review,'manual');
    noPlan(p);
    assert.doesNotMatch(JSON.stringify(p),/violet|requestedMs|regionPx/);
  }
  const max=run({obligations:Array.from({length:12},(_,i)=>({...options(88).obligations[0],id:'e-'+i}))},s);
  assert.equal(max.obligations.length,12);
  assert.ok(JSON.stringify(max,null,1).length<14000);
});

test('exact source offsets, overlapping obligations and unassigned clauses are preserved', () => {
  const s='  🎭 Arrange a ring of sculptors; then show that their initials are legible';
  const ranges=[[4,22],[6,30]];
  const p=run({obligations:ranges.map((span,i)=>({span,id:'test-'+i}))},s);
  assert.deepEqual(p.clauses[0].unassigned,[[2,4],[30,32]]);
  assert.deepEqual(p.clauses[1].unassigned,[p.clauses[1].span]);
  assert.deepEqual(p.obligations.map(o=>o.span),ranges);
  assert.notEqual(p.briefHash,run({},s+' ').briefHash);
  assert.equal(p.briefHash,run({},s).briefHash);
  assert.throws(()=>run({obligations:[{id:'across',span:[0,s.length]}]},s),/one nonempty review clause/);
  const readOnly=run({readOnly:true},'Orbit around the van');
  assert.equal(readOnly.planState,'blocked');
  assert.equal(run({},'Orbit around the van').planState,'draft');
});

test('reject callbacks, nonplain data, unknown operations, oversized models without executing user properties', () => {
  const bad = (...args) => assert.throws(()=>run(...args),/game\.worksheet/);
  let touched=0;
  const getter={get marks(){touched++;return {};}};
  const proxy=new Proxy({}, {ownKeys(){touched++; return [];}});
  const shape=arg=>({obligations:[{id:'layout',span:[0,30],check:{method:'blocking.plan',args:[arg]}}]});
  const cyclic={}; cyclic.child=cyclic;
  for (const obj of [getter,proxy,cyclic,()=>{touched++;},new Date(),new Array(1),
    {label:'x'.repeat(91000)},{large:Array(2049).fill(0)}]) bad(shape(obj));
  bad({obligations:[{id:'upload',span:[0,10],check:{method:'capture.start'}}]});
  bad({obligations:[{id:'x',span:[0,30]},{id:'x',span:[31,38]}]});
  bad({},'world.scan');
  bad({},Array(9).fill('Orbit the van').join(';'));
  bad({readOnly:'always'});
  assert.equal(touched,0);
});

test('real MCP stdio solves both worksheet revisions while the same brief stays blocked', {timeout:300000}, async () => {
  const {call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args);
    const msg=r.content.find(c=>c.type==='text')?.text;
    assert.ok(!r.isError,msg);
    if (tool==='run') assert.equal(r?._meta?.requests,0);
    return msg;
  }
  try {
    assert.match(await ask('help',{goal:'game.worksheet'}),/obligations/);
    const msg=await ask('run',{code:[
      'const brief='+JSON.stringify(brief),
      'const missed=await game.worksheet(brief,'+JSON.stringify(spec(0))+')',
      'const adjusted=await game.worksheet(brief,'+JSON.stringify(spec(2))+')',
      'return {missed,adjusted}',
    ].join('\n')});
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    assert.deepEqual(JSON.parse(m[1]),{missed:run(spec(0)),adjusted:run(spec(2))});
  } finally { close(); }
});

test('references bind exact witness, original brief and policy; malformed or oversized reports fail closed', () => {
  const obligation={id:'mark',span:[0,30],witness:{role:'plaque',spanMs:[0,250],channel:'mark'}};
  const wants={obligations:[obligation]};
  const a=run(wants);
  const x=a.obligations[0].witness;
  const r={ref:x.ref,source:'game',take:'fixture-labeled-one',role:x.role,channel:x.channel,
    spanMs:x.spanMs,kind:x.kind,verdict:'supports'};
  assert.deepEqual(run({...wants,receipts:[r,r]}).obligations[0].witness.reports,
    [{source:'game',take:'fixture-labeled-one',verdicts:['supports']}]);
  assert.equal(run({...wants,receipts:[r],requireUndo:true}).unlinked.reference,1);
  assert.equal(run({...wants,receipts:[r]},brief+' ').unlinked.reference,1);
  assert.equal(run({...wants,receipts:[r],obligations:[{...obligation,witness:{...obligation.witness,spanMs:[0,251]}}]}).unlinked.reference,1);
  const sparse=API.filter(e=>e.name!=='setLayout.check');
  assert.ok(!run(wants,brief,[...sparse,{name:'setLayout.check',dynamic:true}]).obligations[0].witness.consult.includes('setLayout.check'));
  for (const bad of [{...r,source:'verified'},{...r,spanMs:[250,0]},{...r,channel:'spawn.model'},
    {...r,take:'../untrusted'},{...r,token:'never export'},{...r,verdict:'verified'}, {ref:x.ref}])
    assert.throws(()=>run({...wants,receipts:[bad]}),/game\.worksheet/);
  assert.throws(()=>run({...wants,receipts:Array(17).fill(r)}),/at most 16 receipts/);
  const ob=Array.from({length:12},(_,i)=>({...obligation,id:'rehearsal-obligation-'+i}));
  const initially=run({obligations:ob});
  const many=run({obligations:ob,receipts:Array.from({length:16},(_,i)=>({
    ...r,take:'independent-attempt-label-'+i,ref:initially.obligations[i%12].witness.ref
  }))});
  assert.equal(many.obligations.flatMap(o=>o.witness.reports).length,16);
  assert.ok(JSON.stringify(many,null,1).length<14000);
});
