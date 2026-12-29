import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, checks, install } from '../../mcp/lang/modules/revision.mjs';
import { install as blocking } from '../../mcp/lang/modules/blocking.mjs';

const {compare} = install({GtaError:Error}).globals.revision;
const {plan} = blocking({GtaError:Error}).globals.blocking;
const marks = {a:{pos:[0,0,0]}, b:{pos:[2,0,0]}, c:{pos:[2,3,1]}};
const anchors = ['a','b','c'];
const near = (x,y) => assert.ok(Math.abs(x-y)<1e-8, x+' != '+y);

test('one fitted transform ignores common yaw and translation, not individual deviations', () => {
  const stage = (origin,headingDeg) => plan({origin,headingDeg,marks:{
    a:{offset:[0,0,0]}, b:{offset:[2,0,0]}, c:{offset:[3,2,1]}, lead:{offset:[0,6,0],turnDeg:320}
  }});
  const reference=stage([8,-4,2],62);
  for (const yaw of [-360,-181,-135,-30,0,14,92,180,359]) {
    const candidate=stage([102,40,9],62+yaw);
    const r=compare(reference,candidate,{anchors,tolM:0,tolDeg:0});
    assert.equal(r.source,'provided');
    assert.equal(r.state,'compared');
    assert.equal(r.spacing.compared,6);
    assert.equal(r.spacing.changed,0);
    near(r.alignment.maxErrorM,0);
    for (const row of Object.values(r.roles)) assert.ok(!row.restore);
    candidate.marks.lead.pos[2]+=.7;
    candidate.marks.lead.pos[0]-=1;
    candidate.marks.lead.headingDeg+=354;
    const saved=structuredClone(candidate);
    const result=compare(reference,candidate,{anchors});
    const {offsetM,turnDeg}=result.roles.lead.restore;
    [1,0,-.7].forEach((v,i)=>near(offsetM[i],v));
    near(turnDeg,6);
    assert.deepEqual(candidate,saved);
  }
});

test('world differences are signed, separate from footprint changes and inclusive at the tolerance', () => {
  const before = {marks:{star:{pos:[0,0,0],headingDeg:358,radiusM:.6}}};
  const after = {marks:{star:{pos:[.1,0,0],headingDeg:1,radiusM:.3}}};
  const r = compare(before,after);
  assert.equal(r.alignment.mode,'world');
  assert.equal(r.roles.star.radiusDeltaM,-.3);
  assert.equal(r.roles.star.restore,undefined);
  assert.deepEqual(compare(before,after,{tolM:0,tolDeg:0}).roles.star.restore,{offsetM:[-.1,0,0],turnDeg:-3});
  const invalid = compare({...before,ok:false},after,{tolM:0,tolDeg:0});
  assert.equal(invalid.state,'partial');
  assert.equal(invalid.roles.star.restore,undefined);
  delete after.marks.star.headingDeg;
  assert.equal(compare(before,after).roles.star.headingUnknown,true);
});

test('unresolved registration never falls back to absolute offsets or fits scale or reflections', () => {
  for (const m of [
    {...marks,b:{pos:[4,0,0]}},
    {...marks,c:{pos:[2,-3,1]}},
    {...marks,c:{pos:[2,3,2]}},
    {a:marks.a,b:marks.b},
  ]) {
    const result=compare({marks},{marks:m},{anchors});
    assert.equal(result.alignment.mode,'unresolved');
    assert.ok(Object.values(result.roles).every(r=>!r.restore));
    assert.equal(result.state,'partial');
  }
  const short = {marks:{a:marks.a,b:{pos:[.01,0,0]}}};
  assert.equal(compare(short,short,{anchors:['a','b']}).alignment.mode,'unresolved');
  const stretched=compare({marks},{marks:{...marks,b:{pos:[4,0,0]}}},{anchors});
  assert.equal(stretched.spacing.rows[0].deltaM,2);
});

test('cast swaps, label collisions, absent labels and renamed roles never become positional fixes', () => {
  const cast={a:'p',b:'q',c:'s'};
  const ref = {marks,cast};
  const changed = {a:marks.b,b:marks.a,c:{pos:[3,3,1]}};
  const swapped = {marks:changed,cast:{a:'q',b:'p',c:'s'}};
  const r = compare(ref,swapped);
  assert.equal(r.roles.a.previousNowAt,'b');
  assert.equal(r.roles.a.replacementFrom,'b');
  assert.ok(!r.roles.a.restore && !r.roles.b.restore);
  assert.deepEqual(r.roles.c.restore.offsetM,[-1,0,0]);
  assert.equal(compare(ref,swapped,{anchors}).alignment.mode,'unresolved');
  const duplicate = compare(ref,{marks:changed,cast:{...cast,b:'p'}});
  assert.equal(duplicate.roles.a.reason,'ambiguous cast label');
  assert.equal(duplicate.roles.b.reason,'ambiguous cast label');
  const partial = {marks,cast:{a:'p'}};
  assert.equal(compare(partial,partial,{anchors}).alignment.mode,'unresolved');
  assert.equal(compare(ref,{marks:changed}).roles.a.reason,'missing cast label');
  const renamed=compare(ref,{marks:{host:marks.a},cast:{host:'p'}});
  assert.equal(renamed.roles.host.replacementFrom,'a');
  assert.equal(renamed.roles.a.previousNowAt,'host');
  assert.equal(renamed.roles.a.unpaired,'reference only');
});

test('a failed pose is not the origin; partial check data still expose the sampled deviations', () => {
  const candidate = {state:'partial',ok:false,roles:{
    a:{ok:false,pos:[1,0,0],headingDeg:15,handle:'private-a',posErrorM:1,headingErrorDeg:15},
    b:{ok:false,reason:'unknown',handle:'private-b'},
    c:{ok:true,pos:[2,3,1],headingDeg:90,handle:'private-c'},
  }};
  const result=compare({marks},candidate);
  assert.equal(result.state,'partial');
  assert.equal(result.spacing.compared,1);
  assert.equal(result.roles.b.unpaired,'unreadable pose');
  assert.deepEqual(result.roles.a.restore.offsetM,[-1,0,0]);
  assert.equal(result.visualConfirmed,null);
  assert.ok(!JSON.stringify(result).includes('private'));
  candidate.roles.b.pos=[0,5,0];
  const stale=compare({marks},candidate,{anchors});
  assert.equal(stale.alignment.mode,'unresolved');
  assert.equal(stale.spacing.compared,1);
  assert.throws(()=>compare({marks,state:'failed'},candidate),/revision.compare/);
});

test('all 120 changed pairs can be read in deterministic bounded pages', () => {
  const scene=x=>({marks:Object.fromEntries(Array.from({length:16},(_,i)=>['role'+i,{pos:[0,x*i,0]}]))});
  let pairStart=0;
  const rows=[];
  do {
    const {spacing}=compare(scene(2),scene(1),{pairStart});
    assert.equal(spacing.compared,120);
    assert.equal(spacing.changed,120);
    assert.equal(spacing.rows.length,6);
    rows.push(...spacing.rows);
    pairStart=spacing.next;
  } while (pairStart!==null && rows.length<=120);
  assert.equal(new Set(rows.map(r=>r.roles.join('/'))).size,120);
  assert.equal(rows[0].deltaM,-15);
  assert.equal(rows.at(-1).deltaM,-1);
});

test('reject malformed layouts and options rather than quietly guessing a frame', () => {
  const good = {marks};
  for (const x of [null,{},{marks:{}},{marks,roles:marks},{marks:{constructor:marks.a}},
    {marks:{a:{pos:[0,NaN,2]}}},{marks:{a:{pos:[0,,0]}}},{marks:{a:{offset:[0,0,0]}}},
    {marks,cast:{unknown:'a'}},{marks,cast:{a:42}},{marks:{a:{...marks.a,radiusM:-1}}}])
    assert.throws(()=>compare(good,x),/revision.compare/);
  for (const opts of [{anchors:[]},{anchors:['a','a']},{anchors:['a','bogus']},{tolM:-1},
    {tolDeg:Infinity},{pairStart:120},{anchor:'a'},{execute:true}])
    assert.throws(()=>compare(good,good,opts),/revision.compare/);
});

test('real disconnected MCP discovers compare and runs guide, example, verifier and full-sized report', {timeout:300000}, async () => {
  const id='auteur-revision-'+randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32' ? '\\\\.\\pipe\\'+id : join(tmpdir(),id);
  process.env.AUTEUR_DATA = join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    async function run(code) {
      const result=await call('run',{code});
      const text=result.content[0].text;
      assert.ok(!result.isError,text);
      assert.equal(result._meta.requests,0);
      return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    }
    const help=await call('help',{goal:api[0].name});
    assert.ok(help.content[0].text.includes(api[0].sig));
    assert.equal((await run(api[0].example)).executed,false);
    assert.equal(await run(checks[0].code),true);
    const examples=readFileSync(new URL('../../docs/revision.md',import.meta.url),'utf8').split('```js').slice(1).map(s=>s.split('```')[0]);
    assert.deepEqual((await run(examples[0])).roles.lead.restore.offsetM,[-2,0,0]);
    assert.equal((await run(examples[1])).roles.host.previousNowAt,'guest');
    const large=await run('const layout=x=>({marks:Object.fromEntries(Array.from({length:16},(_,i)=>["mark".repeat(11)+i,{pos:[x*i,x*i,0],headingDeg:x*20}]))});return revision.compare(layout(2),layout(1))');
    assert.equal(large.spacing.changed,120);
    assert.equal(large.spacing.next,6);
  } finally { close(); }
});
