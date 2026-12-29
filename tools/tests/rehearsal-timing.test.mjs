// An independent integer brute-force oracle and one disconnected MCP run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { solve } from '../../mcp/lang/modules/rehearsal.mjs';

const slot='auteur-rehearsal-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const cueSpec=()=>({durationMs:5000,phases:[
  {id:'signal',startMs:[800,1100],lengthMs:[0,0]},
  {id:'rotate',lengthMs:[900,1300]},
  {id:'reader',startMs:[800,1400],lengthMs:[1000,1700]},
  {id:'wide',startMs:[1000,1000],endMs:[3400,3400],lengthMs:[0,5000]},
  {id:'restore',lengthMs:[800,1000]},
],rules:[
  {id:'reaction-delay',from:'signal.start',to:'rotate.start',gapMs:[300,550]},
  {id:'both-in-take',overlap:['rotate','reader','wide'],minMs:700},
  {id:'warmup-tail',inside:['rotate','wide'],padMs:[100,250]},
  {id:'preserve-take',from:'wide.end',to:'restore.start',gapMs:[200,300]},
]});
const phase=(r,id)=>r.phases.find(p=>p.id===id);
const rule=(r,id)=>r.rules.find(p=>p.id===id);

test('joint schedules reserve setup, overlap and restoration without guessing cue times',()=>{
  const spec=cueSpec(), a=solve(spec), b=solve({...spec,choose:'latest'});
  assert.equal(a.state,'planned');
  assert.equal(b.state,'planned');
  assert.deepEqual(phase(a,'rotate').spanMs,[1100,2000]);
  assert.deepEqual(phase(b,'rotate').spanMs,[1650,2950]);
  assert.deepEqual(phase(a,'rotate').startRangeMs,[1100,1650]);
  assert.deepEqual(phase(a,'rotate').endRangeMs,[2000,2950]);
  assert.deepEqual(phase(a,'rotate').lengthRangeMs,[900,1300]);
  assert.equal(rule(a,'both-in-take').overlapMs,700);
  assert.deepEqual(rule(a,'warmup-tail').paddingMs,[100,1400]);
  assert.deepEqual(phase(a,'restore').spanMs,[3600,4400]);
  assert.deepEqual(phase(b,'restore').spanMs,[3700,4700]);
  assert.deepEqual(a.conflict,[]);
  assert.equal(a.executed,false);
  a.limits.length=0;
  assert.ok(solve(spec).limits.length);
  assert.equal(spec.phases[1].startMs,undefined);
});

test('one unsafe lag plus horizon cannot be masked by unrelated phases',()=>{
  const spec={durationMs:1700,phases:[
    {id:'motion',startMs:[200,200],lengthMs:[1000,1000]},
    {id:'settle',lengthMs:[500,500]},
    {id:'unrelated',lengthMs:[50,50]},
  ],rules:[{id:'motion-first',from:'motion.end',to:'settle.start',gapMs:[100,300]}]};
  const r=solve(spec);
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.conflict,[
    {origin:'horizon'},
    {origin:'phase',id:'motion',field:'lengthMs'},
    {origin:'phase',id:'motion',field:'startMs'},
    {origin:'phase',id:'settle',field:'lengthMs'},
    {origin:'rule',id:'motion-first'},
  ]);
  assert.deepEqual(r.phases,[]);
  assert.deepEqual(r.rules,[]);
  assert.equal(solve({...spec,durationMs:1800}).state,'planned');
  assert.equal(solve({...spec,rules:[]}).state,'planned');
});

test('a group overlap is the common intersection, not adjacency or pair count',()=>{
  const spec={durationMs:2200,phases:[
    {id:'left',lengthMs:[800,800],startMs:[0,0]},
    {id:'middle',lengthMs:[800,800],startMs:[600,600]},
    {id:'right',lengthMs:[800,800],startMs:[1200,1200]},
  ]};
  const overlaps=(a,b)=>({id:a+'-'+b,overlap:[a,b],minMs:100});
  assert.equal(solve({...spec,rules:[overlaps('left','middle'),overlaps('middle','right')]}).state,'planned');
  const r=solve({...spec,rules:[{id:'all',overlap:['left','middle','right'],minMs:100}]});
  assert.equal(r.state,'blocked');
  assert.ok(r.conflict.some(x=>x.id==='all'));
  assert.ok(!r.conflict.some(x=>x.id==='middle'));
  assert.equal(solve({...spec,rules:[],phases:[...spec.phases,{id:'instant',lengthMs:[0,0]}]}).state,'planned');
});

test('signed gaps and fixed markers do not invent ordering or duration slack',()=>{
  const r=solve({durationMs:500,phases:[
    {id:'lead',lengthMs:[100,100],startMs:[200,200]},
    {id:'mark',lengthMs:[0,0],startMs:[0,500]},
  ],rules:[{id:'preview',from:'lead.start',to:'mark.end',gapMs:[-100,-100]}]});
  assert.deepEqual(phase(r,'mark').spanMs,[100,100]);
  assert.deepEqual(phase(r,'mark').lengthRangeMs,[0,0]);
  assert.equal(rule(r,'preview').gapMs,-100);
});

function enumerate(data) {
  const found=[]; const vals={}, phases=data.phases, range=(n,[a,b])=>n>=a && n<=b;
  function collect(i) {
    if (i===phases.length) {
      for (const r of data.rules) {
        if (r.overlap) {
          const s=Math.max(...r.overlap.map(id=>vals[id+'.start'])), e=Math.min(...r.overlap.map(id=>vals[id+'.end']));
          if (e-s<r.minMs) return;
        } else if (r.inside) {
          const [a,b]=r.inside;
          if (vals[a+'.start']-vals[b+'.start']<r.padMs[0] || vals[b+'.end']-vals[a+'.end']<r.padMs[1]) return;
        } else if (!range(vals[r.to]-vals[r.from],r.gapMs)) return;
      }
      found.push({...vals}); return;
    }
    const p=phases[i];
    for (let s=0;s<=data.durationMs;s++) for (let e=s;e<=data.durationMs;e++) {
      if (!range(e-s,p.lengthMs) || p.startMs && !range(s,p.startMs) || p.endMs && !range(e,p.endMs)) continue;
      vals[p.id+'.start']=s; vals[p.id+'.end']=e; collect(i+1);
    }
  }
  collect(0); return found;
}

test('earliest and latest assignments and tight ranges match exhaustive enumeration',()=>{
  let seed=12719, nFit=0, nFail=0;
  const rand=limit=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%limit;};
  for (let i=0;i<96;i++) {
    const horizon=4+rand(3);
    const s={durationMs:horizon,phases:['a','b','c'].map(id=>{
      const min=rand(3), start=rand(horizon);
      return {id,lengthMs:[min,min+rand(4)],...(rand(3)===0 && {startMs:[start,start+rand(3)]})};
    }),rules:[
      {id:'lag',from:'a.end',to:'b.start',gapMs:[-2+rand(4),2+rand(3)]},
      ...(i%3===0 ? [{id:'overlap',overlap:['b','c'],minMs:1+rand(2)}] : []),
      ...(i%4===0 ? [{id:'guard',inside:['c','a'],padMs:[rand(2),rand(2)]}] : []),
    ]};
    const oracle=enumerate(s);
    const first=solve(s), last=solve({...s,choose:'latest'});
    if (!oracle.length) {
      nFail++;
      assert.equal(first.state,'blocked'); assert.ok(first.conflict.length);
      continue;
    }
    nFit++;
    assert.equal(first.state,'planned');
    for (const [id,label,ext] of [[first,'earliest',Math.min],[last,'latest',Math.max]]) {
      const byId=Object.fromEntries(id.phases.flatMap(p=>[[p.id+'.start',p.spanMs[0]],[p.id+'.end',p.spanMs[1]]]));
      assert.ok(oracle.some(row=>Object.entries(byId).every(([k,n])=>n===row[k])),label+' assignment infeasible');
      for (const [k,value] of Object.entries(byId)) assert.equal(value,ext(...oracle.map(r=>r[k])),k);
    }
    for (const p of first.phases) {
      const d=oracle.map(o=>o[p.id+'.end']-o[p.id+'.start']);
      assert.deepEqual(p.lengthRangeMs,[Math.min(...d),Math.max(...d)]);
    }
  }
  assert.ok(nFit>10 && nFail>10);
});

test('bound strict data and keep dense outputs complete',()=>{
  let hit=0;
  assert.throws(()=>solve({get phases(){hit++; return[];}}),/enumerable data/);
  assert.throws(()=>solve(new Proxy({},{ownKeys(){hit++;return[];}})),/plain data/);
  const sparse=cueSpec(); delete sparse.phases[1];
  assert.throws(()=>solve(sparse),/dense bounded/);
  const bad=cueSpec(); bad.rules[0].to='nonexistent.end';
  assert.throws(()=>solve(bad),/existing phase/);
  const unresolved=cueSpec(); unresolved.phases[1].startMs=[100,99];
  assert.throws(()=>solve(unresolved),/integer range/);
  assert.equal(hit,0);
  const phases=Array.from({length:16},(_,i)=>({id:'rehearsal-phase-long-id-'+i,
    lengthMs:[0,60000],startMs:[0,30000],endMs:[25000,60000]}));
  const spec={durationMs:60000,phases,rules:Array.from({length:32},(_,i)=>({
    id:'shared-overlap-rule-number-'+i,overlap:[phases[i%16].id,phases[(i+1)%16].id],minMs:50,
  }))};
  const r=solve(spec);
  assert.equal(r.state,'planned');
  assert.equal(r.phases.length,16);
  assert.equal(r.rules.length,32);
  assert.ok(JSON.stringify(r,null,1).length<13000);
});

test('real disconnected MCP turns a flexible timed brief into evidence windows, not a game script', {timeout:300000}, async()=>{
  const { call,close }=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'rehearsal.solve'});
    assert.match(help.content[0].text,/marginal ranges/);
    const reply=await call('run',{code:[
      'const spec='+JSON.stringify(cueSpec()),
      'const r=rehearsal.solve(spec)',
      'const spans=Object.fromEntries(r.phases.map(p=>[p.id,p.spanMs]))',
      'const opposite=rehearsal.solve({...spec,rules:[...spec.rules,{id:"wait-for-reset",from:"restore.end",to:"rotate.start",gapMs:[0,500]}]})',
      'const plan=composition.plan({durationMs:spec.durationMs,maxGapMs:500,lanes:[{id:"rotate",kind:"travel",role:"weather-vane",spanMs:spans.rotate,metres:1},',
      '{id:"reader",kind:"hold",role:"reader",spanMs:spans.reader,metres:.1},{id:"manual",kind:"visual",spanMs:spans.wide}],',
      'together:[{lanes:["rotate","reader","manual"],minMs:700}]} )',
      'return {move:r.state,executed:r.executed,contradiction:opposite.state,conflict:opposite.conflict,plan:plan.state,overlap:plan.overlaps[0].spanMs,visibility:plan.visibility}',
    ].join('\n')});
    const message=reply?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!reply?.isError,message);
    assert.equal(reply?._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    const r=JSON.parse(m[1]);
    assert.deepEqual({move:r.move,executed:r.executed,plan:r.plan,overlap:r.overlap,visibility:r.visibility},
      {move:'planned',executed:false,plan:'planned',overlap:[1100,1800],visibility:null});
    assert.equal(r.contradiction,'blocked');
    assert.ok(r.conflict.some(g=>g.id==='wait-for-reset'));
  } finally { close(); }
});
