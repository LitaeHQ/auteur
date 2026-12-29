// Deterministic multi-turn transport regression, not an agent success metric.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const slot='auteur-worksheet-evolution-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const brief=[
  'Reuse the tide clock layout on another stage, rotated 90 degrees around the fountain.',
  'Check whether the copper dial is on the destination mark using independent pose readbacks.',
  'Film a baggage tram rolling past the dial while keeping the dial stationary on the left of the frame throughout.',
  'Show the etched numerals clearly during the pass.',
  'Verify the cleanup of the fixture before the next take.',
].join(' ');
const locate=p=>{const a=brief.indexOf(p);assert.ok(a>=0,p);return [a,a+p.length];};
const obligation=(id,text,channel,role,spanMs)=>({id,span:locate(text),...(channel && {witness:{channel,role,spanMs}})});
const obligations=[
  obligation('transfer','Reuse the tide clock layout on another stage'),
  obligation('on-mark','copper dial is on the destination mark','mark','dial',[0,200]),
  obligation('passing','baggage tram rolling past the dial','travel','tram',[500,1500]),
  obligation('stationary','dial stationary','hold','dial',[500,1500]),
  obligation('left','left of the frame throughout','framing','dial',[500,1500]),
  obligation('appearance','etched numerals clearly','appearance','dial',[600,1400]),
  obligation('restore','cleanup of the fixture','cleanup','dial',[1500,2000]),
];

test('12 successive disconnected MCP turns preserve the evidence questions when reports disagree', {timeout:300000}, async()=>{
  const {call,close}=await import('../mcp-call.mjs');
  const claims=[];
  let turns=0;
  async function ask(code) {
    turns++;
    const reply=await call('run',{code});
    const message=reply?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!reply?.isError,message);
    assert.equal(reply?._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.doesNotMatch(message,/\(cut:|nested too deep/);
    return JSON.parse(m[1]);
  }
  function sheet(text=brief, chosen=obligations, receipts=claims) {
    return ask('return await game.worksheet('+JSON.stringify(text)+','+JSON.stringify({obligations:chosen,receipts})+')');
  }
  const row=(s,id)=>s.obligations.find(o=>o.id===id);
  const receipts=(s,id)=>row(s,id).witness.reports;
  function expectOpen(s,original) {
    assert.equal(s.planState,'blocked');
    assert.equal(s.runtimeTrusted,false);
    assert.equal(s.gameActions,false);
    assert.equal(s.semanticVerdict,null);
    assert.equal(Object.hasOwn(s,'steps'),false);
    assert.deepEqual(s.obligations.map(r=>[r.id,r.span,r.obligation]),obligations.map(r=>[r.id,r.span,'open']));
    if (original) {
      assert.equal(s.blockerCount,original.blockerCount);
      assert.deepEqual(s.clauses,original.clauses);
      assert.deepEqual(s.obligations.map(r=>r.witness?.ref),original.obligations.map(r=>r.witness?.ref));
    }
  }
  try {
    // 1. Discover the original brief without a prior reviewed call sequence.
    const empty=await sheet(brief,[],[]);
    assert.equal(empty.planState,'blocked');
    assert.ok(empty.clauses.every(c=>c.unassigned.length===1));
    // 2. Carry explicit scope, including requirements unrecognized by prose routing.
    const original=await sheet();
    expectOpen(original);
    assert.ok(original.clauses.some(c=>c.unmet?.includes('set-transfer')));
    assert.ok(original.clauses.some(c=>c.unmet?.includes('screen-hold')));
    // 3. Read exact contracts; none of these methods runs or is an execution green light.
    const wanted=['passing','left','appearance','restore'].flatMap(id=>row(original,id).witness.consult);
    const exact=[...new Set(wanted)];
    const help=await ask('const c=await game.contracts('+JSON.stringify(exact)+');return {names:c.available.map(r=>r.name),unresolved:c.unresolved,executed:c.executed}');
    assert.deepEqual(help,{names:exact,unresolved:[],executed:false});
    assert.ok(exact.includes('journey.watch') && exact.includes('composition.audit') && exact.includes('capture.observe') && exact.includes('recovery.verify'));

    function report(id,overrides={}) {
      const {ref,role,spanMs,channel,kind}=row(original,id).witness;
      return {ref,role,spanMs,channel,kind,verdict:'supports',source:'fixture',take:'one',...overrides};
    }
    // 4. A driver-task acknowledgement uses the right role/interval but is not movement evidence.
    claims.push(report('passing',{source:'game',kind:'dispatch'}));
    let s=await sheet(); expectOpen(s,original);
    assert.deepEqual(s.unlinked,{reference:0,scope:0,kind:1});
    assert.deepEqual(receipts(s,'passing'),[]);
    // 5. A separately calculated synthetic pose pass can be recorded only as a fixture report.
    const poseReceipt=report('passing');
    const outcome=await ask('const r=continuity.analyse([0,2,4,5].map((x,i)=>({startMs:550+i*200,endMs:550+i*200,poses:{tram:{pos:[x,0,0],rotDeg:[0,0,0]}}})),{sequence:[{role:"tram",metric:"travelM",min:4}]});return {source:r.source,state:r.state};');
    assert.deepEqual(outcome,{source:'provided',state:'observed'});
    claims.push(poseReceipt);
    // 6. The receipt is indexed, without promoting the fixture or other missing evidence.
    s=await sheet(); expectOpen(s,original);
    assert.deepEqual(receipts(s,'passing'),[{source:'fixture',take:'one',verdicts:['supports']}]);
    // 7. A contradictory report from a simulator remains a different group, not averaged.
    claims.push(report('passing',{source:'simulator',verdict:'contradicts'}));
    s=await sheet(); expectOpen(s,original);
    assert.deepEqual(receipts(s,'passing'),[{source:'fixture',take:'one',verdicts:['supports']},{source:'simulator',take:'one',verdicts:['contradicts']}]);
    // 8. Incorrect identities and shifted receipt windows cannot migrate to a slot.
    claims.push(report('stationary',{role:'tram'}),report('passing',{spanMs:[501,1500]}));
    s=await sheet(); expectOpen(s,original);
    assert.equal(s.unlinked.scope,2);
    assert.deepEqual(receipts(s,'stationary'),[]);
    // 9. A mechanical screenshot statistic cannot close an appearance review.
    claims.push(report('appearance',{kind:'measurement'}));
    s=await sheet(); expectOpen(s,original);
    assert.equal(s.unlinked.kind,2);
    assert.deepEqual(receipts(s,'appearance'),[]);
    // 10. Only the fictional human appearance label matches that channel; no pixels are opened.
    claims.push(report('appearance',{source:'provided',take:'clip-a',verdict:'unknown'}));
    s=await sheet(); expectOpen(s,original);
    assert.deepEqual(receipts(s,'appearance'),[{source:'provided',take:'clip-a',verdicts:['unknown']}]);
    // 11. Opposite cleanup claims of the same alleged take cannot hide each other or be verified.
    claims.push(report('restore',{source:'game'}),report('restore',{source:'game',verdict:'contradicts'}));
    s=await sheet(); expectOpen(s,original);
    assert.deepEqual(receipts(s,'restore'),[{source:'game',take:'one',verdicts:['contradicts','supports']}]);
    // 12. The user's appended colour obligation changes exact brief identity;
    // unassigned text stays visible and all previous refs fail to migrate.
    s=await sheet(brief+' Keep the gold lettering exactly the same colour.');
    expectOpen(s);
    assert.notEqual(s.briefHash,original.briefHash);
    assert.equal(s.unlinked.reference,claims.length);
    assert.ok(s.clauses.at(-1).unassigned.length);
    assert.ok(s.obligations.filter(r=>r.witness).every(r=>!r.witness.reports.length));
    assert.equal(turns,12);
  } finally { close(); }
});
