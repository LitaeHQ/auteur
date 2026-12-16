import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/witness_set.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {witnessSet:{plan,audit}}=install(ctx).globals;
const numeric=(id,family,window,cost,predicts,extra={})=>({id,family,window,cost,kind:'number',predicts,...extra});
const visual=(id,family,window,cost,predicts,extra={})=>({id,family,window,cost,kind:'label',predicts,...extra});
function scene(){
  return {durationMs:2300,wanted:'carry',rivals:['frozen','wrong'],familyLosses:1,budget:8,
    probes:[numeric('pose','geometry',[750,1050],3,{carry:[.9,1.1],frozen:[0,.12],wrong:[0,.16]},{error:.05}),
      visual('frame','picture',[800,1150],4,{carry:['correct-handoff'],frozen:['still'],wrong:['other-actor']}),
      numeric('extra','geometry',[1500,1650],2,{carry:[.7,.9],frozen:[0,.12],wrong:[.7,.9]},{error:.05})]};
}
const spec=(probes,extra={})=>({durationMs:500,wanted:'carry',rivals:['frozen','wrong'],probes,...extra});

test('plan survives disappearance of a whole family without treating it as a received read',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');
  assert.equal(p.totalCost,7);
  assert.deepEqual(p.picked.map(x=>x.id),['pose','frame']);
  assert.ok(p.coverage.every(x=>x.required===2&&x.families.length===2));
  for(const r of [{id:'pose',startMs:820,endMs:860,value:1},{id:'frame',startMs:900,endMs:930,value:'correct-handoff'}]) {
    const a=audit(p,[r]);
    assert.equal(a.state,'compatible');
    assert.equal(a.reads.filter(r=>r.state==='missing').length,1);
    assert.ok(a.rivals.every(x=>x.excludedBy[0]===r.id&&x.families.length===1));
    assert.equal(a.runtimeVerified,null);
    assert.equal(a.visualConfirmed,null);
  }
  assert.equal(audit(p,[]).state,'inconclusive');
});

test('repeat windows from the same observation family do not buy redundancy',()=>{
  const s=scene();s.probes[1].family='geometry';
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.reason,'insufficient-distinguishing-families');
  assert.ok(p.short.every(x=>x.available.length===1));
});

test('numeric uncertainty expands both predictions, including touching boundaries, and missing rivals remain open',()=>{
  const p=numeric('a','geometry',[20,100],1,{carry:[.1,.2],frozen:[.4,.6],wrong:null},{error:.1});
  const a=plan(spec([p]));
  assert.equal(a.reason,'insufficient-distinguishing-families');
  assert.deepEqual(a.short.map(q=>q.rival),['frozen','wrong']);
  p.predicts.frozen=[.41,.6];p.predicts.wrong=[-.5,-.35];
  const b=plan(spec([p]));
  assert.equal(b.state,'planned');
  const r=audit(b,[{id:'a',startMs:25,endMs:30,value:.1}]);
  assert.equal(r.state,'compatible');
});

test('overlapping exclusive resource windows require a more expensive compatible recording plan',()=>{
  const s=scene();
  s.probes[0].exclusive='Screen';
  s.probes[1].exclusive='screen';
  s.probes.push(visual('later','picture',[1200,1400],5,s.probes[1].predicts,{exclusive:'screen'}));
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.picked.map(k=>k.id),['pose','later']);
  assert.equal(p.totalCost,8);
  s.budget=7;
  assert.equal(plan(s).reason,'cost-or-exclusive-windows');
});

test('minimum cost comes from the full coverage set, not independently cheapest checks or greedy gain',()=>{
  const frozen={carry:['yes'],frozen:['no'],wrong:['yes']},wrong={carry:['yes'],frozen:['yes'],wrong:['no']};
  const both={carry:['yes'],frozen:['no'],wrong:['no']};
  for(let loss=0;loss<=1;loss++) {
    for(let i=0;i<7;i++) {
      const probes=[visual('a','g0',[0,80],2+i%2,frozen),visual('b','g1',[25,110],1+((i+2)%3),both,{exclusive:'video'}),
        visual('c','g0',[40,75],2,wrong,{exclusive:'video'}),visual('d','g2',[135,185],4,both),
        visual('e','g2',[210,260],2,frozen),visual('f','g3',[275,300],2,wrong),visual('g','g1',[330,360],3,frozen)];
      let best=Infinity;
      for(let bits=1;bits<128;bits++) {
        const picked=probes.filter((_,k)=>bits&(1<<k));
        if(picked.some(p=>p.id==='b')&&picked.some(p=>p.id==='c'))continue;
        if(!['frozen','wrong'].every(r=>new Set(picked.filter(p=>p.predicts[r][0]==='no').map(p=>p.family)).size>=loss+1))continue;
        best=Math.min(best,picked.reduce((sum,p)=>sum+p.cost,0));
      }
      const p=plan(spec(probes,{familyLosses:loss}));
      assert.equal(p.state,'planned');
      assert.equal(p.totalCost,best);
    }
  }
});

test('contained read bracket and width are both required; values contradict only when admissible',()=>{
  const s=scene();s.probes[0].maxReadMs=90;
  const p=plan(s),q=audit(p,[
    {id:'pose',startMs:755,endMs:1055,value:0},
    {id:'frame',startMs:870,endMs:890,value:null},
  ]);
  assert.equal(q.state,'inconclusive');
  assert.deepEqual(q.reads.map(r=>r.state),['outside-window','unread']);
  const z=audit(p,[{id:'pose',startMs:800,endMs:920,value:0}]);
  assert.equal(z.reads[0].state,'too-wide');
  const k=audit(p,[{id:'pose',startMs:800,endMs:860,value:0},{id:'frame',startMs:950,endMs:985,value:'correct-handoff'}]);
  assert.equal(k.state,'contradicted');
  assert.deepEqual(k.reads[0].compatibleRivals,['frozen','wrong']);
});

test('an observation matching neither wanted nor rivals is an unresolved contradiction, not identification',()=>{
  const p=plan(scene()),q=audit(p,[{id:'frame',startMs:800,endMs:820,value:'unexpected'}]);
  assert.equal(q.state,'contradicted');
  assert.deepEqual(q.reads[1].compatibleRivals,[]);
  assert.equal(q.semanticVerdict,null);
});

test('budget exhaustion publishes no partial schedule and a forged read picker cannot be used',()=>{
  const p=plan({...scene(),maxNodes:1});
  assert.equal(p.state,'inconclusive');
  assert.equal(p.reason,'search-budget');
  assert.equal(p.picked,undefined);
  assert.throws(()=>audit(p,[]),/original successful/);
  const a=plan(scene());
  assert.throws(()=>audit({...a},[]),/original successful/);
  assert.throws(()=>audit(a,[{id:'extra',startMs:1520,endMs:1540,value:.8}]),/one scheduled probe/);
  assert.throws(()=>audit(a,[{id:'pose',startMs:800,endMs:808,value:1},{id:'pose',startMs:820,endMs:840,value:1}]),/one scheduled probe/);
});

test('printed schedule windows and later caller changes cannot fabricate admissible evidence',()=>{
  const s=scene(),p=plan(s);
  p.picked[0].window[0]=0;
  s.probes[0].window[0]=0;s.probes[0].predicts.carry[0]=0;
  const q=audit(p,[{id:'pose',startMs:40,endMs:60,value:1}]);
  assert.equal(q.reads[0].state,'outside-window');
  let accessed=false;
  const poison=scene();Object.defineProperty(poison.probes[0],'predicts',{get(){accessed=true;}});
  assert.throws(()=>plan(poison),/plain values/);
  assert.equal(accessed,false);
});

test('real disconnected MCP discovers evidence design and checks supplied readings with zero addon requests',async()=>{
  const key='auteur-witness-set-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?witness-set');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'witnessSet.plan'});
    assert.match(h.content[0].text,/missing family/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[1].example);
    assert.equal(out.state,'compatible');
    assert.deepEqual(out.reads.map(r=>r.state),['consistent-with-wanted','missing']);
    assert.equal(out.runtimeVerified,null);
  } finally { close(); }
});
