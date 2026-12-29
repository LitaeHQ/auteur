import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/survey_atlas.mjs';
import {install as worldInstall} from '../../mcp/lang/modules/survey.mjs';

const make=opts=>{
  const s={};
  return install({GtaError:Error,s,...opts}).globals.surveyAtlas;
};
const types={all:['ped','object','vehicle'],peds:['ped'],objects:['object'],vehicles:['vehicle']};
const me={handle:'0xF:0xF',kind:'ped',model:'0xA',pos:[0,0,0]};
const n=(h,kind,pos,id,extra={})=>({handle:'0x'+h+':0x'+h,kind,pos,model:'0xA',...(id?{id}:{}),...extra});
const makeSurvey=(ms,{center=[0,0,0],radius=10,kinds='all',nearby=[],limited=false,foundExtra=0,omit=0,source={}}={})=>{
  const counts=Object.fromEntries(types[kinds].map((k,i)=>{
    const shown=nearby.filter(a=>a.kind===k).length,received=shown+(i===0?omit:0);
    return [k+'s',{shown,received,found:received+(i===0?foundExtra:0)}];
  }));
  return {schema:'auteur.survey/1',source:{op:'world.discover',runtime:'simulator',session:'a'.repeat(32),build:33,receivedAtMs:ms,...source},
    query:{center,radius,requestedRadius:radius,kinds,limit:8},coverage:{engineComplete:!limited,complete:!limited&&!omit&&!foundExtra,
      counts,discarded:0,omitted:omit,sources:['ledger','nearby','pedPool','vehiclePool','objectPool'],unavailable:[],
      clamped:false,engineTruncated:limited,nearbyListsCapped:false},me,nearby,links:[]};
};
const p=(id,pos,kinds)=>({id,pos,kinds});
const center=(id,x)=>({id,pos:[x,0,0]});

test('three-dimensional scope is per kind; stronger older pages do not erase a newer partial page',()=>{
  const tool=make(),m=tool.build([
    makeSurvey(1000,{nearby:[n(1,'ped',[2,0,0]),n(2,'object',[3,0,0],'prop:1')]}),
    makeSurvey(2000,{center:[5,0,0],radius:7,kinds:'objects',limited:true,foundExtra:2}),
    makeSurvey(3000,{center:[25,0,0],radius:5,kinds:'vehicles'}),
  ]);
  assert.equal(m.counts.completePages,2);assert.equal(m.reportedRuntime,'simulator');
  const a=tool.area(m,[p('door',[4,0,0],['ped','object']),p('road',[25,0,0],['vehicle','object']),p('roof',[4,0,11],['object'])],{ttlMs:1500});
  assert.deepEqual(a.counts,{sampled_reported_complete:1,sampled_partial:1,aged:1,not_sampled:2});
  assert.equal(a.rows[0].scope[1].receivedAtMs,2000);
  assert.deepEqual(a.rows[0].scope[1].reasons,['reported_incomplete','engine_limited','list_limited']);
  assert.equal(a.rows[0].scope[0].receivedAtMs,1000);
  assert.equal(a.rows[1].scope[1].status,'not_sampled');
  assert.equal(a.absenceProven,false);assert.equal(a.visualConfirmed,null);assert.equal(a.liveConfirmed,null);
});

test('prior positions, typed queries and explicit age do not imply absence or revive a row',()=>{
  const tool=make(),a=tool.build([
    makeSurvey(1000,{nearby:[n(2,'object',[4,0,0],'prop:1',{owner:'auteur'}),n(3,'object',[8,0,0],'prop:2')]}),
    makeSurvey(2000,{center:[4,0,0],radius:3,kinds:'peds'}),
    makeSurvey(2200,{center:[2,0,0],radius:3,kinds:'objects',limited:true}),
  ]);
  const v=tool.find(a,{kind:'object'});
  assert.deepEqual(v.rows.map(r=>r.handle),['0x3:0x3']);assert.equal(v.withheld.historical,1);
  const old=tool.find(a,{near:[0,0,0],radiusM:9,kind:'object',owner:'auteur',includeHistorical:true});
  assert.equal(old.rows[0].state,'not_resampled_in_later_scope');
  assert.deepEqual(old.rows[0].position,[4,0,0]);
  assert.equal(old.rows[0].laterScope.receivedAtMs,2200);assert.equal(old.rows[0].laterScope.sampleLimit,'partial');
  assert.equal(old.rows[0].identity,'single_ledger_sighting');
  assert.equal(old.reinspectRequired,true);assert.equal(old.absenceProven,false);
  const age=tool.find(a,{asOfMs:7200,ttlMs:500,kind:'object',includeHistorical:true});
  assert.equal(age.rows.find(r=>r.handle==='0x3:0x3').state,'aged_sighting');
});

test('quarantines remembered aliases and changed identity instead of merging lookalikes; only repeated ledger keys link',()=>{
  const tool=make(),a=tool.build([
    makeSurvey(1000,{nearby:[n(1,'ped',[3,0,0],'actor:1'),n(2,'object',[4,0,0]),n(3,'vehicle',[5,0,0],'vehicle:9'),
      n(5,'object',[7,0,0],'prop:5')]}),
    makeSurvey(2000,{nearby:[n(1,'ped',[1,0,0],'actor:1'),n(2,'object',[2,0,0]),n(4,'vehicle',[4,0,0],'vehicle:9'),
      n(5,'object',[8,0,0],'prop:5',{model:'0xB'})]}),
  ]);
  assert.equal(a.counts.repeatedLedger,1);assert.equal(a.counts.ambiguousHandles,3);
  const v=tool.find(a,{near:[0,0,0],radiusM:10,includeHistorical:true,includeAmbiguous:true});
  assert.equal(v.rows.find(q=>q.handle==='0x1:0x1').ledgerSightings,2);
  assert.equal(v.rows.find(q=>q.handle==='0x2:0x2').identity,'unlinked_handle');
  assert.deepEqual(v.rows.find(q=>q.handle==='0x4:0x4').conflicts,['ledger_alias']);
  assert.deepEqual(v.rows.find(q=>q.handle==='0x5:0x5').conflicts,['handle_identity_changed']);
  assert.equal(tool.find(a,{includeHistorical:true}).withheld.ambiguous,3);
});

test('plans only nominal unsampled/stale scope from allowed centers, reusing already sampled areas and preserving an unreachable item',()=>{
  const tool=make(),a=tool.build([makeSurvey(1000,{kinds:'peds',radius:8})]);
  const v=tool.plan(a,{points:[p('start',[2,0,0],['ped','object']),p('prop',[7,0,0],['object']),
    p('road',[21,0,0],['vehicle']),p('otherSide',[90,0,2],['ped'])],
    centers:[center('entry',4),center('intersection',20),center('close',1)],radius:5,maxSurveys:2});
  assert.equal(v.state,'partial_plan');assert.equal(v.nominalOnly,true);
  assert.deepEqual(v.suggested.map(a=>[a.centerId,a.query.kinds]),[['entry','objects'],['intersection','vehicles']]);
  assert.deepEqual(v.suggested[0].addresses.map(r=>r.point),['start','prop']);
  assert.deepEqual(v.remaining,[{point:'otherSide',kind:'ped',reason:'not_sampled'}]);
  assert.equal(tool.plan(a,{points:[p('start',[2,0,0],['ped'])],centers:[center('entry',4)],radius:5}).state,'already_sampled');
});

test('replays, timestamp ambiguity and incomplete/contradictory or spoofed source data are not treated as stronger samples',()=>{
  let session={};
  const tool=make({E:{als:{getStore:()=>session}}}),ob=[n(2,'object',[4,0,0],'prop:1')],
    a=makeSurvey(1000,{nearby:ob}),b=makeSurvey(2000,{nearby:ob});
  const c=tool.build([a,b]);
  assert.deepEqual(c.duplicatePayloads,[{receivedAtMs:2000,samePayloadAsMs:1000}]);
  assert.equal(tool.find(c,{kind:'object'}).rows[0].identity,'single_ledger_sighting');
  assert.throws(()=>tool.build([b,a]),/strictly ordered/);
  assert.throws(()=>tool.build([a,a]),/strictly ordered/);
  assert.throws(()=>tool.build([a,makeSurvey(2000,{source:{build:34}})]),/one known session/);
  assert.throws(()=>tool.build([makeSurvey(2000,{source:{op:'some.other'}})]),/provenance/);
  const corrupt=makeSurvey(1200);corrupt.coverage.counts.peds.shown=1;
  assert.throws(()=>tool.build([corrupt]),/contradict listed/);
  const same=makeSurvey(1200,{nearby:[n(1,'object',[12,0,0])]});
  assert.equal(tool.build([same]).counts.completePages,0);
  assert.throws(()=>tool.find({...c}),/original atlas/);
  session={};
  assert.throws(()=>tool.area(c,[p('start',[0,0,0],['ped'])]),/this script/);
});

test('accepts structurally genuine world.survey output from a deterministic provided test bridge',async()=>{
  const h={protocol:4,game_build:18,pid:19,instance:'fixture-atlas',simulator:true};
  const player={...me,exists:true},object={...n(3,'object',[3,0,1],'prop:1'),exists:true};
  const value={query:{center:[4,0,0],radius:{applied:12},clamped:[]},me:player,objects:[object],
    counts:{found:{objects:1}},coverage:{complete:true,truncated:false,nearbyListsCapped:false,sources:['objectPool'],unavailable:[]}};
  const api=worldInstall({E:{bridge:{hello:h}},s:{h},req:async()=>({ok:true,state:'verified',value}),
    files:{modelName:()=>null},GtaError:Error}).into.world;
  const survey=await api.survey({radius:12,kinds:'objects'});
  const tool=make(),a=tool.build([survey]);
  assert.equal(a.counts.completePages,1);
  assert.equal(tool.find(a,{kind:'object'}).rows[0].id,'prop:1');
  assert.equal(tool.area(a,[p('set',[5,0,3],['object'])]).rows[0].scope[0].status,'sampled_reported_complete');
});

test('public disconnected workflow indexes, checks gaps, retains identity cautions and plans bounded surveys',{timeout:300000},async()=>{
  const token='offline-survey-atlas-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'surveyAtlas.build'});
    assert.match(help.content[0].text,/surveyAtlas\.build/);
    const input=[makeSurvey(1000,{nearby:[n(2,'object',[4,0,0],'prop:1')]}),
      makeSurvey(2000,{center:[1,0,0],nearby:[n(2,'object',[4,0,0],'prop:1')]})];
    const main=[p('old',[4,0,0],['object']),p('new',[15,0,0],['object'])];
    const r=await call('run',{code:'const m=surveyAtlas.build('+JSON.stringify(input)+');'
      +' const a=surveyAtlas.area(m,'+JSON.stringify(main)+');'
      +' const f=surveyAtlas.find(m,{kind:"object"});'
      +' const p=surveyAtlas.plan(m,'+JSON.stringify({points:main,centers:[center('next',16)],radius:5})+');'
      +' return {rows:a.counts,id:f.rows[0].identity,plan:p.suggested[0].query,live:a.liveConfirmed,absence:p.absenceProven};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(v.rows,{sampled_reported_complete:1,sampled_partial:0,aged:0,not_sampled:1});
    assert.equal(v.id,'repeated_ledger_handle');assert.deepEqual(v.plan,{center:[16,0,0],radius:5,limit:8,kinds:'objects'});
    assert.equal(v.live,null);assert.equal(v.absence,false);
  } finally { close(); }
});
