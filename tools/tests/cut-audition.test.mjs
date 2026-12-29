import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync,crc32} from 'node:zlib';
import {install} from '../../mcp/lang/modules/cut_audition.mjs';
import {install as camera} from '../../mcp/lang/modules/camera_editorial.mjs';
import {install as coverage} from '../../mcp/lang/modules/coverage.mjs';
import {install as playblast} from '../../mcp/lang/modules/playblast.mjs';
import {install as reframe} from '../../mcp/lang/modules/reframe_track.mjs';
import {install as editTime} from '../../mcp/lang/modules/edit_time.mjs';
import {install as animatic} from '../../mcp/lang/modules/animatic.mjs';
import {exportEditorialOtio} from '../../mcp/lang/modules/turnover.mjs';
import {axesFromRotation,toLocal,toWorld} from '../../mcp/lang/modules/spatial.mjs';

const SCENE={brief:{name:"Gallery delivery",fps:24,frames:40,
  boxes:{
    courier:{"pos":[-0.9,0,1.3],"colour":"#e89647","min":[-0.28,-0.14,-0.5],"max":[0.28,0.14,0.5]},
    greeter:{"pos":[1.5,0.4,1.37],"colour":"#4cc595","min":[-0.26,-0.14,-0.51],"max":[0.26,0.14,0.51]},
    poster:{"pos":[0.75,1.6,1.6],"colour":"#5a7cc8","min":[-0.45,-0.04,-0.56],"max":[0.45,0.04,0.56]},
  },
  motion:{
    courier:[{"frame":0,"pos":[-0.9,0,1.3]},{"frame":12,"pos":[-0.7,0,1.3]},{"frame":18,"pos":[-0.34,0,1.3]},{"frame":28,"pos":[-0.26,0,1.3]},{"frame":30,"pos":[0.35,0,1.3]},{"frame":40,"pos":[0.45,0,1.3]}],
  },
  cameras:{
    wide:{"pos":[0,-6,1.5],"target":[0,0,1.5],"fov":45},
    side:{"pos":[0.1,-5.5,1.9],"target":[0.1,0,1.5],"fov":44},
    tight:{"pos":[-0.25,-2.8,1.5],"target":[-0.25,0,1.5],"fov":38},
    speaker:{"pos":[1.35,-4.8,1.55],"target":[1.35,0,1.55],"fov":42},
    boxed:{"pos":[2.82,-5.3,1.55],"target":[2.82,0,1.55],"fov":45},
  },
  axis:["courier","greeter"],
  beats:[
    {"id":"announce","atFrame":0,"roles":["courier"],"cues":[{"id":"start","frame":5}]},
    {"id":"approach","atFrame":13,"roles":["courier"],"join":"cut","cues":[{"id":"contact_beat","frame":20}]},
    {"id":"reply","atFrame":28,"roles":["greeter"],"join":"cut","cues":[{"id":"reply_beat","frame":31}]},
  ],
  formats:{"wide":{"raster":[160,90]},"portrait":{"raster":[99,176],"maxPanUVPerS":[0.02,0.04]}}},
  axisSide:"right",
  cutWindows:{"approach":[12,16],"reply":[25,30]},
  marks:{"parcel":{"role":"courier","local":[0,0,0.1]},"courier_eye":{"role":"courier","local":[0,0,0.43]},"greeter_eye":{"role":"greeter","local":[0,0,0.43]}},
  checks:{"approach":{"action":{"mark":"parcel","maxResize":1.55,"maxSpeedFactor":4,"spanFrames":2}},"reply":{"eyeline":{"out":"courier_eye","in":"greeter_eye","minRoom":0.32,"maxHeightJump":0.12,"outDirection":"right"}}},
  schedules:{
    balanced:{"cameras":{"announce":"wide","approach":"side","reply":"speaker"}},
    punch:{"cameras":{"announce":"wide","approach":"tight","reply":"speaker"}},
    phone_trap:{"cameras":{"announce":"wide","approach":"side","reply":"boxed"},"cuts":{"reply":30}},
    earlier_reply:{"cameras":{"announce":"wide","approach":"side","reply":"speaker"},"cuts":{"approach":15,"reply":26}},
  }};
const fixture=()=>structuredClone(SCENE);
const make=()=>{
  const globals={},s={images:[]};for(const fn of [install,camera,coverage,playblast,reframe,editTime,animatic]){
    Object.assign(globals,fn({GtaError:Error,globals,s}).globals);
  }
  return {tool:globals.cutAudition,camera:globals.cameraEditorial,s};
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const closeNum=(a,b,t)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);

function png(data){
  const bytes=Buffer.from(data,'base64'),w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const chunks=[],frames=[];
  for(let i=8;i<bytes.length;){
    const len=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString(),o=bytes.subarray(i+8,i+8+len);
    assert.equal(crc32(bytes.subarray(i+4,i+8+len)),bytes.readUInt32BE(i+8+len));
    if(type==='fcTL')frames.push(o.readUInt16BE(20)/o.readUInt16BE(22));
    if(type==='IDAT')chunks.push(o);
    i+=12+len;
  }
  return {bytes,w,h,frames,raw:inflateSync(Buffer.concat(chunks))};
}
function colourCount(p,[x0,y0],w,h,type){
  let n=0;
  for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++){
    const i=y*(p.w*3+1)+1+x*3,r=p.raw[i],g=p.raw[i+1],b=p.raw[i+2];
    if(type==='orange'?r>128&&r>g*1.35&&g>b*1.25:g>120&&g>r*1.45&&g>b*1.15)n++;
  }
  return n;
}
const proof=(f,m)=>{const a=f.poses[m.role],v=f.view;
  const X=toWorld({pos:a.pos,...axesFromRotation(a.rotDeg)},m.local),
    [x,y,z]=toLocal({pos:v.pos,...axesFromRotation(v.rotDeg)},X),
    F=2*Math.tan(v.fov*Math.PI/360),[u0,v0]=v.opticalCenter??[.5,.5];
  return {uv:[u0+x/(y*F*m.aspect),v0-z/(y*F)],depth:y};
};

test('fixed source clock and frame cues survive two qualified edits while both diagnostic branches stay withheld',()=>{
  const {tool}=make(),x=fixture(),before=JSON.stringify(x),r=tool.plan(x);
  assert.equal(r.state,'qualified_options');assert.equal(r.selection,null);assert.equal(r.axisSide,'right');
  assert.match(r.auditionKey,/^[a-f0-9]{64}$/);assert.equal(r.visualConfirmed,null);assert.equal(r.gazeObserved,null);
  assert.deepEqual(r.clock,{fps:24,frames:40,sourceFrameZero:0});assert.equal(JSON.stringify(x),before);
  assert.deepEqual(r.qualified,['balanced','earlier_reply']);
  assert.deepEqual(r.options.map(o=>[o.id,o.state,o.checkedCutFormats]),[
    ['balanced','qualified',4],['punch','cut-conflict',4],['phone_trap','cut-conflict',4],['earlier_reply','qualified',4]
  ]);
  assert.deepEqual(r.options[2].issues.map(e=>[e.enter,e.format,e.reason]),[['reply','portrait','look-room']]);
  assert.ok(r.options[1].issues.some(e=>e.format==='portrait'&&e.reason==='screen-speed'));
  assert.ok(r.options[1].issues.some(e=>e.format==='wide'&&e.reason==='screen-size'));
  for(const name of ['punch','phone_trap']){
    assert.throws(()=>tool.handoff(r,name),/not qualified/);
    assert.throws(()=>tool.preview(r,name,{format:'wide'}),/not qualified/);
  }
  const h=tool.handoff(r,'balanced'),b=tool.handoff(r,'earlier_reply');
  assert.equal(h.format,'auteur.camera-editorial/1');
  assert.notEqual(h.packageKey,b.packageKey);
  assert.deepEqual(h.shots.map(o=>[o.atFrame,o.endFrame]),[[0,13],[13,28],[28,40]]);
  assert.deepEqual(b.shots.map(o=>[o.atFrame,o.endFrame]),[[0,15],[15,26],[26,40]]);
  assert.deepEqual(h.edit.beats,b.edit.beats);
  for(const H of [h,b]){
    const E=exportEditorialOtio(H.turnover);
    assert.deepEqual(E.report.beats.map(k=>[k.atFrame,k.sourceFrame]),[[5,5],[20,20],[31,31]]);
    assert.ok(E.otio.tracks.children[0].children.every(x=>x.media_references.DEFAULT_MEDIA.OTIO_SCHEMA==='MissingReference.1'));
  }
  r.qualified.push('punch');r.options[1].state='qualified';
  assert.throws(()=>tool.handoff(r,'punch'),/not qualified/);
  assert.throws(()=>tool.cut({...r},'punch','reply','wide'),/expected original/);
});

test('portrait-only look-room failure is independently projected through the actual authored crop',()=>{
  const {tool,camera}=make(),x=fixture(),r=tool.plan(x),chosen=x.schedules.phone_trap;
  const p=camera.plan({...x.brief,beats:x.brief.beats.map(b=>({...b,atFrame:chosen.cuts[b.id]??b.atFrame,
    avoidCameras:Object.keys(x.brief.cameras).filter(c=>c!==chosen.cameras[b.id])}))});
  assert.equal(p.state,'planned');
  for(const [name,v] of Object.entries(x.brief.formats)){
    const q=tool.cut(r,'phone_trap','reply',name,{attach:false}),mark=q.proof.checks[0],T=q.atFrame,aspect=v.raster[0]/v.raster[1],
      frames=[camera.frame(p,T,{format:name,side:'left'}),camera.frame(p,T,{format:name,side:'right'})],
      native=[proof(frames[0],{...x.marks.courier_eye,aspect}),proof(frames[1],{...x.marks.greeter_eye,aspect})],
      round=n=>Math.round(n*1e9);
    assert.equal(T,30);assert.equal(q.picture,null);
    assert.deepEqual(mark.eyeUVNano,native.map(x=>x.uv.map(round)));
    assert.deepEqual(mark.lookRoomUvNano,[round(1-native[0].uv[0]),round(native[1].uv[0])]);
    assert.deepEqual(mark.horizontalLookUvNano.map(Math.sign),[1,-1]);
    if(name==='portrait'){
      assert.equal(q.state,'cut-conflict');assert.ok(mark.lookRoomUvNano[0]<180e6);
    }else{
      assert.equal(q.state,'qualified');assert.ok(Math.min(...mark.lookRoomUvNano)>340e6);
    }
  }
});

test('camera-following crop can hide authored movement; a protected pose is not a qualified screen-motion match',()=>{
  const {tool}=make(),x=fixture();
  x.brief.formats.portrait.maxPanUVPerS=[1,1];
  const r=tool.plan(x);
  const a=tool.cut(r,'balanced','approach','portrait',{attach:false}).proof.checks[0];
  assert.ok(a.worldTravelUm.every(n=>n>15000));
  assert.ok(a.imageTravelNano.some(n=>n<6000000));
  assert.ok(a.issues.some(e=>e.reason==='screen-mark-dwell'));
  assert.equal(a.directionDeltaMicroDeg,undefined);
});

test('same-direction net travel does not hide a reverse native step inside the outgoing action bracket',()=>{
  const {tool}=make(),x=fixture(),m=x.brief.motion.courier;
  m.splice(1,1,{frame:11,pos:[-.717,0,1.3]},{frame:12,pos:[-.76,0,1.3]},{frame:13,pos:[-.64,0,1.3]});
  const r=tool.plan(x),a=tool.cut(r,'balanced','approach','wide',{attach:false}).proof.checks[0];
  assert.ok(a.worldTravelUm.every(n=>n>15000));
  assert.ok(a.directionDeltaMicroDeg<100000);
  assert.ok(a.issues.some(e=>e.reason==='world-reversal-inside-bracket'&&e.from===11&&e.to===12&&e.signed===-43000));
  assert.ok(a.issues.some(e=>e.reason==='screen-reversal-inside-bracket'));
});
test('visibility alone cannot make an action match with an impossible native time bracket',()=>{
  const {tool}=make(),x=fixture();
  x.checks.approach.action.spanFrames=12;
  const r=tool.plan(x);
  const a=tool.cut(r,'earlier_reply','approach','wide',{attach:false});
  assert.equal(a.state,'cut-conflict');
  assert.deepEqual(a.proof.checks[0].bracket,[3,15,27]);
  assert.ok(a.proof.checks[0].issues.some(k=>k.reason==='action-bracket'));
  assert.equal(a.proof.checks[0].imageTravelNano,undefined);
});

test('refuse unauthorized timing, displaced cues and camera exclusions without losing the valid alternative',()=>{
  const {tool}=make(),x=fixture(),a=x.schedules;
  x.brief.beats[1].cues[0].frame=15;
  x.brief.beats[2].avoidCameras=['boxed'];
  a.punch.cuts={approach:17};a.earlier_reply.cuts.approach=16;
  const r=tool.plan(x);
  assert.deepEqual(r.qualified,['balanced']);
  assert.ok(r.options[1].issues.some(k=>k.reason==='cut-outside-authority'));
  assert.ok(r.options[2].issues.some(k=>k.reason==='camera-excluded-by-brief'));
  assert.ok(r.options[3].issues.some(k=>k.reason==='cue-left-authored-beat'));
  const skip=tool.cut(r,'earlier_reply','approach','wide');
  assert.equal(skip.state,'blocked');assert.equal(skip.picture,null);
});
test('a self-consistent opposite-side schedule and a cosmetic camera alias are not legal alternatives',()=>{
  const {tool}=make(),x=fixture();
  const north={};
  for(const name of ['wide','side','speaker']){
    const c=x.brief.cameras[name];north[name+'_north']={...c,pos:[c.pos[0],-c.pos[1],c.pos[2]]};
  }
  Object.assign(x.brief.cameras,north);
  x.schedules={balanced:x.schedules.balanced,mirrored:{cameras:{announce:'wide_north',approach:'side_north',reply:'speaker_north'}}};
  const r=tool.plan(x);assert.deepEqual(r.qualified,['balanced']);
  assert.ok(r.options[1].issues.every(k=>k.reason==='outside-frozen-action-side'&&k.observed==='left'));
  delete x.brief.cameras.wide_north;delete x.brief.cameras.side_north;delete x.brief.cameras.speaker_north;
  x.brief.cameras.front_alias=structuredClone(x.brief.cameras.wide);
  x.schedules.mirrored.cameras={...x.schedules.balanced.cameras,announce:'front_alias'};
  assert.throws(()=>tool.plan(x),/not a materially distinct schedule/);
  let ran=false;Object.defineProperty(x.marks.parcel,'local',{get(){ran=true;return [0,0,0];}});
  assert.throws(()=>tool.plan(x),/getters/);assert.equal(ran,false);
});
test('diagnostic same-source cut pair has exact displayed frame indices and independently decodable role ownership',()=>{
  const {tool,s}=make(),r=tool.plan(fixture()),
    a=tool.cut(r,'phone_trap','reply','portrait');
  assert.equal(a.state,'cut-conflict');assert.equal(a.auditionKey,r.auditionKey);
  assert.deepEqual(a.views.map(x=>[x.atFrame,x.shot]),[[29,'approach'],[30,'reply']]);
  const p=png(s.images[a.picture.image-1].data);
  assert.equal(sha(p.bytes),a.picture.sha256);assert.deepEqual([p.w,p.h],[210,197]);
  assert.match(p.bytes.toString('latin1'),/NOT GAME CAPTURE/);
  assert.equal(colourCount(p,a.views[0].tile,99,176,'orange'),a.views[0].modelPixels.courier.visiblePx);
  assert.equal(colourCount(p,a.views[1].tile,99,176,'green'),a.views[1].modelPixels.greeter.visiblePx);
  assert.ok(a.views.every(x=>Object.values(x.modelPixels)[0].visiblePx>300));
  a.proof.checks[0].issues.length=0;
  assert.equal(tool.cut(r,'phone_trap','reply','portrait',{attach:false}).proof.checks[0].issues[0].reason,'look-room');
});

test('fresh disconnected public MCP discovers the workflow and really renders qualified cuts plus rejected diagnostic evidence',{timeout:300000},async()=>{
  const id='auteur-cut-audition-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\\\\\.\\\\pipe\\\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const goal='Compare these supplied camera schedules for look room and match on action before we deliver portrait and wide.';
    const help=await call('help',{goal});
    assert.match(help.content[0].text,/cutAudition\.plan/);assert.match(help.content[0].text,/Offline production leads/);
    const code='const a=cutAudition.plan('+JSON.stringify(fixture())+');'+
      ' const h=cutAudition.handoff(a,"balanced");const e=cutAudition.handoff(a,"earlier_reply");'+
      ' const x=cutAudition.cut(a,"punch","approach","wide");const y=cutAudition.cut(a,"phone_trap","reply","portrait");'+
      ' const p=cutAudition.preview(a,"balanced",{format:"wide",previewFps:8,strip:false});'+
      ' const q=cutAudition.preview(a,"earlier_reply",{format:"portrait",previewFps:8,strip:false});'+
      ' const marks=v=>v.samples.filter(v=>v.marker==="cut"||v.marker==="cue").map(v=>[v.frame,v.marker]);'+
      ' return {key:a.auditionKey,qualified:a.qualified,clock:a.clock,pictures:[x.picture,y.picture,p.artifacts[0],q.artifacts[0]],'+
      ' issue:[x.proof.checks[0].issues[0].reason,y.proof.checks[0].issues[0].reason],markers:[marks(p),marks(q)],packs:[h.packageKey,e.packageKey],visual:a.visualConfirmed};';
    const result=await call('run',{code}),message=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,message);assert.equal(result._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);const r=JSON.parse(m[1]);
    assert.match(r.key,/^[a-f0-9]{64}$/);assert.equal(r.visual,null);
    assert.deepEqual(r.qualified,['balanced','earlier_reply']);
    assert.deepEqual(r.issue,['screen-size','look-room']);assert.notEqual(...r.packs);
    assert.deepEqual(r.markers,[[[5,'cue'],[13,'cut'],[20,'cue'],[28,'cut'],[31,'cue']],
      [[5,'cue'],[15,'cut'],[20,'cue'],[26,'cut'],[31,'cue']]]);
    const art=result.content.filter(c=>c.type==='image').map(c=>png(c.data));
    assert.equal(art.length,4);assert.equal(art[0].frames.length,0);assert.equal(art[1].frames.length,0);
    for(const [i,p] of art.entries()){assert.equal(r.pictures[i].sha256,sha(p.bytes));assert.equal(r.pictures[i].proxyOnly,true);}
    for(const p of art.slice(2))closeNum(p.frames.reduce((t,s)=>t+s,0),40/24,4e-5);
    // Displaying deep objects inside a batch can abbreviate nested pin
    // records. Publish a single compact exact handoff independently.
    const pkg=await call('run',{code:'const a=cutAudition.plan('+JSON.stringify(fixture())+');'+
      'return JSON.stringify(cutAudition.handoff(a,"balanced"));'}),text=pkg.content.find(c=>c.type==='text').text;
    assert.ok(!pkg.isError,text);assert.equal(pkg._meta.requests,0);
    const [json,tail]=text.split(String.fromCharCode(10));
    assert.ok(json.startsWith('=> ')&&tail.includes('0 native call(s)'),text);
    const h=JSON.parse(JSON.parse(json.slice(3)));
    assert.equal(h.packageKey,r.packs[0]);
    assert.deepEqual(exportEditorialOtio(h.turnover).report.manifest.map(x=>x.sourceRange),[[0,13],[13,28],[28,40]]);
  }finally{close();}
});
