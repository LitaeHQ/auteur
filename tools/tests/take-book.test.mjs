import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/take_book.mjs';

const make=(opts={})=>install({GtaError:Error,...opts}).globals.takeBook;
const stage={id:'stage',kind:'staging',body:{mark:[0,0,1]}};
const camera={id:'wide',kind:'camera',body:{lensDeg:45,offset:[0,-6,2]},uses:['stage']};
const light={id:'light',kind:'lighting',body:{colour:'pink'}};
const cut={id:'cut',kind:'edit',body:{atFrame:24},uses:['wide','light']};
const book=[stage,camera,light,cut];
function pin(t,cards) {
  const sums=t.check(cards).cards;
  return cards.map(c=>({...c,checkedAgainst:sums.find(r=>r.id===c.id).seal}));
}
const row=(check,id)=>check.cards.find(x=>x.id===id);
const set=(a,id,fields)=>a.map(c=>c.id===id?{...c,...fields}:c);

test('dependency seals are deterministic, transitive and do not treat review marks as authored changes',()=>{
  const t=make(), b=pin(t,book);
  assert.equal(t.check(b).state,'matching_marks');
  assert.equal(t.check(b).verified,null);
  assert.equal(t.check([]).state,'empty');
  const reordered=b.toReversed().map(c=>c.id==='wide'?{...c,body:{offset:[0,-6,2],lensDeg:45}}:
    c.id==='cut'?{...c,uses:c.uses.toReversed()}:c);
  assert.equal(t.check(b).key,t.check(reordered).key);
  const c=set(b,'stage',{body:{mark:[3,0,1]}});
  const result=t.check(c);
  assert.equal(result.state,'needs_review');
  assert.deepEqual(result.reviewNeeded,['cut','stage','wide']);
  assert.deepEqual(row(result,'cut').upstreamReview,['stage','wide']);
  assert.equal(row(result,'light').mark,'matching');
  assert.equal(row(result,'wide').mark,'stale');
  const d=t.compare(b,c);
  assert.deepEqual(d.changes.map(x=>[x.id,x.change,x.upstream]),[
    ['cut','dependency_changed',['stage']],['stage','authored',undefined],['wide','dependency_changed',['stage']],
  ]);
  assert.equal(t.compare(book,b).changes.length,4);
  assert.ok(t.compare(book,b).changes.every(x=>x.change==='review_mark'));
});

test('removed sources and multi-node cycles give a precise blocked branch',()=>{
  const t=make(), result=t.check([
    {id:'a',kind:'brief',uses:['b'],body:{}},
    {id:'b',kind:'brief',uses:['a'],body:{}},
    {id:'c',kind:'brief',uses:['b','missing'],body:{}},light,
  ]);
  assert.equal(result.state,'blocked');
  assert.deepEqual(result.issues,[{kind:'cycle',cards:['a','b','a']},{kind:'missing',id:'c',uses:['missing']}]);
  assert.deepEqual(row(result,'c').held,['b','missing']);
  assert.equal(row(result,'light').mark,'unmarked');
  assert.equal(row(result,'a').seal,null);
  const d=t.compare(book,book.filter(x=>x.id!=='stage'));
  assert.equal(d.state,'blocked');
  assert.deepEqual(d.changes.map(x=>[x.id,x.change,x.upstream]),[
    ['cut','dependency_blocked',['stage']],['stage','dropped',undefined],['wide','dependency_blocked',['stage']],
  ]);
});

test('parallel edited cards merge but produce fresh review needs across both lanes',()=>{
  const t=make(), base=pin(t,book);
  const left=pin(t,set(base,'stage',{body:{mark:[2,0,1]}}));
  const right=pin(t,set(base,'light',{body:{colour:'gold'}}));
  const m=t.merge(base,left,right);
  assert.equal(m.state,'merged');
  assert.deepEqual(m.reviewMarksCleared,['cut']);
  assert.deepEqual(m.review.reviewNeeded,['cut']);
  const page=t.page(m);
  const joined=JSON.parse(page.json);
  assert.equal(page.key,t.check(joined).key);
  assert.equal(joined.find(c=>c.id==='stage').body.mark[0],2);
  assert.equal(joined.find(c=>c.id==='light').body.colour,'gold');
  assert.equal(row(t.check(joined),'wide').mark,'matching');
  assert.equal(row(t.check(joined),'cut').mark,'unmarked');
  assert.equal(t.check(pin(t,joined)).state,'matching_marks');
});

test('same edit coalesces, but explicit unmark is preserved when the other branch keeps the mark',()=>{
  const t=make(), baseline=pin(t,book);
  const same=set(baseline,'wide',{body:{lensDeg:75}});
  const m=t.merge(baseline,same,set(same,'light',{checkedAgainst:null}));
  assert.equal(m.state,'merged');
  assert.equal(m.conflicts.length,0);
  const cards=t.check(JSON.parse(t.page(m).json)).cards;
  assert.equal(cards.find(x=>x.id==='light').mark,'unmarked');
  assert.equal(cards.find(x=>x.id==='wide').mark,'stale');
});

test('same-card edit, delete/edit and add/add choices are pinned to examined candidates',()=>{
  const t=make();
  const base=[stage,camera,light], l=[stage,{...camera,body:{lensDeg:90}},
    {id:'music',kind:'audio',body:{style:'strings'}}];
  const r=[stage,{...camera,body:{lensDeg:55}},{...light,body:{tint:'amber'}},
    {id:'music',kind:'audio',body:{style:'organ'}}];
  const m=t.merge(base,l,r);
  assert.equal(m.state,'conflict');
  assert.deepEqual(m.conflicts.map(c=>[c.id,c.type]),[
    ['light','edit_delete'],['music','competing_additions'],['wide','competing_edits'],
  ]);
  assert.throws(()=>t.page(m),/successful merge/);
  const p={wide:{use:'left',match:m.conflicts[2].key}};
  const pending=t.merge(base,l,r,{resolve:p});
  assert.equal(pending.state,'conflict');
  assert.deepEqual(pending.resolved,[{id:'wide',use:'left'}]);
  assert.throws(()=>t.merge(base,l,set(r,'wide',{body:{lensDeg:48}}),{resolve:p}),/exact candidates for wide/);
  assert.throws(()=>t.merge(base,l,l,{resolve:p}),/no conflict/);
  const both={...p,light:{use:'drop',match:m.conflicts[0].key},
    music:{use:'right',match:m.conflicts[1].key}};
  const out=t.merge(base,l,r,{resolve:both});
  assert.equal(out.state,'merged');
  const cards=JSON.parse(t.page(out).json);
  assert.deepEqual(cards.map(x=>x.id),['music','stage','wide']);
  assert.equal(cards[0].body.style,'organ');
  assert.equal(cards[2].body.lensDeg,90);
});

test('valid source books can merge to an invalid graph; no partial export',()=>{
  const t=make(), left=[stage], right=[stage,{...light,uses:['stage']},camera];
  const deleted=t.merge([stage,light],left,right);
  assert.equal(deleted.state,'conflict');
  const resolved=t.merge([stage,light],left,right,{resolve:{light:{match:deleted.conflicts[0].key,use:'drop'}}});
  assert.equal(resolved.state,'merged');
  const orphan=t.merge([stage],[],[stage,camera]);
  assert.equal(orphan.state,'invalid');
  assert.deepEqual(orphan.review.issues,[{kind:'missing',id:'wide',uses:['stage']}]);
  assert.throws(()=>t.page(orphan),/successful merge/);
  const cyclic=t.merge([stage,camera].map(x=>({...x,uses:[]})),
    [{...stage,uses:['wide']},{...camera,uses:[]}],[stage,camera]);
  assert.equal(cyclic.state,'invalid');
  assert.deepEqual(cyclic.review.issues,[{kind:'cycle',cards:['stage','wide','stage']}]);
  assert.equal(t.merge([camera],[camera],[camera]).inputIssues.length,3);
  const leftMore=[...Array(11)].map((_,i)=>({id:'l'+i,kind:'lighting',body:{}}));
  const rightMore=[...Array(11)].map((_,i)=>({id:'r'+i,kind:'camera',body:{}}));
  assert.equal(t.merge([],leftMore,rightMore).state,'invalid');
  assert.throws(()=>t.merge([],Array.from({length:20},(_,i)=>({id:'l'+i,kind:'lighting',body:{}})),
    Array.from({length:20},(_,i)=>({id:'r'+i,kind:'camera',body:{}}))),/36 distinct/);
});

test('large portable pages do not split cards; fork edits and forged summaries cannot alter export',()=>{
  let session={};
  const t=make({E:{als:{getStore:()=>session}}});
  const b=[...Array(10)].map((_,i)=>({id:'b'+i,kind:'asset',body:{label:'x'.repeat(1700),note:'y'.repeat(1700)}}));
  const m=t.merge(b,b,b);
  const cards=[];
  for(let i=0;i!==null;) {
    const p=t.page(m,{from:i});
    assert.equal(p.key,m.review.key);
    assert.ok(p.json.length<=5000);
    const rows=JSON.parse(p.json);
    assert.equal(rows.length,1);
    cards.push(...rows);i=p.next;
  }
  assert.equal(cards.length,10);
  assert.equal(t.check(cards).key,m.review.key);
  cards[0].body.label='tampered';
  m.review.key='not real';
  assert.notEqual(t.check(cards).key,t.page(m).key);
  assert.throws(()=>t.page({...m}),/successful merge/);
  assert.throws(()=>t.page(m,{from:10}),/available card/);
  session={};
  assert.throws(()=>t.page(m),/same|this script/);
});

test('reject invalid authored data, receipt inputs and review marks without calling user behavior',()=>{
  let ran=0;
  const t=make();
  const cases=[
    [{...stage,body:new Proxy({}, {ownKeys(){ran++;return [];}})}],
    [{...stage,body:{get x(){ran++;}}}],
    [{...stage,body:{x:()=>ran++}}],
    [{...stage,body:{x:new Date()}}],
    [{...stage,body:{x:[0,,9]}}],
    [{...stage,body:{x:Infinity}}],
    [{...stage,body:JSON.parse('{"__proto__":{}}')}],
    [{...stage,checkedAgainst:'approved'}],
    [{...stage,kind:'execute'}],
    [{...stage,uses:['wide','wide']}],
    [stage,stage],
  ];
  for(const c of cases) assert.throws(()=>t.check(c),/takeBook:/);
  assert.equal(ran,0);
  const title={...stage,body:{note:'Text only, not a script'}};
  assert.equal(t.check([title]).verified,null);
});

test('public MCP help, merge and page preserve parallel creative changes while invalidating a stale cut',{timeout:300000},async()=>{
  const token='take-book-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'takeBook.merge'});
    assert.match(help.content[0].text,/takeBook\.merge\(base,left,right/);
    const r=await call('run',{code:`
const raw=${JSON.stringify(book)};
const inspect=takeBook.check(raw);
const base=raw.map(c=>({...c,checkedAgainst:inspect.cards.find(r=>r.id===c.id).seal}));
const left=base.map(c=>c.id==="stage"?{...c,body:{mark:[2,0,1]}}:c);
const right=base.map(c=>c.id==="light"?{...c,body:{colour:"amber"}}:c);
const m=takeBook.merge(base,left,right);
const p=takeBook.page(m);
const draft=JSON.parse(p.json), check=takeBook.check(draft);
return {stage:draft.find(c=>c.id==="stage").body.mark,colour:draft.find(c=>c.id==="light").body.colour,
  notes:check.cards.map(c=>[c.id,c.mark]),branches:takeBook.compare(base,draft).changes.map(c=>[c.id,c.change]),
  matchingKey:p.key===check.key,verified:m.verified,executed:m.executed};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v,{stage:[2,0,1],colour:'amber',
      notes:[['cut','stale'],['light','stale'],['stage','stale'],['wide','stale']],
      branches:[['cut','dependency_changed'],['light','authored'],['stage','authored'],['wide','dependency_changed']],
      matchingKey:true,verified:null,executed:false});
  } finally { close(); }
});
