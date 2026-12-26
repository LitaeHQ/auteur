import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/set_journey.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';

const {setJourney:j}=install({GtaError:Error}).globals;
const exec=promisify(execFile);
const box={min:[-.08,-.08,0],max:[.08,.08,.28]};
const at=[20,30,3], angle=72, rad=angle*Math.PI/180;
const world=([x,y,z=0])=>[at[0]+x*Math.cos(rad)-y*Math.sin(rad),at[1]+x*Math.sin(rad)+y*Math.cos(rad),at[2]+z];
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const packageHash=h=>{const {sha256,...v}=h; return fingerprint(v);};
const sha=b=>createHash('sha256').update(b).digest('hex');

function fixture(){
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
  const survey={sample:'arrival-sample',rows:Object.entries(reference.props).map(([id,q])=>({
    id:'survey-'+id,model:'ceramic',box,pos:world(q.offset),yawDeg:angle+(q.yawDeg??0),scale:1,
  }))};
  const layout={
    anchors:{deck:{pos:[3,14,1],yawDeg:-12},mount:{from:'deck',offset:[-.52,.85,0],yawDeg:90}},
    assets:{
      stand:{model:'plinth',source:'model',box:{min:[-.2,-.55,0],max:[.2,.55,.8]}},
      bowl:{model:'ceramic_bowl',source:'model',box:{min:[-.08,-.1,-.04],max:[.1,.1,.2]}},
    },
    props:{stand:{asset:'stand',anchor:'deck',offset:[-.52,.85,0]},bowl:{asset:'bowl',anchor:'mount',offset:[0,0,0],on:'stand',insetM:.02}},
    keepOut:{oldSite:{pos:[100,100,1],box:{min:[0,0,0],max:[1,1,1]}}},
    clearanceM:.025,
  };
  return {
    location:{reference,brief:{anchor:'deck',fit:['west','east','north'],witness:['seal']},survey},
    author:{layout,anchor:'deck',name:'Room-rehearsal'},
    space:{
      floor:{min:[-4,-3],max:[4,3]},
      walls:{wall:{min:[-.1,-3],max:[.1,3],along:'y'}},
      portals:{pass:{wall:'wall',span:[.4,1.3]}}, fixedKeepOut:{},
      marks:{start:[-3,0],end:[3,0]},
    },
    travel:{from:'start',to:'end',envelope:{widthM:.5,lengthM:.5,heightM:1.75},offer:['pass']},
    repairs:[{id:'raise-stand',moves:{stand:[0,1.05]}}],
  };
}
test('fresh set journey locates a held-out motif, rejects nominal route, moves the whole support stack, and exports only author scope',()=>{
  const b=fixture(),p=j.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.steps.location,'matched');
  assert.equal(p.steps.layout,'checked');
  assert.equal(p.steps.proxy,'encoded-authored');
  assert.equal(p.steps.prefab,'ready');
  assert.equal(p.repair,'raise-stand');
  assert.equal(p.attempts[0].repair,'original');
  assert.equal(p.attempts[0].stage,'route');
  assert.equal(p.attempts[0].reason,'noOfferedRoute');
  const h=j.handoff(p);
  assert.equal(h.format,'auteur.set-placement/1');
  assert.equal(h.frame.anchor,'deck');
  approx(h.frame.yawDeg,72);
  for(const [k,value] of h.frame.pos.entries())approx(value,at[k]);
  assert.deepEqual(h.scope.matchedRows,['survey-west','survey-east','survey-north','survey-seal']);
  assert.deepEqual(h.scope.authoredRoles,['bowl','stand']);
  assert.deepEqual(h.scope.replacedWorldKeepOut,['oldSite']);
  assert.equal(h.layout.keepOut.oldSite,undefined);
  assert.equal(h.layout.props.bowl.on,'stand');
  approx(h.layout.props.stand.offset[1],1.9);
  approx(h.layout.props.bowl.offset[0],1.05);
  assert.deepEqual(h.route.draft.open,['pass']);
  for(const [k,value] of h.route.worldPath[0].entries())approx(value,world([-3,0])[k]);
  assert.deepEqual(h.exports.prefab.spec.parts.map(x=>x.name).sort(),['bowl','stand']);
  assert.deepEqual(h.exports.proxyScene.props.map(x=>x.id).sort(),['bowl','stand']);
  assert.equal(h.evidence.runtime,'blocked');
  assert.equal(h.evidence.worldClearance,null);
  assert.equal(h.evidence.visualConfirmed,null);
  assert.equal(packageHash(h),h.sha256);
  assert.equal(j.check(b,JSON.parse(JSON.stringify(h))).state,'checked');
  assert.throws(()=>j.handoff({...p}),/original/);
});

test('passing a different brief cannot launder a pinned handoff even if the fit would still look similar',()=>{
  const b=fixture(),p=j.plan(b),h=j.handoff(p);
  const x=structuredClone(b);
  x.location.survey.rows[0].pos[2]+=.01;
  assert.equal(j.check(x,h).reason,'briefChanged');
  h.route.worldPath[0][0]+=.025;
  assert.equal(j.check(b,h).reason,'packageChanged');
  h.sha256=packageHash(h);
  assert.equal(j.check(b,h).reason,'payloadDoesNotReplay');
});

test('a rehashed copied draft is independently rejected if a wall crosses its route or a repair is not authorized',()=>{
  const b=fixture(),p=j.plan(b),h=j.handoff(p);
  h.route.draft.path=[[-3,0],[3,0]];
  h.sha256=packageHash(h);
  const c=j.check(b,h);
  assert.equal(c.state,'blocked',JSON.stringify(c));
  assert.equal(c.stage,'routeReplay');
  assert.equal(c.reason,'paddedWall');
  const changed=j.handoff(p);
  changed.repair.moves.stand=[0,1.08];changed.sha256=packageHash(changed);
  assert.equal(j.check(b,changed).reason,'repairNotOffered');
});

test('an unrelated surveyed solid is retained rather than being silently dropped to enable the correction',()=>{
  const b=fixture();
  b.location.survey.rows.push({id:'extra-reserve',model:'other',box,pos:world([-.52,1.9,0]),yawDeg:72,scale:1});
  const p=j.plan(b);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.equal(p.attempts[0].stage,'route');
  assert.equal(p.attempts[1].stage,'layout');
  assert.equal(p.attempts[1].reason,'destinationGeometry');
  assert.ok(p.attempts[1].conflicts.some(x=>x.keepOut==='surveySolid5'));
});

test('two witnessed copies of a motif block the handoff and release no authoring draft',()=>{
  const b=fixture();
  b.location.survey.rows.push(...b.location.survey.rows.map(x=>({...x,id:x.id+'-duplicate',pos:[x.pos[0]+20,x.pos[1],x.pos[2]]})));
  const p=j.plan(b);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.equal(p.reason,'location-ambiguous');
  assert.equal(p.layout,undefined);
  assert.equal(p.location.match,null);
});

test('a complete proxy draft can retain an explicitly blocked prefab when the stock bounds are estimates',()=>{
  const b=fixture();b.author.layout.assets.stand.source='estimate';
  const p=j.plan(b);
  assert.equal(p.state,'planned');
  assert.equal(p.steps.prefab,'blocked');
  const h=j.handoff(p);
  assert.equal(h.exports.prefab.spec,null);
  assert.ok(h.exports.prefab.reasons.some(x=>x.includes('estimated bounds')));
  assert.ok(h.exports.proxyScene.props.some(x=>x.id==='stand'));
  assert.equal(j.check(b,h).state,'checked');
});

test('no bounded suggestion slips in an unoffered move or a changed support scaffold',()=>{
  const b=fixture();b.repairs=[];
  assert.equal(j.plan(b).reason,'noOfferedCorrection');
  b.repairs=[{id:'one',moves:{bowl:[0,1]}}];
  assert.throws(()=>j.plan(b),/top-level authored prop roots/);
  const x=fixture();delete x.space.fixedKeepOut;
  assert.throws(()=>j.plan(x),/explicitly/);
});

test('local handoff CLI produces exact manifest hashes, editable GLB, replay and refuses overwrite',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'set-journey-'));
  try{
    const b=fixture(),brief=join(dir,'brief.json'), out=join(dir,'pack');
    await writeFile(brief,JSON.stringify(b));
    const cli=fileURLToPath(new URL('../export/export-set-journey.mjs',import.meta.url));
    const run=await exec(process.execPath,[cli,'plan',brief,out]), outInfo=JSON.parse(run.stdout);
    assert.deepEqual([outInfo.state,outInfo.repair,outInfo.replay,outInfo.runtime],['exported','raise-stand','checked','blocked']);
    const placement=await readFile(join(out,'placement.json')), glb=await readFile(join(out,'proxy.glb'));
    const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    assert.equal(manifest.placementSha256,JSON.parse(placement).sha256);
    assert.equal(manifest.files[0].sha256,sha(placement));
    assert.equal(manifest.files[1].sha256,sha(glb));
    assert.equal(glb.subarray(0,4).toString(),'glTF');
    assert.equal(glb.readUInt32LE(4),2);
    const len=glb.readUInt32LE(12), scene=JSON.parse(glb.subarray(20,20+len).toString());
    assert.deepEqual(scene.nodes.map(n=>n.name).sort(),['bowl','stand']);
    const replay=await exec(process.execPath,[cli,'check',brief,join(out,'placement.json')]);
    assert.equal(JSON.parse(replay.stdout).state,'checked');
    await assert.rejects(exec(process.execPath,[cli,'plan',brief,out]),/already exists/);
    assert.equal(sha(await readFile(join(out,'proxy.glb'))),sha(glb));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh language associates declared inputs but never absorbs a distinct live request',()=>{
  const text='I have an authored set and supplied survey marks; restage the motif with a clear doorway route and offline handoff.';
  const solo=productionClauses(text);
  assert.equal(solo.length,1);
  assert.deepEqual(solo[0].specs.map(x=>x.use),['setJourney.plan']);
  const mixed=productionClauses(text+'; then spawn a new prop in Story Mode.');
  assert.equal(mixed.length,2);
  assert.equal(mixed[0].specs[0].use,'setJourney.plan');
  assert.equal(mixed[1].specs.length,0);
  assert.deepEqual(productionClauses('I have an authored set and survey marks; spawn a prop in Story Mode.'),[]);
});

test('a fresh public MCP brief finds the offline workflow, repairs the route, retains an export and independently replays',{timeout:45_000},async()=>{
  const id='auteur-set-journey-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const fresh=(await call('help',{goal:'I have an authored set and supplied unlabeled survey marks; I need to restage the motif with a clear doorway route and an offline handoff.'})).content[0].text;
    assert.ok(fresh.includes('setJourney.plan'),fresh.slice(0,1200));
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const b='+JSON.stringify(fixture())+';const p=setJourney.plan(b);if(p.state!=="planned")return p;'+
      'const h=setJourney.handoff(p);const c=setJourney.check(b,JSON.parse(JSON.stringify(h)));'+
      'return {mode:p.state,first:p.attempts[0].stage,repair:p.repair,replay:c.state,travel:h.route.draft.open,'+
      'scope:h.scope.authoredRoles,prefab:h.exports.prefab.state,proxy:h.exports.proxyScene.format,runtime:h.evidence.runtime};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',first:'route',repair:'raise-stand',replay:'checked',travel:['pass'],scope:['bowl','stand'],
      prefab:'ready',proxy:'auteur.proxy-scene/1',runtime:'blocked'});
  }finally{close();}
});
