// Static staged-mark evidence, using deliberately supplied fixtures; no game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/set_layout.mjs';

const set = install({GtaError:Error}).globals.setLayout;
const sample='held-gull-1';
const fixture={
  anchors:{court:{pos:[10,20,1],yawDeg:90},exhibit:{from:'court',offset:[-2,0,0]}},
  assets:{base:{model:'ceramic_pedestal',source:'model',box:{min:[-.5,-.5,0],max:[.5,.5,.75]}},
    gull:{model:'porcelain_gull',source:'model',box:{min:[-.22,-.18,-.05],max:[.32,.18,.62]}},
    mesh:{label:'Possible foreground panel',source:'placeholder',box:{min:[-.65,-.04,0],max:[.65,.04,2]}}},
  props:{pedestal:{asset:'base',anchor:'exhibit',offset:[0,0,0]},
    gull:{asset:'gull',anchor:'exhibit',offset:[0,0,0],on:'pedestal',scale:1.25},
    panel:{asset:'mesh',anchor:'exhibit',offset:[0,-2.5,0]}},clearanceM:.1,
};
const expected=set.rebase(fixture,{anchor:'court',at:[60,120,2],yawDeg:0}).spec;
const base = {
  id:'obj:8',handle:'0xC:0x9',model:'ceramic_pedestal',kind:'object',exists:true,pos:[58,120,2],rotDeg:[0,0,0],
  baseBox:{model:'ceramic_pedestal',min:[-.5,-.5,0],max:[.5,.5,.75]},
  scaleEvidence:{method:'collision-top',sample,hit:'0xC:0x9',point:[58.35,120.35,2.75]},
};
const gull = {
  id:'obj:3',handle:'0xD:0x9',model:'porcelain_gull',kind:'object',exists:true,pos:[58,120,2.8125],rotDeg:[0,0,0],
  baseBox:{model:'porcelain_gull',min:[-.22,-.18,-.05],max:[.32,.18,.62]},
  scaleEvidence:{method:'collision-top',sample,hit:'0xD:0x9',point:[58,120,3.5875]},
};
const bindings={session:'fixture',roles:{pedestal:{id:base.id,handle:base.handle},gull:{id:gull.id,handle:gull.handle}}};
const packet={session:'fixture',sample,rows:[gull,base]}; // intentional reverse of binding order
const judge = (make=()=>{},more={})=>{
  const snapshot=structuredClone(packet);
  make(snapshot.rows[0],snapshot.rows[1],snapshot);
  return set.check(expected,{bindings,observation:snapshot,...more});
};

test('independent modeled objects match absolute pose, bounded scale proxy and top contact',()=>{
  const r=judge();
  assert.equal(r.state,'sampled');
  assert.equal(r.ok,true);
  assert.equal(r.source,'supplied');
  assert.equal(r.runtimeTrusted,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.equal(r.executed,false);
  assert.deepEqual(r.excludedPlaceholders,['panel']);
  assert.equal(r.posedSolids,2);
  assert.equal(r.roles.gull.identity,'match');
  assert.deepEqual(r.roles.gull.expected.pos,[58,120,2.8125]);
  assert.equal(r.roles.gull.scale,'match');
  assert.equal(r.roles.gull.support,'match');
  assert.ok(Math.abs(r.roles.gull.actual.scale-1.25)<1e-8);
  assert.ok(Math.abs(r.roles.gull.contact.gapM)<1e-8);
});

test('wrong object, missing identity, paired-handle ambiguity and swapped take never verify',()=>{
  for (const [edit,why] of [
    [(g,b,o)=>{o.rows.pop()},/no observation/],
    [(g,b,o)=>{o.rows.push({...g,handle:'0x0d:0x09'})},/ambiguous/],
    [(g,b,o)=>{o.session='recent'},/session differs/],
    [g=>{delete g.model},/unconfirmed/],
    [g=>{g.sample='stale'},/different sample/],
    [g=>{g.error='read failed'},/row failed/],
  ]) {
    const r=judge(edit);
    assert.equal(r.state,'inconclusive');
    assert.match(r.problems.map(p=>p.reason).join(' '),why);
  }
  for (const edit of [g=>{g.model='different_vase'},g=>{g.id='obj:12'},g=>{g.kind='vehicle'},g=>{g.exists=false}]) {
    const r=judge(edit);
    assert.equal(r.state,'contradicted');
    assert.equal(r.roles.gull.identity,'mismatch');
    assert.equal(r.roles.gull.actual,undefined);
    assert.equal(r.firstMismatch.role,'gull');
  }
  const b={...bindings,roles:{pedestal:bindings.roles.pedestal,gull:bindings.roles.pedestal}};
  const r=judge(()=>{},{bindings:b});
  assert.equal(r.state,'inconclusive');
  assert.equal(r.posedSolids,0);
  assert.throws(()=>judge(()=>{},{bindings:{...bindings,roles:{gull:{...bindings.roles.gull,handle:'0x0:0x00'}}}}),/concrete handle/);
  assert.ok(r.problems.filter(p=>p.kind==='identity').every(p=>/aliased/.test(p.reason)));
});

test('snapshot boxes must be unscaled and scale evidence is from the same object and sample',()=>{
  for (const edit of [
    g=>{g.scaleEvidence={requested:1.25}},g=>{g.scaleEvidence.sample='earlier'},
    g=>{g.scaleEvidence.hit=base.handle},g=>{g.scaleEvidence.point[0]+=2},
    g=>{g.baseBox.scale=1.25},g=>{g.baseBox.model='another_prop'},
    g=>{g.rotDeg[0]=.3},g=>{g.baseBox.max[2]=.19;g.baseBox.min[2]=-.3}
  ]) {
    const r=judge(edit);
    assert.notEqual(r.state,'sampled');
    assert.equal(r.roles.gull.mark,'match');
    assert.equal(r.roles.gull.scale,'unconfirmed');
    assert.equal(r.roles.gull.support,'unconfirmed');
  }
  const altered=judge(g=>{g.scaleEvidence.point[2]-=.12});
  assert.equal(altered.state,'contradicted');
  assert.equal(altered.roles.gull.scale,'mismatch');
  assert.equal(altered.roles.gull.scaleBasis,'collision-top proxy');
  const alteredBox=judge(g=>{g.baseBox.max[0]+=.05});
  assert.equal(alteredBox.state,'contradicted');
  assert.equal(alteredBox.roles.gull.bounds,'mismatch');
});

test('an absolute set mark cannot be substituted with a hold, support drift stays independent',()=>{
  const r=judge(g=>{g.pos[1]+=2;g.scaleEvidence.point[1]+=2});
  assert.equal(r.state,'contradicted');
  assert.equal(r.roles.gull.mark,'mismatch');
  assert.equal(r.roles.gull.errors.posErrorM,2);
  assert.equal(r.roles.gull.identity,'match');
  assert.equal(r.roles.gull.scale,'match');
  assert.equal(r.roles.gull.support,'mismatch');
  assert.equal(r.roles.pedestal.mark,'match');
  const raised=judge(g=>{g.pos[2]+=.04;g.scaleEvidence.point[2]+=.04});
  assert.equal(raised.roles.gull.mark,'match');
  assert.equal(raised.roles.gull.support,'mismatch');
  const yaw=judge(g=>{g.rotDeg[2]=359.5});
  assert.equal(yaw.roles.gull.mark,'match');
  assert.equal(yaw.roles.gull.errors.yawErrorDeg,.5);
  const tilt=judge(g=>{g.rotDeg[1]=5});
  assert.equal(tilt.roles.gull.mark,'mismatch');
  assert.equal(tilt.roles.gull.scale,'unconfirmed');
});

test('observed keep-out failure can contradict individually close marks',()=>{
  const s=structuredClone(expected);
  s.keepOut.near={pos:[58.62,120,2],box:{min:[0,-.1,0],max:[.2,.1,.4]}};
  assert.equal(set.plan(s).ok,true);
  const o=structuredClone(packet), row=o.rows.find(p=>p.id===base.id);
  row.pos[0]+=.04;
  row.scaleEvidence.point[0]+=.04;
  const r=set.check(s,{bindings,observation:o,limit:1});
  assert.equal(r.next,1);
  assert.equal(r.state,'contradicted');
  assert.equal(r.mismatches,0);
  assert.equal(r.observedConflictCount,1);
  assert.equal(r.observedConflicts[0].keepOut,'near');
  assert.ok(Math.abs(r.observedConflicts[0].gapM-.08)<1e-8);
  assert.equal(r.roles.pedestal.mark,'match');
});

test('real disconnected MCP: a sampled 2m-displaced hold fails the supplied original set readback', {timeout:45_000},async()=>{
  const id='auteur-mark-audit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'setLayout.check'})).content[0].text,/absolute authored/);
    const code='const spec='+JSON.stringify(fixture)+'; const bindings='+JSON.stringify(bindings)+
      '; const observation='+JSON.stringify(packet)+';\n'+String.raw`
      const rebased=setLayout.rebase(spec,{anchor:'court',at:[60,120,2],yawDeg:0});
      const nominal=setLayout.check(rebased.spec,{bindings,observation});
      const shifted={...observation.rows[0],pos:[58,122,2.8125],
        scaleEvidence:{...observation.rows[0].scaleEvidence,point:[58,122,3.5875]}};
      const off=setLayout.check(rebased.spec,{bindings,observation:{...observation,rows:[shifted,observation.rows[1]]}});
      const missing=setLayout.check(rebased.spec,{bindings,observation:{...observation,rows:[observation.rows[1]]}});
      const slate=composition.plan({durationMs:2000,maxGapMs:500,
        lanes:[{id:'fixed',kind:'hold',role:'gull',spanMs:[0,2000],metres:.1}],
      });
      const poses=slate.windows.map(({spanMs:[from,to]})=>{
        const t=10000+Math.floor((from+to)/2);
        return {startMs:t-1,endMs:t+1,poses:{gull:{pos:shifted.pos}}};
      });
      const held=composition.audit(slate,{clock:{startMs:10000,endMs:12000},poses});
      return {nominal:nominal.state,off:off.state,positionErrorM:off.roles.gull.errors.posErrorM,
        support:off.roles.gull.support,scale:off.roles.gull.scale,missing:missing.state,held:held.lanes[0].state,
        visual:off.visualConfirmed,clearance:off.worldClearance,source:off.source};
    `;

    const r=await call('run',{code});
    const text=r.content[0].text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(out,{nominal:'sampled',off:'contradicted',positionErrorM:2,support:'mismatch',scale:'match',
      missing:'inconclusive',held:'sampled',visual:null,clearance:null,source:'supplied'});
  } finally { close(); }
});
