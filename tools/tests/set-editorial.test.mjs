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
import {install as retake} from '../../mcp/lang/modules/set_retake.mjs';
import {install as journeyTools} from '../../mcp/lang/modules/set_journey.mjs';

const J=journeyTools({GtaError:Error}).globals.setJourney;
const S=install({GtaError:Error}).globals.setScreen;
const D=briefTools({GtaError:Error}).globals.setBrief;
const R=retake({GtaError:Error}), T=R.globals.setRetake;
import {api,install as setEd} from '../../mcp/lang/modules/set_editorial.mjs';
const engine=setEd({GtaError:Error}), E=engine.globals.setEditorial;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const box={min:[-.13,-.13,0],max:[.13,.13,.42]};
const at=[20,30,3],angle=72,a=angle*Math.PI/180;
const world=([x,y,z=0])=>[at[0]+x*Math.cos(a)-y*Math.sin(a),at[1]+x*Math.sin(a)+y*Math.cos(a),at[2]+z];
const pack=(brief,name='stand')=>({brief,placement:J.handoff(J.plan(brief)),roles:{hero:name}});
const files=(name)=>fileURLToPath(new URL('../'+name,import.meta.url));
function geometryFixture(split=false){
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
  const b=geometryFixture(split);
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

function fixture(opt={}){
  const {rate=24000,den=1001,roll=0}=opt, {b,choice}=scenario(true);
  b.rig.clock.num=rate;b.rig.clock.den=den;b.rig.views.east.rollDeg=roll;
  const h=S.handoff(S.plan(b)), card=D.card(D.plan(b,h,choice));
  const retake={comparison:b,receipt:h,selection:choice,card,offers:{clear:{moves:{baffle:[-.6,0]}}}};
  const receipt=T.handoff(T.plan(retake),'clear');
  const request={name:'Gallery reprise',expect:{stageSha256:receipt.frozenStageSha256,attemptSha256:receipt.firstTakeAttemptSha256,
    epoch:card.rig.clock},datum:{pos:[18,28,2],yawDeg:-24},...(den!==1?{retimeFps:24}:{}),
    formats:{square:{raster:[128,128]},portrait:{raster:[96,176]}},
    cues:[{id:'sample1',sourceFrame:19},{id:'sample2',sourceFrame:20}]};
  return {retake,receipt,request};
}
test('normal Camera Editorial reproduces the exact original master after a world→editorial round trip and explicit rational mapping',()=>{
  const q=fixture(),p=E.plan(q);
  assert.equal(p.state,'ready-with-delivery-diagnostics',JSON.stringify(p));
  const h=E.handoff(p);
  assert.equal(h.formats.master.state,'original-master-reproduced');
  assert.equal(h.formats.square.state,'shared-crop-unpaired-evidence');
  assert.equal(h.formats.portrait.state,'native-diagnostic');
  assert.equal(h.formats.square.comparativeParity,'not-established-in-extra-format');
  assert.deepEqual(h.clock.ratio,{num:1001,den:1000});
  assert.equal(h.clock.mode,'explicit-frame-preserving-playback');
  assert.deepEqual(h.clock.frames,[
    {nativeFrame:0,sourceFrame:19,sourceSeconds:{num:19019,den:24000},nativeSeconds:{num:0,den:1}},
    {nativeFrame:1,sourceFrame:20,sourceSeconds:{num:1001,den:1200},nativeSeconds:{num:1,den:24}},
  ]);
  assert.deepEqual(h.clock.exclusiveSourceEndSeconds,{num:7007,den:8000});
  assert.deepEqual(h.clock.exclusiveNativeEndSeconds,{num:1,den:12});
  h.view.world.pos.forEach((v,k)=>approx(v,world([3,-4,1.25])[k]));
  const rebuild=([x,y,z])=>[18+x*Math.cos(-24*Math.PI/180)-y*Math.sin(-24*Math.PI/180),
    28+x*Math.sin(-24*Math.PI/180)+y*Math.cos(-24*Math.PI/180),2+z];
  const n=E.native(p,'repaired');
  rebuild(n.frames[0].view.pos).forEach((v,k)=>approx(v,h.view.world.pos[k]));
  assert.deepEqual(n.frames[0].rectUvNano,[0,0,1000000000,1000000000]);
  assert.deepEqual(n.frames[1].poses,n.frames[0].poses);
  assert.deepEqual(n.handoff.shots[0].cues,[{id:'sample1',frame:0},{id:'sample2',frame:1}]);
  assert.deepEqual(n.handoff.clock,{fps:24,frames:2,sourceFrameZero:0});
  assert.equal(n.handoff.turnover.placeholders,true);
  assert.equal(h.evidence.media,null);assert.equal(h.evidence.runtime,'blocked');
  assert.equal(E.check(q,h).state,'checked');
  assert.throws(()=>E.native(p,'repaired','portrait'),/available exact/);
});
test('individually good portrait-ish editor crops are not promoted to matched comparative evidence if lens framing differs',()=>{
  const q=fixture(),t=q.retake;
  t.offers.clear.moves.display=[.35,-.65];
  q.receipt=T.handoff(T.plan(t),'clear');q.request.expect.attemptSha256=q.receipt.firstTakeAttemptSha256;
  q.request.formats={close:{raster:[120,128],safe:[.06,.06,.94,.94]}};
  const p=E.plan(q);
  assert.equal(p.formats.close.state,'different-crops-not-comparable',JSON.stringify(p));
  assert.equal(p.formats.close.baseline.state,'planned');assert.equal(p.formats.close.repaired.state,'planned');
  const a=E.native(p,'baseline','close'),b=E.native(p,'repaired','close');
  assert.notDeepEqual(a.frames[0].rectUvNano,b.frames[0].rectUvNano);
  assert.equal(a.scope.comparativeParity,'not-established-in-extra-format');
});
test('integer-rate handoff preserves source cadence; fractional and rolled sources cannot be silently rounded',()=>{
  const native=fixture({rate:25,den:1}), p=E.plan(native),h=E.handoff(p);
  assert.equal(h.clock.mode,'exact-same-rate');assert.deepEqual(h.clock.ratio,{num:1,den:1});
  assert.equal(h.clock.native.fps,25);
  const a=fixture();delete a.request.retimeFps;
  assert.equal(E.plan(a).reason,'nativeClockRequiresExplicitRetime');
  a.request.retimeFps=48;assert.equal(E.plan(a).reason,'retimeOutsideSafeAuthoredRatio');
  const rolled=fixture({roll:2});
  assert.equal(E.plan(rolled).reason,'authoredRollUnsupportedByNativeCamera');
});
test('changed coordinates, swapped receipt, forged clock and exclusive-end cue are not detached approval',()=>{
  const q=fixture(),p=E.plan(q),h=E.handoff(p), old=structuredClone(h);
  q.request.cues[1].sourceFrame=21;
  assert.equal(E.plan(q).reason,'cueOutsideWitnessedHalfOpenEpoch');
  q.request.cues[1].sourceFrame=20;q.request.expect.epoch={...q.request.expect.epoch,firstFrame:20};
  assert.equal(E.plan(q).reason,'editorialBindingChanged');
  q.request.expect.epoch.firstFrame=19;q.receipt.view='west';
  assert.equal(E.plan(q).reason,'retakeReceiptDoesNotReplay');
  const z=fixture();z.request.datum.pos[2]+=.1;
  assert.equal(E.check(z,old).reason,'editorialDoesNotReplay');
  h.clock.source.firstFrame+=1;
  assert.equal(E.check(fixture(),h).reason,'receiptChanged');
  const {sha256, ...rest}=h;h.sha256=fingerprint(rest);
  assert.equal(E.check(fixture(),h).reason,'editorialDoesNotReplay');
});
test('real CLI saves native Camera Editorial input and placeholder OTIO source of exactly two frames; no media is produced',async()=>{
  const q=fixture(),dir=await mkdtemp(join(tmpdir(),'set-ed-handoff-'));
  try{
    const input=join(dir,'input.json'),out=join(dir,'editorial'),otio=join(dir,'test.otio');
    await writeFile(input,JSON.stringify(q));
    const cli=files('export/export-set-editorial.mjs');
    const p=JSON.parse((await exec(process.execPath,[cli,'plan',input,out])).stdout);
    assert.ok(p.files.includes('repaired.master.camera.json'));assert.ok(!p.files.some(k=>k.includes('.portrait.')));
    const x=JSON.parse((await exec(process.execPath,[cli,'check',input,out])).stdout);
    assert.equal(x.state,'checked');assert.equal(x.filesChecked,13);
    const f=join(out,'repaired.master.turnover.json');
    await exec(process.execPath,[files('export/export-edit-otio.mjs'),'--spec',f,'--out',otio]);
    const timeline=JSON.parse(await readFile(otio,'utf8'));
    const clip=timeline.tracks.children[0].children[0];
    assert.equal(clip.media_references.DEFAULT_MEDIA.OTIO_SCHEMA,'MissingReference.1');
    assert.equal(clip.source_range.start_time.value,0);assert.equal(clip.source_range.duration.value,2);
    assert.equal(clip.source_range.duration.rate,24);
    const frameMap=JSON.parse(await readFile(join(out,'repaired.master.frame-map.json'),'utf8'));
    assert.deepEqual(frameMap.frames.map(r=>r.sourceFrame),[19,20]);
    await assert.rejects(exec(process.execPath,[cli,'plan',input,out]),/already exists/);
    await writeFile(join(out,'repaired.master.frame-map.json'),'{}');
    await assert.rejects(exec(process.execPath,[cli,'check',input,out]),/does not match replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh stdio MCP reuses exact native Camera Editorial public API, with zero addon requests',{timeout:300000},async()=>{
  const nonce='auteur-set-editorial-'+randomUUID(),{b}=scenario(true);
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const b='+JSON.stringify(b)+';const p=setScreen.plan(b);const s=setScreen.handoff(p);const selection={caseId:"blue"};const old=setBrief.plan(b,s,selection);const card=setBrief.card(old);const retake={comparison:b,receipt:s,selection,card,offers:{clear:{moves:{baffle:[-.6,0]}}}};const receipt=setRetake.handoff(setRetake.plan(retake),"clear");const i={retake,receipt,request:{name:"Test scene",expect:{stageSha256:receipt.frozenStageSha256,attemptSha256:receipt.firstTakeAttemptSha256,epoch:card.rig.clock},datum:{pos:[18,28,2],yawDeg:-24},retimeFps:24}};const q=setEditorial.plan(i);const n=setEditorial.native(q,"repaired");const a=cameraEditorial.plan(n.spec);const w=cameraEditorial.handoff(a);const c=setEditorial.check(i,setEditorial.handoff(q));return {maps:n.frames.map(x=>x.sourceFrame),fps:w.clock.fps,keyMatches:w.packageKey===n.handoff.packageKey,proof:c.state,media:w.turnover.placeholders,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {maps:[19,20],fps:24,keyMatches:true,proof:'checked',media:true,runtime:'blocked'});
  }finally{close();}
});
