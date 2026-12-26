import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/set_screen.mjs';
import {install as journeyTools} from '../../mcp/lang/modules/set_journey.mjs';
import {firstTakeArchiveDraft} from '../../mcp/lang/modules/first_take.mjs';

const J=journeyTools({GtaError:Error}).globals.setJourney;
const engine=install({GtaError:Error}), S=engine.globals.setScreen;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const box={min:[-.13,-.13,0],max:[.13,.13,.42]};
const at=[20,30,3],angle=72,a=angle*Math.PI/180;
const world=([x,y,z=0])=>[at[0]+x*Math.cos(a)-y*Math.sin(a),at[1]+x*Math.sin(a)+y*Math.cos(a),at[2]+z];
const pack=(brief,name='stand')=>({brief,placement:J.handoff(J.plan(brief)),roles:{hero:name}});
const files=(name)=>fileURLToPath(new URL('../'+name,import.meta.url));
function fixture(split=false){
  const anchors={deck:{pos:[0,0,0]}};
  const reference={anchors,assets:{stock:{model:'ceramic',source:'model',box}},
    props:{west:{asset:'stock',anchor:'deck',offset:[-3,-2,0]},east:{asset:'stock',anchor:'deck',offset:[-1.6,-2,0],yawDeg:26},
      north:{asset:'stock',anchor:'deck',offset:[-3,-1,0],yawDeg:-13},seal:{asset:'stock',anchor:'deck',offset:[-2.18,-.7,.12],yawDeg:25}}};
  const survey={sample:'opened-room',rows:Object.entries(reference.props).map(([id,q])=>({
    id,model:'ceramic',box,pos:world(q.offset),yawDeg:angle+(q.yawDeg??0),scale:1,
  }))};
  const layout={anchors,assets:{stock:{model:'plinth',source:'model',box:{min:[-.3,-.25,0],max:[.3,.25,.95]}},
    canvas:{model:'matte',source:'model',box:{min:[-.4,-.23,0],max:[.4,.23,1.6]}}},
    props:{stand:{asset:'stock',anchor:'deck',offset:[-.65,1.25,0]},
      screen:{asset:'canvas',anchor:'deck',offset:[-1.22,0,0]}}};
  const brief={location:{reference,brief:{anchor:'deck',fit:['west','east','north'],witness:['seal']},survey},author:{layout,anchor:'deck'},
    space:{floor:{min:[-4,-3],max:[4,3]},walls:{},fixedKeepOut:{}},
    travel:{from:[-3,2.7],to:[3,2.7],envelope:{widthM:.36,lengthM:.36,heightM:1.75}}};
  const alternate=structuredClone(brief), props=alternate.author.layout.props;
  props.display=props.stand;delete props.stand;
  props.screen.offset=split?[.22,0,0]:[1.85,.3,0];
  return {format:'auteur.set-screen-brief/1',baseline:'amber',cases:{amber:pack(brief),blue:pack(alternate,'display')},rig:{
    clock:{source:'gallery',num:24000,den:1001},frame:19,views:{
      west:{pos:[-3,-4,1.25],target:[-.82,.55,.68],fov:51},
      east:{pos:[3,-4,1.25],target:[-.82,.55,.68],fov:51}},
    order:['west','east'],controls:{token:'seal'},occluders:{side:'north'},
    checks:{hero:{minPixels:10,minVisiblePermille:850},token:{minPixels:3,minVisiblePermille:500}},
  }};
}
function decodeGlb(b){
  assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
}
test('rotated, raised unfamiliar stage preserves camera world frame, semantic targets, route and same-shot evidence',()=>{
  const b=fixture(), summary=S.plan(b);
  assert.equal(summary.state,'shared-view',JSON.stringify(summary));assert.equal(summary.commonView,'east');
  const h=S.handoff(summary);
  h.frame.pos.forEach((v,k)=>approx(v,at[k]));approx(h.frame.yawDeg,72);
  for(const [k,v] of Object.entries(b.rig.views)){
    h.rig.worldViews[k].pos.forEach((v0,j)=>approx(v0,world(v.pos)[j]));
    h.rig.worldViews[k].target.forEach((v0,j)=>approx(v0,world(v.target)[j]));
  }
  assert.equal(h.variants.amber.views.west.pass,false);
  assert.ok(h.variants.amber.views.west.failed.some(x=>x.role==='hero'&&x.reason==='occluded'));
  assert.equal(h.variants.amber.views.east.pass,true);
  assert.equal(h.variants.blue.views.west.pass,true);
  assert.deepEqual(h.variants.blue.roleBindings,{hero:'display'});
  assert.deepEqual(h.variants.blue.delta,{added:[],removed:[],changed:[{role:'screen',changes:['pos']}]});
  assert.equal(h.variants.blue.route.sameAsBaseline,true);
  assert.equal(h.evidence.runtime,'blocked');assert.equal(h.evidence.worldClearance,null);
  assert.equal(S.check(b,JSON.parse(JSON.stringify(h))).state,'checked');
  const reordered={...b,cases:{blue:b.cases.blue,amber:b.cases.amber}};
  assert.equal(S.plan(reordered).sha256,summary.sha256);
});
test('both candidates can have a passing shot without an admissible shared shot; still publish diagnostic first-take inputs',()=>{
  const b=fixture(true), p=S.plan(b);
  assert.equal(p.state,'no-common-view',JSON.stringify(p));assert.equal(p.commonView,null);
  const h=S.handoff(p);
  assert.equal(h.variants.amber.views.east.pass,true);assert.equal(h.variants.amber.views.west.pass,false);
  assert.equal(h.variants.blue.views.west.pass,true);assert.equal(h.variants.blue.views.east.pass,false);
  assert.throws(()=>S.firstTake(p,'amber'),/omitted view requires/);
  const west=S.firstTake(p,'amber','west');
  assert.equal(firstTakeArchiveDraft(west).ready,false);
  assert.equal(S.check(b,h).state,'checked');
});
test('a set edit changes the independently replayed route without changing the route brief or accepted camera',()=>{
  const b=fixture(), alternate=b.cases.blue.brief;
  alternate.author.layout.props.screen.offset=[1.6,2.7,0];b.cases.blue=pack(alternate,'display');
  const p=S.plan(b);assert.equal(p.commonView,'east',JSON.stringify(p));
  const h=S.handoff(p), old=h.variants.amber.route, fresh=h.variants.blue.route;
  assert.equal(fresh.modeled,'reproduced');assert.equal(fresh.sameAsBaseline,false);
  assert.notEqual(fresh.sha256,old.sha256);assert.ok(fresh.lengthM>old.lengthM+.01);
  assert.equal(S.check(b,h).state,'checked');
});
test('shared witness selection cannot use a fitting marker or silently replace/double-label an authored role',()=>{
  const b=fixture();
  b.rig.controls.token='east';
  assert.equal(S.plan(b).reason,'controlNotWithheldOrContextMissing');
  b.rig.controls.token='seal';
  b.cases.blue.roles.hero='unowned';
  assert.equal(S.plan(b).reason,'targetMissing');
  b.cases.blue.roles.hero='screen';
  const blue=b.cases.blue.brief;blue.author.layout.props.Hero=blue.author.layout.props.display;delete blue.author.layout.props.display;
  b.cases.blue={...pack(blue,'screen')};
  assert.equal(S.plan(b).reason,'proxyRoleAlias');
});
test('scope is exact: an independently valid alternative with changed room/travel data is not comparable; invalid receipt is rejected',()=>{
  const b=fixture(), h=S.handoff(S.plan(b));
  const other=b.cases.blue.brief;other.travel.envelope.widthM=.4;b.cases.blue=pack(other,'display');
  assert.equal(S.plan(b).reason,'sharedStageChanged');
  assert.equal(S.check(b,h).reason,'sharedStageChanged');
  const q=fixture();q.cases.blue.placement.route.worldPath[0][0]+=.01;
  assert.equal(S.plan(q).reason,'placementNotReproduced');
  const x=fixture();x.cases.blue.brief.author.layout.props.screen.offset[1]+=.1;
  assert.equal(S.plan(x).reason,'placementNotReproduced');
});
test('rehashing edited camera review/assembly values cannot replace original replay',()=>{
  const b=fixture(), p=S.plan(b), h=S.handoff(p);
  assert.throws(()=>S.handoff({...p}),/original plan|original setScreen/);
  h.variants.amber.views.west.pass=true;h.variants.amber.route.lengthM=.1;h.commonView='west';
  assert.equal(S.check(b,h).reason,'receiptChanged');
  const {sha256, ...rest}=h;h.sha256=fingerprint(rest);
  assert.equal(S.check(b,h).reason,'comparisonDoesNotReplay');
  const getter={get format(){assert.fail('user getter was invoked');}};
  assert.throws(()=>S.plan(getter),/not getters/);
});
test('each standalone FirstTake reproduces original pixels and uses identical local box/camera/clock coordinates in GLB',()=>{
  const b=fixture(),p=S.plan(b),h=S.handoff(p),data=engine.bytes(p);
  for(const k of Object.keys(b.cases)){
    const take=S.firstTake(p,k), evidence=h.variants[k].views[p.commonView];
    assert.deepEqual(take.scene.frames,[{frame:19},{frame:20}]);
    const one=firstTakeArchiveDraft(take,{expectAttempt:evidence.standaloneAttemptSha256});
    assert.equal(one.ready,true);assert.equal(one.report.executed,false);
    assert.equal(sha(one.selected),evidence.pngSha256);
    assert.deepEqual(one.selected,data.get(k+'.east.proxy.png'));
    const glb=decodeGlb(data.get(k+'.editable.glb'));
    for(const [name,v] of Object.entries(take.scene.boxes)){
      const n=glb.nodes.find(x=>x.name===name);
      assert.equal(typeof n.mesh,'number');
      [v.pos[0],v.pos[2],-v.pos[1]].forEach((value,i)=>approx(value,n.translation[i],1e-6));
    }
    const east=glb.nodes.find(x=>x.name==='east');
    assert.equal(typeof east.camera,'number');
    [3,1.25,4].forEach((v,i)=>approx(v,east.translation[i],1e-6));
    approx(glb.cameras[east.camera].perspective.yfov,51*Math.PI/180,1e-6);
  }
  assert.deepEqual(S.firstTake(p,'amber').scene.boxes.token,S.firstTake(p,'blue').scene.boxes.token);
});
test('real export/check CLI on disk, no overwrite, original-brief replay and rejection of substituted image',async()=>{
  const b=fixture(),dir=await mkdtemp(join(tmpdir(),'set-screen-test-'));
  try{
    const input=join(dir,'screen.json'), output=join(dir,'review');
    await writeFile(input,JSON.stringify(b));
    const cli=files('export/export-set-screen.mjs');
    const saved=JSON.parse((await exec(process.execPath,[cli,'plan',input,output])).stdout);
    assert.equal(saved.commonView,'east');assert.equal(saved.artifacts,14);
    const check=JSON.parse((await exec(process.execPath,[cli,'check',input,output])).stdout);
    assert.equal(check.state,'checked');assert.equal(check.artifactsChecked,14);
    await assert.rejects(exec(process.execPath,[cli,'plan',input,output]),x=>x.code===2&&x.stderr.includes('already exists'));
    const accepted=await exec(process.execPath,[files('post/archive-first-take.mjs'),'--spec',join(output,'amber.east.take.json')]);
    assert.equal(JSON.parse(accepted.stdout).state,'sampled-proxy-review-draft');
    await writeFile(join(output,'amber.east.proxy.png'),Buffer.from('not the emitted PNG'));
    await assert.rejects(exec(process.execPath,[cli,'check',input,output]),x=>x.code===2&&x.stderr.includes('artifact does not match replay'));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh stdio MCP loads discovery examples and independently routes to standard FirstTake with no addon calls',{timeout:45_000},async()=>{
  const nonce='auteur-world-screen-'+randomUUID(), b=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const src='const b='+JSON.stringify(b)+';const p=setScreen.plan(b);const input=setScreen.firstTake(p,"amber");const t=firstTake.rehearse(input,{attach:false});const checked=setScreen.check(b,setScreen.handoff(p));return {shared:p.commonView,shot:t.state,world:t.worldGeometryConfirmed,replay:checked.state,runtime:checked.runtime}';
    const r=await call('run',{code:src});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {shared:'east',shot:'accepted-for-offline-review',world:null,replay:'checked',runtime:'blocked'});
    const demo=await call('run',{code:api.find(x=>x.name==='setScreen.check').example});
    assert.equal(demo._meta.requests,0);assert.match(demo.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
