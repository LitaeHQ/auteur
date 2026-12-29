import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/set_portfolio.mjs';
import {install as makeJourney} from '../../mcp/lang/modules/set_journey.mjs';

const host=install({GtaError:Error}),{setPortfolio:f}=host.globals;
const {setJourney:j}=makeJourney({GtaError:Error}).globals;
const exec=promisify(execFile);
const box={min:[-.08,-.08,0],max:[.08,.08,.28]};
const at=[20,30,3], angle=72, rad=angle*Math.PI/180;
const world=([x,y,z=0])=>[at[0]+x*Math.cos(rad)-y*Math.sin(rad),at[1]+x*Math.sin(rad)+y*Math.cos(rad),at[2]+z];
const hash=x=>createHash('sha256').update(x).digest('hex');
const match=(p,k)=>p.variants.find(x=>x.id===k);
function location(){
  const reference={
    anchors:{deck:{pos:[4,5,0],yawDeg:18}},
    assets:{stock:{model:'ceramic',source:'model',box}},
    props:{
      west:{asset:'stock',anchor:'deck',offset:[-3,-2,0]},
      east:{asset:'stock',anchor:'deck',offset:[-1.6,-2,0],yawDeg:26},
      north:{asset:'stock',anchor:'deck',offset:[-3,-1,0],yawDeg:13},
      seal:{asset:'stock',anchor:'deck',offset:[-1.55,-.9,.2],yawDeg:25},
    },
  };
  return {reference,brief:{anchor:'deck',fit:['west','east','north'],witness:['seal']},
    survey:{sample:'arrival-sample',rows:[
      ...Object.entries(reference.props).map(([id,q])=>({
        id:'survey-'+id,model:'ceramic',box,pos:world(q.offset),yawDeg:angle+(q.yawDeg??0),scale:1,
      })),
      {id:'movable-occupancy',model:'other',box,pos:world([-.52,4,0]),yawDeg:72,scale:1},
    ]}};
}
function design(shift,name,preference){
  const u=(x)=>x+shift;
  return {preference,
    author:{name,anchor:'deck',layout:{
      anchors:{deck:{pos:[3,14,1],yawDeg:-12},mount:{from:'deck',offset:[-.52,u(.85),0],yawDeg:90}},
      assets:{
        stand:{model:'plinth',source:'model',box:{min:[-.2,-.55,0],max:[.2,.55,.8]}},
        bowl:{model:'ceramic_bowl',source:'model',box:{min:[-.08,-.1,-.04],max:[.1,.1,.2]}},
      },
      props:{stand:{asset:'stand',anchor:'deck',offset:[-.52,u(.85),0]},bowl:{asset:'bowl',anchor:'mount',offset:[0,0,0],on:'stand',insetM:.02}},
      clearanceM:.025,
    }},
    space:{
      floor:{min:[-4,u(-3)],max:[4,u(3)]},
      walls:{wall:{min:[-.1,u(-3)],max:[.1,u(3)],along:'y'}},
      portals:{pass:{wall:'wall',span:[u(.4),u(1.3)]}},fixedKeepOut:{},
      marks:{start:[-3,u(0)],end:[3,u(0)]},
    },
    travel:{from:'start',to:'end',envelope:{widthM:.5,lengthM:.5,heightM:1.75},offer:['pass']},
    repairs:[{id:'north',moves:{stand:[0,1.05]}},{id:'south',moves:{stand:[0,-1.05]}}]
  };
}
const fixture=()=>({location:location(),cases:{amber:design(0,'Amber-set',0),blue:design(8,'Blue-set',5)}});
function update(p,b,{id='movable-occupancy',target=[-.52,1.9,0],suffix='1',old}={}){
  const prior=old??b.location.survey.rows.find(r=>r.id===id);
  const a={...prior,pos:world(target)}, v={...a,pos:a.pos.map((v,k)=>v+(k===1?.003:0))};
  return {batch:'batch-'+suffix,rows:[{id,expectSha256:f.stamp(p,id).sha256,primary:{sample:'primary-'+suffix,row:a},
    witness:{sample:'witness-'+suffix,row:v}}]};
}

test('fresh comparative portfolio independently checks two real SetJourney packages and their own exact route evidence',()=>{
  const b=fixture(),p=f.plan(b);
  assert.equal(p.state,'compared',JSON.stringify(p));
  assert.deepEqual(p.replayed,['amber','blue']);
  assert.equal(p.recommended,'amber');
  assert.equal(p.runtime,'blocked');
  assert.equal(p.visualConfirmed,null);
  assert.deepEqual(p.scopes.amber.excludedRows,['movable-occupancy']);
  assert.deepEqual(p.scopes.blue.excludedRows,['movable-occupancy']);
  for(const id of ['amber','blue']){
    const v=match(p,id), h=f.handoff(p,id);
    assert.equal(v.state,'planned');assert.equal(v.repair,'north');
    assert.equal(h.format,'auteur.set-placement/1');
    assert.equal(h.sha256,v.packageSha256);
    assert.equal(hash(host.binary(p,id)),v.proxySha256);
    assert.equal(h.exports.prefab.state,'ready');
    assert.deepEqual(h.scope.surveyRows,p.scopes[id].rows);
    assert.ok(h.route.worldPath.length>2);
    // Reconstruct independent exact StageJourney input from this public
    // case scope, not from its private memo or a trusted receipt.
    const {preference:_,...caseSpec}=b.cases[id];
    const scoped={...b.location.survey,sample:h.scope.sample,rows:b.location.survey.rows.filter(r=>p.scopes[id].rows.includes(r.id))};
    const c=j.check({location:{...b.location,survey:scoped},...caseSpec},h);
    assert.equal(c.state,'checked',JSON.stringify(c));
  }
});

test('a witnessed moved solid invalidates the affected repair while an unaffected handoff/GLB remains byte identical',()=>{
  const b=fixture(), before=f.plan(b), packet=update(before,b), after=f.remeasure(before,packet);
  assert.equal(after.state,'compared',JSON.stringify(after));
  assert.deepEqual(after.reused,['blue']);
  assert.deepEqual(after.replayed,['amber']);
  assert.equal(after.accepted.length,1);
  assert.equal(match(after,'amber').repair,'south');
  assert.notEqual(match(after,'amber').packageSha256,match(before,'amber').packageSha256);
  assert.deepEqual(after.deltas[0].scopeAdded,['movable-occupancy']);
  assert.equal(after.deltas[0].priorRepair,'north');
  assert.equal(after.deltas[0].currentRepair,'south');
  assert.equal(after.deltas[0].exportChanged,true);
  assert.deepEqual(f.handoff(after,'blue'),f.handoff(before,'blue'));
  assert.ok(host.binary(after,'blue').equals(host.binary(before,'blue')));
  assert.equal(after.surveySample,'batch-1');
  assert.ok(f.stamp(after,'movable-occupancy').priorSamples.includes('witness-1'));
});

test('moving an occupant between scopes rebuilds both; restoring its original remote position restores exact output',()=>{
  const b=fixture(), p=f.plan(b);
  const q=f.remeasure(p,update(p,b));
  const r=f.remeasure(q,update(q,b,{suffix:'2',target:[-.52,9.9,0]}));
  assert.equal(r.state,'compared',JSON.stringify(r));
  assert.deepEqual(r.replayed,['amber','blue']);
  assert.deepEqual(r.reused,[]);
  assert.equal(match(r,'amber').repair,'north');
  assert.equal(match(r,'blue').repair,'south');
  assert.deepEqual(r.deltas[0].scopeRemoved,['movable-occupancy']);
  assert.deepEqual(r.deltas[1].scopeAdded,['movable-occupancy']);
  assert.equal(match(r,'amber').packageSha256,match(p,'amber').packageSha256);
  assert.ok(host.binary(p,'amber').equals(host.binary(r,'amber')));
  assert.equal(r.scopes.amber.scopeDigest,p.scopes.amber.scopeDigest);
});

test('a remote remeasurement changes the survey digest but preserves both actual exported packages',()=>{
  const b=fixture(),p=f.plan(b),before=f.handoff(p,'amber');
  // Caller-editable summaries must never alias private cached ranking.
  p.variants[0].repair='forged';
  p.variants[0].packageSha256='fabricated';
  p.scopes.amber.rows.push('invented');
  const q=f.remeasure(p,update(p,b,{target:[20,20,0]}));
  assert.deepEqual(q.reused,['amber','blue']);
  assert.deepEqual(q.replayed,[]);
  assert.deepEqual(q.deltas,[]);
  assert.notEqual(q.surveySha256,p.surveySha256);
  assert.deepEqual(f.handoff(q,'amber'),before);
  assert.equal(match(q,'amber').repair,'north');
  assert.equal(match(q,'amber').packageSha256,before.sha256);
});

test('witness disagreement, reused labels and stale digests refuse the entire supplied replacement packet',()=>{
  const b=fixture(),p=f.plan(b),first=update(p,b),original=f.stamp(p,'movable-occupancy');
  first.rows.push({id:'survey-west',expectSha256:'0'.repeat(64),primary:first.rows[0].primary,witness:first.rows[0].witness});
  // Wrong identity is malformed, not a way to rewrite another row.
  first.rows[1].primary={sample:'west-primary',row:b.location.survey.rows[0]};
  first.rows[1].witness={sample:'west-witness',row:b.location.survey.rows[0]};
  assert.equal(f.remeasure(p,first).reason,'staleRow');
  assert.equal(f.stamp(p,'movable-occupancy').sha256,original.sha256);
  const disagreement=update(p,b);
  disagreement.rows[0].witness.row.pos[1]+=.15;
  assert.equal(f.remeasure(p,disagreement).reason,'witnessDisagreement');
  const alias=update(p,b);
  alias.rows[0].witness.sample=alias.rows[0].primary.sample;
  assert.equal(f.remeasure(p,alias).reason,'reusedSample');
  const q=f.remeasure(p,update(p,b));
  const repeat=update(q,b,{suffix:'2',target:[4,6,0]});
  repeat.rows[0].primary.sample='primary-1';
  assert.equal(f.remeasure(q,repeat).reason,'reusedSample');
});

test('a remote matching-model row is never filtered out; completing a second motif blocks the whole updated comparison',()=>{
  const b=fixture(), geo=b.location.survey.rows.slice(0,4);
  const dup=geo.map((g,i)=>({...g,id:'duplicate'+i,pos:g.pos.map((v,k)=>v+(k===0?38:k===1&&i===3?1:0))}));
  b.location.survey.rows.push(...dup);
  const p=f.plan(b);
  assert.equal(p.state,'compared',JSON.stringify(p));
  assert.ok(p.scopes.amber.rows.includes('duplicate3')&&p.scopes.blue.rows.includes('duplicate3'));
  const correct={...dup[3],pos:[geo[3].pos[0]+38,geo[3].pos[1],geo[3].pos[2]]};
  const u={batch:'filled',rows:[{id:'duplicate3',expectSha256:f.stamp(p,'duplicate3').sha256,
    primary:{sample:'found-1',row:correct},witness:{sample:'found-2',row:correct}}]};
  const q=f.remeasure(p,u);
  assert.equal(q.reason,'globalLocation-ambiguous',JSON.stringify(q));
  assert.equal(q.recommended,null);
  assert.equal(q.variants.length,0);
  assert.throws(()=>f.handoff(q,'amber'),/original assessed/);
});

test('authored clearance is part of the spatial exclusion certificate even beyond the raw floor edge',()=>{
  const b=fixture();
  b.cases.amber.author.layout.clearanceM=.15;
  b.location.survey.rows[4].pos=world([0,3.14,0]);
  const p=f.plan(b);
  assert.ok(p.scopes.amber.rows.includes('movable-occupancy'));
  assert.ok(p.scopes.blue.excludedRows.includes('movable-occupancy'));
});

test('a witnessed footprint near the scope boundary prevents excluding the row on primary pose alone',()=>{
  const b=fixture(),p=f.plan(b);
  const u=update(p,b,{target:[-.52,3.12,0]});
  u.rows[0].witness.row.pos=world([-.52,3.102,0]);
  const q=f.remeasure(p,u);
  assert.deepEqual(q.replayed,['amber']);
  assert.deepEqual(q.reused,['blue']);
  assert.ok(q.scopes.amber.rows.includes('movable-occupancy'));
  assert.ok(q.scopes.blue.excludedRows.includes('movable-occupancy'));
});

test('an oversized occupied case stays unproven without blocking a separately checked room',()=>{
  const b=fixture();
  for(let i=0;i<9;i++)b.location.survey.rows.push({id:'extra'+i,model:'other',box,
    pos:world([-3.8+i*.35,-2.8,0]),yawDeg:72,scale:1});
  const p=f.plan(b);
  assert.equal(p.state,'compared');
  assert.equal(p.recommended,'blue');
  assert.equal(p.selectionComplete,false);
  assert.equal(match(p,'amber').state,'inconclusive');
  assert.equal(match(p,'amber').reason,'setJourneyScopeCapacity');
  assert.equal(match(p,'blue').state,'planned');
});

test('policy can rank a ready prefab instead of a proxy-only result without turning either into runtime evidence',()=>{
  const b=fixture();b.cases.amber.author.layout.assets.stand.source='estimate';
  b.policy={requirePrefab:true};
  const p=f.plan(b);
  assert.equal(p.state,'compared');
  assert.equal(p.recommended,'blue');
  assert.equal(match(p,'amber').state,'planned');
  assert.deepEqual(match(p,'amber').policyMiss,['prefab']);
  assert.equal(f.handoff(p,'amber').evidence.runtime,'blocked');
  b.policy.maxRouteM=1;
  const q=f.plan(b);
  assert.equal(q.state,'blocked');
  assert.equal(q.recommended,null);
  assert.deepEqual(match(q,'blue').policyMiss,['routeLength']);
});

test('local variant artifact export shows the exact unaffected bytes after remeasurement and never overwrites',async()=>{
  const root=await mkdtemp(join(tmpdir(),'set-portfolio-'));
  try{
    const b=fixture(),p=f.plan(b), patch=update(p,b);
    const brief=join(root,'brief.json'),updatePath=join(root,'update.json'),A=join(root,'before'),B=join(root,'after');
    await writeFile(brief,JSON.stringify(b));await writeFile(updatePath,JSON.stringify(patch));
    const cli=fileURLToPath(new URL('../export/export-set-portfolio.mjs',import.meta.url));
    await exec(process.execPath,[cli,brief,A]);
    const q=await exec(process.execPath,[cli,brief,B,updatePath]);
    const info=JSON.parse(q.stdout);
    assert.deepEqual(info.reused,['blue']);
    assert.deepEqual(info.replayed,['amber']);
    for(const n of ['blue.brief.json','blue.placement.json','blue.glb']){
      assert.ok((await readFile(join(A,n))).equals(await readFile(join(B,n))));
    }
    const manifest=JSON.parse(await readFile(join(B,'manifest.json'),'utf8'));
    for(const a of manifest.files)assert.equal(hash(await readFile(join(B,a.name))),a.sha256);
    const glb=await readFile(join(B,'amber.glb'));
    const chunk=glb.readUInt32LE(12);const editable=JSON.parse(glb.subarray(20,20+chunk).toString());
    assert.deepEqual(editable.nodes.map(n=>n.name).sort(),['bowl','stand']);
    assert.equal(manifest.runtime,'blocked');
    const exactBrief=JSON.parse(await readFile(join(B,'amber.brief.json'),'utf8'));
    const exactPlacement=JSON.parse(await readFile(join(B,'amber.placement.json'),'utf8'));
    assert.equal(j.check(exactBrief,exactPlacement).state,'checked');
    await assert.rejects(exec(process.execPath,[cli,brief,B]),/already exists/);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('real disconnected public workflow compares, remeasures and preserves an exact unaffected handoff with no addon calls',{timeout:300000},async()=>{
  const id='auteur-set-portfolio-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const b=fixture(),packet=update(f.plan(b),b);
    const p=await call('run',{code:'const b='+JSON.stringify(b)+',u='+JSON.stringify(packet)+';const p=setPortfolio.plan(b);'+
      'const q=setPortfolio.remeasure(p,u);const before=setPortfolio.handoff(p,"blue"),after=setPortfolio.handoff(q,"blue");'+
      'const check=setJourney.check(setPortfolio.scope(q,"amber"),setPortfolio.handoff(q,"amber"));'+
      'return {mode:q.state,repair:q.variants[0].repair,replay:q.replayed,reuse:q.reused,unchanged:before.sha256===after.sha256,check:check.state,'+
      'version:after.format,runtime:q.runtime,visual:q.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'compared',repair:'south',replay:['amber'],reuse:['blue'],unchanged:true,
      version:'auteur.set-placement/1',runtime:'blocked',visual:null,check:'checked'});
  }finally{close();}
});
