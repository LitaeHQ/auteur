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
import {install as briefTools} from '../../mcp/lang/modules/set_brief.mjs';
import {api,install as retake} from '../../mcp/lang/modules/set_retake.mjs';
import {install as journeyTools} from '../../mcp/lang/modules/set_journey.mjs';

const J=journeyTools({GtaError:Error}).globals.setJourney;
const S=install({GtaError:Error}).globals.setScreen;
const D=briefTools({GtaError:Error}).globals.setBrief;
const R=retake({GtaError:Error}), T=R.globals.setRetake;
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

function request(){
  const {b,h,choice}=scenario(true);
  return {comparison:b,receipt:h,selection:choice,card:D.card(D.plan(b,h,choice)),offers:{
    clear:{moves:{baffle:[-.6,0]}}, slight:{moves:{baffle:[.1,0]}},
    trade:{moves:{baffle:[-.6,0],display:[0,.6]}}, unavailable:{moves:{token:[.2,0]}},
  }};
}
test('explicit same-camera retake recovers comparative control with untouched target and unchanged route',()=>{
  const q=request(),p=T.plan(q);
  assert.equal(q.card.state,'diagnostic-only');
  assert.equal(q.card.proofs.blue.verdict,'hard-proxy-pass');
  assert.equal(p.state,'choices-ready');assert.equal(p.selected,null);
  assert.equal(p.view,'east');assert.equal(p.runtime,'blocked');assert.equal(p.visualConfirmed,null);
  const x=T.handoff(p,'clear');
  assert.equal(x.route.preserved,true);assert.equal(x.witness.old,q.card.sha256);
  assert.equal(x.witness.newVerdict,'ready-for-proxy-review');assert.equal(x.witness.losses.length,0);
  assert.deepEqual(x.witness.gains.map(a=>[a.role,a.frame,a.visibleDelta,a.visiblePermilleDelta]),[
    ['token',19,6,188],['token',20,6,188]]);
  assert.equal(x.baselineAttemptSha256,q.card.proofs.amber.attemptSha256);
  const v=R.bundle(p,'clear');
  const prepared=S.plan(v.comparison);
  assert.equal(v.screenReceipt.sha256,S.handoff(prepared).sha256);
  assert.equal(D.check(v.comparison,v.screenReceipt,v.selection,v.brief).state,'checked');
  assert.equal(T.firstTake(p,'clear').initial,q.card.view);
  assert.equal(T.check(q,x).state,'checked');
  assert.deepEqual(q.comparison.cases.blue.brief.author.layout.props.baffle.offset,[-1.6,-1.25,0]);
});
test('refuses a trade that restores the control at cost of target pixels even if the new SetBrief would pass',()=>{
  const p=T.plan(request()), by=Object.fromEntries(p.choices.map(x=>[x.choice,x]));
  for(const name of ['slight','trade'])assert.equal(by[name].reason,'targetOrControlRegressed');
  assert.equal(by.unavailable.reason,'notOwnedAuthoredRoot');
  assert.equal(by.trade.witness.newVerdict,'ready-for-proxy-review');
  assert.ok(by.trade.witness.losses.every(x=>x.role==='hero'&&x.oldVisible===140&&x.newVisible===116));
  assert.throws(()=>T.handoff(p,'trade'),/eligible/);
  assert.throws(()=>T.handoff({...p},'clear'),/original/);
});
test('preserves exact route unless explicitly told to accept a bounded same-opening detour',()=>{
  const q=request();q.offers={detour:{moves:{baffle:[-.6,0],screen:[-.25,2.4]}}};q.policy={maxShiftM:2.5};
  const p=T.plan(q);assert.equal(p.state,'no-eligible-choice');
  assert.equal(p.choices[0].reason,'modeledRouteNotPreserved');
  q.policy.route={kind:'same-openings',maxExtraM:.7};
  assert.equal(T.plan(q).choices[0].reason,'modeledRouteNotPreserved');
  q.policy.route.maxExtraM=.8;
  const r=T.plan(q),h=T.handoff(r,'detour');
  assert.equal(h.route.preserved,false);assert.equal(h.route.next.lengthM>6.7,true);
  assert.deepEqual(h.route.next.open,h.route.old.open);
});
test('an original route correction stays baked while an offered support-root move carries only that stack',()=>{
  const {b,choice}=scenario(true);
  for(const [k,v] of Object.entries(b.cases)){
    const q=v.brief;
    q.space.walls.panel={min:[-.1,-3],max:[.1,3],along:'y'};
    q.space.portals={door:{wall:'panel',span:[2.38,2.96]}};
    q.travel.offer=['door'];
    if(k==='blue'){
      q.author.layout.props.screen.offset=[.52,2.7,0];q.repairs=[{id:'old-clear',moves:{screen:[0,-.8]}}];
      const l=q.author.layout;
      l.assets.cap={model:'token',source:'model',box:{min:[-.025,-.025,0],max:[.025,.025,.1]}};
      l.anchors={...l.anchors,capMount:{from:'deck',offset:[-1.6,-1.25,0],yawDeg:43}};
      l.props.cap={asset:'cap',anchor:'capMount',offset:[0,0,0],on:'baffle'};
    }
    b.cases[k]=pack(q,v.roles.hero);
  }
  assert.equal(b.cases.blue.placement.repair.id,'old-clear');
  const h=S.handoff(S.plan(b)), card=D.card(D.plan(b,h,choice));
  const q={comparison:b,receipt:h,selection:choice,card,offers:{clear:{moves:{baffle:[-.6,0]}},child:{moves:{cap:[0,.2]}}}};
  const p=T.plan(q);assert.equal(p.state,'choices-ready',JSON.stringify(p));
  const picked=T.handoff(p,'clear');
  assert.equal(p.choices.find(x=>x.choice==='child').reason,'notOwnedAuthoredRoot');
  assert.equal(picked.oldRepair,'old-clear');
  assert.deepEqual(picked.movedRoles.map(x=>x.role),['baffle','cap']);
  assert.ok(picked.movedRoles.every(x=>x.root==='baffle'&&Math.abs(Math.hypot(...x.worldDelta)-.6)<1e-8));
  const v=R.bundle(p,'clear').comparison.cases.blue;
  assert.equal(v.brief.repairs.length,0);
  assert.deepEqual(v.placement.layout.props.screen,b.cases.blue.placement.layout.props.screen);
  assert.equal(v.placement.layout.props.cap.on,'baffle');
});
test('a clock-shifted, detached, or rehashed repaired claim cannot replace the original exact choice',()=>{
  const q=request(),p=T.plan(q), h=T.handoff(p,'clear');
  const stale=structuredClone(q);stale.comparison.rig.frame+=1;
  assert.equal(T.plan(stale).reason,'diagnosticDoesNotReplay');
  const optional=structuredClone(q);delete optional.offers.clear;
  assert.equal(T.check(optional,h).reason,'repairDoesNotReplay');
  h.witness.newVerdict='approved';
  assert.equal(T.check(q,h).reason,'receiptChanged');
  const {sha256, ...rest}=h;h.sha256=fingerprint(rest);
  assert.equal(T.check(q,h).reason,'repairDoesNotReplay');
  q.offers.clear.moves.baffle=[1.6,0];
  assert.throws(()=>T.plan(q),/bounded stage-local/);
});
test('CLI hands another editor six ordinary inputs that work in original public tools, no media custodied',async()=>{
  const q=request(),dir=await mkdtemp(join(tmpdir(),'set-retake-test-'));
  try{
    const input=join(dir,'request.json'),out=join(dir,'retake'),review=join(dir,'review');
    await writeFile(input,JSON.stringify(q));
    const cli=files('export-set-retake.mjs'), screen=files('export-set-screen.mjs');
    const proposed=JSON.parse((await exec(process.execPath,[cli,'review',input])).stdout);
    assert.equal(proposed.selected,null);
    const exported=JSON.parse((await exec(process.execPath,[cli,'plan',input,out,'clear'])).stdout);
    assert.equal(exported.state,'exported-offline-review-inputs');
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',input,out])).stdout).state,'checked');
    const made=JSON.parse((await exec(process.execPath,[screen,'plan',join(out,'comparison.json'),review])).stdout);
    assert.equal(made.artifacts,14);
    const c=JSON.parse(await readFile(join(out,'card.json'),'utf8'));
    const a=await readFile(join(review,'blue.east.proxy.png'));
    assert.equal(sha(a),c.proofs.blue.pngSha256);
    const archive=await exec(process.execPath,[files('archive-first-take.mjs'),'--spec',join(out,'first-take.json')]);
    assert.equal(JSON.parse(archive.stdout).state,'sampled-proxy-review-draft');
    await assert.rejects(exec(process.execPath,[cli,'plan',input,out,'clear']),/already exists/);
    await writeFile(join(out,'first-take.json'),'{}');
    await assert.rejects(exec(process.execPath,[cli,'check',input,out]),/does not match replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh stdio MCP replays and selects only an eligible author offer with no addon calls',{timeout:45_000},async()=>{
  const nonce='auteur-offline-retake-'+randomUUID(),{b}=scenario(true);
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const b='+JSON.stringify(b)+';const p=setScreen.plan(b);const s=setScreen.handoff(p);const choice={caseId:"blue"};const old=setBrief.plan(b,s,choice);const q={comparison:b,receipt:s,selection:choice,card:setBrief.card(old),offers:{clear:{moves:{baffle:[-.6,0]}}}};const a=setRetake.plan(q);const t=setRetake.firstTake(a,"clear");const h=setRetake.handoff(a,"clear");const c=setRetake.check(q,h);const f=firstTake.rehearse(t,{attach:false});return {old:old.state,selected:a.selected,shot:f.state,view:c.view,gain:h.witness.gains[0].visiblePermilleDelta,replay:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {old:'diagnostic-only',selected:null,shot:'accepted-for-offline-review',view:'east',gain:188,replay:'checked',runtime:'blocked'});
  }finally{close();}
});
