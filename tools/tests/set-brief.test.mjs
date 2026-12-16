import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {install} from '../../mcp/lang/modules/set_screen.mjs';
import {api,install as briefTools,asMarkdown} from '../../mcp/lang/modules/set_brief.mjs';
import {install as journeyTools} from '../../mcp/lang/modules/set_journey.mjs';

const J=journeyTools({GtaError:Error}).globals.setJourney;
const S=install({GtaError:Error}).globals.setScreen;
const D=briefTools({GtaError:Error}).globals.setBrief;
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

function scenario(partial=false,split=false){
  const b=fixture(split);
  if(partial){
    const q=b.cases.blue.brief, l=q.author.layout;
    l.assets.baffle={model:'board',source:'model',box:{min:[-.09,-.07,0],max:[.09,.07,.45]}};
    l.props.baffle={asset:'baffle',anchor:'deck',offset:[-1.6,-1.25,0]};
    b.rig.checks.token={minPixels:2,minVisiblePermille:300};
    b.cases.blue=pack(q,'display');
  }
  const h=S.handoff(S.plan(b)), choice={caseId:'blue'};
  return {b,h,choice};
}
test('real shared take binds marker, semantic target and selected-case route to the exact source evidence',()=>{
  const {b,h,choice}=scenario(), p=D.plan(b,h,choice), c=D.card(p);
  assert.equal(p.state,'ready-for-proxy-review');assert.equal(p.view,'east');
  assert.equal(c.rig.clock.firstFrame,19);assert.equal(c.rig.clock.exclusiveEnd,21);
  assert.equal(c.evidence.localMediaChecked,false);assert.equal(c.evidence.runtime,'blocked');
  assert.equal(c.rig.allCandidatePass,true);
  const target=D.inspect(p,'hero'), control=D.inspect(p,'token');
  assert.deepEqual(target.originalRoles,{baseline:'stand',selected:'display'});
  assert.equal(control.originalRoles.suppliedWithheldRow,'seal');
  assert.deepEqual(control.frames.map(f=>[f.frame,f.deltas.visiblePermille]),[[19,0],[20,0]]);
  assert.equal(c.proofs.blue.attemptSha256,h.variants.blue.views.east.standaloneAttemptSha256);
  assert.equal(c.proofs.blue.pngSha256,h.artifacts.find(x=>x.name==='blue.east.proxy.png').sha256);
  assert.equal(c.spatial.selectedRoute.sameAsBaseline,true);
  assert.deepEqual(c.spatial.delta.changed,[{role:'screen',changes:['pos']}]);
  assert.equal(D.check(b,h,choice,c).state,'checked');
  assert.match(asMarkdown(c),/blue.east.proxy.png/);
  assert.throws(()=>D.inspect(p,'side'),/exact role/);
  assert.throws(()=>D.card({...p}),/original/);
});
test('both individual takes pass, but a newly occluded, unchanged control prevents a confident shared comparison',()=>{
  const {b,h,choice}=scenario(true), p=D.plan(b,h,choice), c=D.card(p);
  assert.equal(h.commonView,'east');
  assert.deepEqual(Object.values(c.proofs).map(p=>p.verdict),['hard-proxy-pass','hard-proxy-pass']);
  assert.equal(c.rig.allCandidatePass,true);
  assert.equal(p.state,'diagnostic-only');assert.equal(p.reason,'control-parity-failed');
  assert.deepEqual(p.controls.issues.map(r=>[r.frame, r.issues]),[
    [19,['control-lost-visible-fraction']],[20,['control-lost-visible-fraction']]]);
  const f=D.inspect(p,'token').frames[0];
  assert.equal(f.deltas.projectedPx,0);assert.equal(f.deltas.visiblePx,-6);assert.equal(f.deltas.visiblePermille,-188);
  assert.ok(f.baseline.pixelMargin>0&&f.selected.pixelMargin>0);
  assert.equal(c.evidence.visualConfirmed,null);assert.equal(c.evidence.humanReview,null);
  assert.equal(D.plan(b,h,{...choice,policy:{maxControlLossPermille:200}}).state,'ready-for-proxy-review');
});
test('no common view requires an explicit diagnostic angle, and separately passing opposite angles cannot substitute',()=>{
  const {b,h,choice}=scenario(false,true);
  assert.equal(h.commonView,null);
  assert.equal(D.plan(b,h,choice).reason,'no-view-selected');
  assert.equal(D.plan(b,h,{...choice,view:'east'}).reason,'hard-witness-rejected');
  assert.equal(D.plan(b,h,{...choice,view:'west'}).state,'diagnostic-only');
  assert.equal(D.plan(b,h,{...choice,view:'camera-2'}).reason,'viewNotInSharedRig');
  assert.equal(D.plan(b,h,{caseId:'amber',view:'east'}).reason,'differentKnownVariantRequired');
});
test('a same-named view, different clock or rehashed handoff cannot launder incompatible proof',()=>{
  const {b,h,choice}=scenario(), c=D.card(D.plan(b,h,choice));
  const other=structuredClone(b);other.rig.frame=22;
  const alt=S.handoff(S.plan(other));
  assert.equal(D.plan(other,h,choice).reason,'screenReceiptDoesNotReplay');
  assert.equal(D.check(other,alt,choice,c).reason,'cardDoesNotReplay');
  const moved=structuredClone(b);moved.rig.views.east.pos[2]+=.01;
  assert.equal(D.plan(moved,h,choice).reason,'screenReceiptDoesNotReplay');
  const forged=structuredClone(h);
  forged.variants.blue.views.east.pngSha256=h.variants.amber.views.east.pngSha256;
  const {sha256, ...rest}=forged;forged.sha256=fingerprint(rest);
  assert.equal(D.plan(b,forged,choice).reason,'screenReceiptDoesNotReplay');
  c.roles.hero.frames[0].deltas.visiblePermille=999;
  assert.equal(D.check(b,h,choice,c).reason,'cardChanged');
  const {sha256:unused,...q}=c;c.sha256=fingerprint(q);
  assert.equal(D.check(b,h,choice,c).reason,'cardDoesNotReplay');
  assert.equal(D.check(b,h,{...choice,policy:{maxControlLossPermille:42}},D.card(D.plan(b,h,choice))).reason,'cardDoesNotReplay');
});
test('CLI matches independently reproduced SetScreen files, exports only the card and memo and catches changed prose',async()=>{
  const {b,choice}=scenario(), dir=await mkdtemp(join(tmpdir(),'set-brief-test-'));
  try{
    const input=join(dir,'comparison.json'), selection=join(dir,'selection.json'), source=join(dir,'review'), out=join(dir,'card');
    await writeFile(input,JSON.stringify(b));await writeFile(selection,JSON.stringify(choice));
    const screenCLI=files('export-set-screen.mjs'),manifest=join(source,'manifest.json'),cli=files('export-set-brief.mjs');
    const produced=JSON.parse((await exec(process.execPath,[screenCLI,'plan',input,source])).stdout);
    assert.equal(produced.commonView,'east');
    const p=JSON.parse((await exec(process.execPath,[cli,'plan',input,manifest,selection,out])).stdout);
    assert.equal(p.state,'ready-for-proxy-review');
    const c=JSON.parse(await readFile(join(out,'card.json'),'utf8'));
    for(const v of Object.values(c.proofs))for(const a of v.artifacts)
      assert.equal(a.sha256,sha(await readFile(join(source,a.name))));
    const read=JSON.parse((await exec(process.execPath,[cli,'check',input,manifest,selection,out])).stdout);
    assert.equal(read.state,'checked');assert.equal(read.localMediaChecked,false);
    await assert.rejects(exec(process.execPath,[cli,'plan',input,manifest,selection,out]),/already exists/);
    await writeFile(join(out,'handoff.md'),'looks fine!');
    await assert.rejects(exec(process.execPath,[cli,'check',input,manifest,selection,out]),/prose does not match/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh stdio MCP independently scopes comparative evidence; disconnected with no addon requests',{timeout:45_000},async()=>{
  const nonce='auteur-set-brief-'+randomUUID(),{b}=scenario(true);
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const b='+JSON.stringify(b)+';const p=setScreen.plan(b);const s=setScreen.handoff(p);const q={caseId:"blue"};const d=setBrief.plan(b,s,q);const o=setBrief.inspect(d,"token");const c=setBrief.check(b,s,q,setBrief.card(d));return {state:d.state,why:d.reason,loss:o.frames[0].deltas.visiblePermille,shot:d.view,check:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {state:'diagnostic-only',why:'control-parity-failed',loss:-188,shot:'east',check:'checked',runtime:'blocked'});
  }finally{close();}
});
