import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/camera_editorial.mjs';
import {install as coverage} from '../../mcp/lang/modules/coverage.mjs';
import {install as playblast} from '../../mcp/lang/modules/playblast.mjs';
import {install as reframe} from '../../mcp/lang/modules/reframe_track.mjs';
import {install as editTime} from '../../mcp/lang/modules/edit_time.mjs';
import {install as animatic} from '../../mcp/lang/modules/animatic.mjs';
import {exportEditorialOtio} from '../../mcp/lang/modules/turnover.mjs';

const SCENE={brief:{name:"Platform delivery and sign-off",fps:24,frames:40,
  boxes:{
    parcel:{"pos":[0,0,1.3],"min":[-0.3,-0.17,-0.28],"max":[0.3,0.17,0.28],"colour":"#ef9f51"},
    sign:{"pos":[1.5,1.2,1.55],"min":[-0.18,-0.045,-0.25],"max":[0.18,0.045,0.25],"colour":"#47c798"},
    crossing:{"pos":[-2,-1.7,1.3],"min":[-0.43,-0.06,-0.55],"max":[0.43,0.06,0.55],"colour":"#6298f1"},
    curtain:{"pos":[-2,-0.25,1.3],"min":[-0.46,-0.04,-0.55],"max":[0.46,0.04,0.55],"colour":"#ad687e"},
    signmask:{"pos":[1.6,0.45,1.55],"min":[-0.46,-0.045,-0.55],"max":[0.46,0.045,0.55],"colour":"#896eb0"},
  },
  motion:{
    crossing:[{"frame":0,"pos":[-2,-1.7,1.3]},{"frame":4,"pos":[0,-1.7,1.3]},{"frame":8,"pos":[-2,-1.7,1.3]},{"frame":40,"pos":[-2,-1.7,1.3]}],
    curtain:[{"frame":0,"pos":[-2,-0.25,1.3]},{"frame":10,"pos":[-2,-0.25,1.3]},{"frame":11,"pos":[0,-0.25,1.3]},{"frame":40,"pos":[0,-0.25,1.3]}],
    signmask:[{"frame":0,"pos":[1.6,0.45,1.55]},{"frame":8,"pos":[1.6,0.45,1.55]},{"frame":9,"pos":[3.1,0.45,1.55]},{"frame":40,"pos":[3.1,0.45,1.55]}],
    sign:[{"frame":0,"pos":[1.5,1.2,1.55]},{"frame":13,"pos":[1.5,1.2,1.55]},{"frame":27,"pos":[1.88,1.65,1.57]},{"frame":40,"pos":[2.15,1.85,1.58]}],
  },
  cameras:{
    front:{"pos":[0,-5,1.3],"target":[0,0,1.3],"fov":48},
    detail:{"pos":[1.65,-2.5,1.55],"target":[1.65,1.2,1.55],"fov":38},
  },
  axis:["parcel","sign"],
  beats:[
    {"id":"reveal","atFrame":0,"roles":["parcel"],"height":0.129,"avoidCameras":["detail"],"cues":[{"id":"parcel_out","frame":5}]},
    {"id":"signoff","atFrame":13,"roles":["sign"],"height":0.16,"join":"cut","avoidCameras":["front"],"cues":[{"id":"name_resolves","frame":22}]},
  ],
  formats:{"wide":{"raster":[160,90]},"portrait":{"raster":[99,176],"maxPanUVPerS":[0.32,0.32]}}},
  options:{variants:{
    sidestep:{"parent":"front","offset":[2.8,0,0],"cost":18,"onlyBeats":["reveal"]},
    token:{"parent":"front","offset":[0.14,0,0],"cost":1,"onlyBeats":["reveal"]},
    steep:{"parent":"front","offset":[3.2,0,0],"cost":25,"onlyBeats":["reveal"]},
    blockedNarrow:{"parent":"front","fovDelta":-17,"cost":2,"onlyBeats":["reveal"]},
  },cuts:{"signoff":[8,9,10,11,12]},frameCost:3}};
const platform=()=>structuredClone(SCENE);
const make=()=>{
  const globals={},s={images:[]};for(const fn of [install,coverage,playblast,reframe,editTime,animatic]){
    Object.assign(globals,fn({GtaError:Error,globals,s}).globals);
  }
  return {tool:globals.cameraEditorial,s};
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
function orange(p,[x0,y0],w,h){
  let n=0;
  for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++){
    const i=y*(p.w*3+1)+1+x*3,r=p.raw[i],g=p.raw[i+1],b=p.raw[i+2];
    if(r>128&&r>g*1.35&&g>b*1.25)n++;
  }
  return n;
}
function simple(){
  return {
    name:'Simple action line',fps:24,frames:18,
    boxes:{hero:{pos:[-1,0,1.3],min:[-.26,-.16,-.28],max:[.26,.16,.28]},
      other:{pos:[1,0,1.3],min:[-.26,-.16,-.28],max:[.26,.16,.28]}},
    cameras:{south:{pos:[-1,-4,1.3],target:[-1,0,1.3],fov:48}},
    beats:[{id:'one',atFrame:0,roles:['hero']}],
    formats:{wide:{raster:[128,72]},portrait:{raster:[99,176]}}
  };
}
test('repair makes two coupled changes and preserves original authored clock, controls and approvals',()=>{
  const {tool}=make(),x=platform(),before=JSON.stringify(x),r=tool.repair(x.brief,x.options);
  assert.equal(r.state,'repair-planned');
  assert.match(r.repairKey,/^[a-f0-9]{64}$/);assert.match(r.authorityKey,/^[a-f0-9]{64}$/);
  assert.equal(r.baseline.state,'blocked');
  const blocked=r.baseline.witness.find(x=>x.camera==='front');
  assert.equal(blocked.frame,4);assert.equal(blocked.visible,0);assert.equal(blocked.projected,144);
  assert.ok(r.alternatives.witness.some(x=>x.camera==='token'&&x.frame===4));
  assert.ok(r.alternatives.witness.some(x=>x.camera==='sidestep'&&x.frame===11));
  assert.deepEqual(r.changes.cuts,[{enter:'signoff',from:13,to:11,cost:6}]);
  assert.deepEqual(r.changes.moves,[{shot:'reveal',camera:'sidestep',parent:'front',offsetUm:[2800000,0,0],
    aimUm:[0,0,0],fovMicroDeg:0,cost:18}]);
  assert.equal(r.changes.objective,24);assert.equal(JSON.stringify(x),before);
  const h=tool.handoff(r.plan),s=tool.shot(r.plan,'signoff'),otio=exportEditorialOtio(h.turnover);
  assert.equal(h.format,'auteur.camera-editorial/1');
  assert.equal(h.packageKey,r.packageKey);assert.deepEqual(h.clock,{fps:24,frames:40,sourceFrameZero:0});
  assert.deepEqual(h.shots.map(q=>[q.id,q.source,q.camera,q.atFrame,q.endFrame,q.cues.map(v=>v.frame)]),
    [['reveal','reveal','sidestep',0,11,[5]],['signoff','signoff','detail',11,40,[22]]]);
  assert.equal(s.formats.portrait.visibility.sampledFrames,29);
  assert.equal(s.formats.portrait.visibility.firstFrame,11);
  assert.ok(s.formats.portrait.continuous.worst.marginDepthM>0);
  assert.deepEqual(otio.report.manifest.map(x=>x.sourceRange),[[0,11],[11,40]]);
  assert.ok(otio.otio.tracks.children[0].children.every(x=>x.media_references.DEFAULT_MEDIA.OTIO_SCHEMA==='MissingReference.1'));
  assert.equal(r.visualConfirmed,null);assert.equal(r.mediaVerdict,null);assert.equal(r.executed,false);
});

test('frozen bounded search agrees with independent exhaustive recompiles of the same authored choices',()=>{
  const {tool}=make(),x=platform(),rank=[];
  for(const frame of [13,...x.options.cuts.signoff]){
    for(const [id,v] of [['front',{cost:0}],...Object.entries(x.options.variants)]){
      const b=structuredClone(x.brief),base=b.cameras.front;
      b.cameras={detail:b.cameras.detail,[id]:{pos:base.pos.map((v0,i)=>v0+(v.offset?.[i]??0)),
        target:base.target,fov:base.fov+(v.fovDelta??0)}};
      b.beats[1].atFrame=frame;b.beats[1].avoidCameras=[id];
      const p=tool.plan(b);
      if(p.state==='planned')rank.push([v.cost+Math.abs(frame-13)*x.options.frameCost,id,frame]);
    }
  }
  rank.sort((a,b)=>a[0]-b[0]);assert.ok(rank.length>=2);
  const r=tool.repair(x.brief,x.options);
  assert.deepEqual(rank[0],[r.changes.objective,r.accepted[0].camera,r.accepted[1].atFrame]);
  assert.ok(rank[0][0]<rank[1][0]);
});
test('one camera change or timing move alone cannot satisfy the same gates; a too-early cut hides the next subject',()=>{
  const {tool}=make(),x=platform(),variant=tool.repair(x.brief,{variants:{sidestep:x.options.variants.sidestep}});
  assert.equal(variant.reason,'no-admissible-camera-repair');assert.equal(variant.exhausted,false);
  assert.ok(variant.alternatives.witness.some(x=>x.camera==='sidestep'&&x.frame===11&&x.visible===0));
  const retime=tool.repair(x.brief,{cuts:{signoff:[9,10,11]}});
  assert.equal(retime.reason,'no-admissible-camera-repair');assert.equal(retime.plan,null);
  const early=tool.repair(x.brief,{cuts:{signoff:[8]},variants:{sidestep:x.options.variants.sidestep}});
  assert.equal(early.reason,'no-admissible-camera-repair');
  assert.ok(early.alternatives.witness.some(x=>x.camera==='detail'&&x.role==='sign'&&x.frame===8&&x.visible===0));
});

test('an authored cue and minimum hold cannot be moved to accommodate convenient raster coverage',()=>{
  const {tool}=make(),x=platform();
  x.brief.beats[0].cues[0].frame=11;
  const r=tool.repair(x.brief,{...x.options,minShotFrames:10});
  assert.equal(r.state,'blocked');assert.equal(r.exhausted,false);
  assert.ok(r.alternatives.counts['interval-cue-hold-or-knot-limit']>=4);
  assert.equal(r.plan,null);assert.equal(r.packageKey,null);
});

test('repair cannot cross the action line, relabel a near-identical view as a cut, or reuse an excluded parent',()=>{
  const {tool}=make(),b=simple();
  b.cameras.north={pos:[1,4,1.3],target:[1,0,1.3],fov:48};
  b.axis=['hero','other'];b.beats[0].avoidCameras=['north'];
  b.beats.push({id:'two',atFrame:9,roles:['other'],join:'cut',avoidCameras:['south']});
  const a=tool.repair(b,{variants:{southAlt:{parent:'south',offset:[2,0,0],cost:1,onlyBeats:['two']}}});
  assert.equal(a.state,'blocked');assert.ok(a.baseline.counts['axis reversal']>=1);
  assert.ok(a.alternatives.counts['axis reversal']>=1);
  assert.ok(!a.alternatives.witness.some(x=>x.camera==='southAlt'));

  const nearly=simple();
  nearly.beats.push({id:'two',atFrame:9,roles:['hero'],join:'cut'});
  const n=tool.repair(nearly,{variants:{tiny:{parent:'south',offset:[.025,0,0],cost:1,onlyBeats:['two']}}});
  assert.equal(n.reason,'no-admissible-camera-repair');
  assert.ok(n.alternatives.counts['distinct cut required']>=1);
});

test('keep the qualified brief unchanged, enforce bounded authorization and protect private proof receipts',()=>{
  const {tool}=make(),b=simple(),r=tool.repair(b,{variants:{raise:{parent:'south',offset:[0,0,.4],cost:1}}});
  assert.equal(r.state,'unchanged');assert.equal(r.changes.objective,0);
  assert.equal(r.baseline.state,'qualified');assert.equal(r.accepted[0].camera,'south');
  assert.throws(()=>tool.compareRepair({...r},{beforeCamera:'south',format:'wide',atFrame:4}),/original verified/);
  assert.throws(()=>tool.repair(b,{variants:{south:{parent:'south',offset:[0,0,.4],cost:1}}}),/new ID/);
  assert.throws(()=>tool.repair(b,{variants:{raise:{parent:'south',offset:[5,5,0],cost:1}}}),/invalid or empty/);
  assert.throws(()=>tool.repair(b,{cuts:{one:[4]}}),/unexpected keys/);
  let ran=false;const bad={parent:'south',cost:5};
  Object.defineProperty(bad,'offset',{get(){ran=true;return [0,0,3];}});
  assert.throws(()=>tool.repair(b,{variants:{getter:bad}}),/own data/);assert.equal(ran,false);
});
test('exhausted raster budget is inconclusive, not a no-solution claim or a portable plan',()=>{
  const {tool,s}=make(),x=platform(),r=tool.repair(x.brief,{...x.options,maxTiles:4});
  assert.equal(r.state,'blocked');
  assert.equal(r.exhausted,true);
  assert.equal(r.reason,'raster-budget');
  assert.equal(r.baseline.state,'not-established');assert.equal(r.plan,null);
  assert.ok(r.work.rasterTiles<=4);assert.equal(s.images.length,0);
});
test('same-frame original hypothesis versus corrected master has independently countable pixel ownership and bound receipt',()=>{
  const {tool,s}=make(),x=platform(),r=tool.repair(x.brief,x.options),
    p=tool.compareRepair(r,{beforeCamera:'front',format:'wide',atFrame:4});
  assert.equal(p.state,'proxy_rendered');
  assert.deepEqual(p.layout,['original-hypothesis','verified-repair']);assert.equal(p.repairKey,r.repairKey);
  const a=png(s.images[p.artifact.image-1].data);
  assert.match(a.bytes.toString('latin1'),/NOT GAME CAPTURE/);
  assert.equal(p.artifact.sha256,sha(a.bytes));
  assert.deepEqual([a.w,a.h],[332,111]);assert.equal(a.frames.length,0);
  assert.equal(p.before.roles.parcel.visiblePx,0);assert.equal(p.before.roles.parcel.meetsGate,false);
  assert.deepEqual(p.after.roles.parcel,{projectedPx:120,visiblePx:120,occludedPx:0,tiedPx:0,meetsGate:true});
  assert.equal(orange(a,p.before.tile,160,90),0);assert.equal(orange(a,p.after.tile,160,90),120);
  r.plan=null;r.repairKey='fake';
  const swap=tool.compareRepair(r,{beforeCamera:'front',format:'portrait',atFrame:11});
  assert.equal(swap.repairKey,p.repairKey);assert.equal(swap.before.shot,'reveal');assert.equal(swap.after.shot,'signoff');
  assert.equal(swap.before.roles.sign.meetsGate,null);assert.equal(swap.after.roles.sign.meetsGate,true);
  assert.equal(tool.compareRepair(r,{beforeCamera:'detail',format:'portrait',atFrame:4}).reason,'excluded-by-brief');
});
test('fresh disconnected public MCP discovers repair, works the platform brief, then emits real wide/portrait review and branch evidence',{timeout:300000},async()=>{
  const id='auteur-camera-repair-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\\\\\.\\\\pipe\\\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const goal='Repair occluded coverage in this authored camera edit using permitted camera offsets and alternate cut frames.';
    const help=await call('help',{goal});
    assert.match(help.content[0].text,/cameraEditorial\.repair/);assert.match(help.content[0].text,/Offline production leads/);
    const x=platform(),code='const r=cameraEditorial.repair('+JSON.stringify(x.brief)+','+JSON.stringify(x.options)+');'+
      ' if(!r.plan)return r; const h=cameraEditorial.handoff(r.plan);const t=turnover.inspect(h.turnover);'+
      ' const a=cameraEditorial.compareRepair(r,{beforeCamera:"front",format:"wide",atFrame:4});'+
      ' const w=cameraEditorial.preview(r.plan,{format:"wide",previewFps:8,strip:false});'+
      ' const p=cameraEditorial.preview(r.plan,{format:"portrait",previewFps:8,strip:false});'+
      ' return {repairKey:r.repairKey,key:h.packageKey,visual:r.visualConfirmed,cost:r.changes.objective,clock:h.clock,'+
      ' pair:[a.artifact,a.before.roles.parcel.visiblePx,a.after.roles.parcel.visiblePx],'+
      ' windows:h.shots.map(x=>[x.atFrame,x.endFrame]),otio:[t.state,t.outputFrames],'+
      ' images:[w.artifacts[0],p.artifacts[0]],markers:p.samples.filter(x=>x.marker==="cut"||x.marker==="cue").map(x=>[x.frame,x.marker])};';
    const result=await call('run',{code}),message=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,message);assert.equal(result._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);const r=JSON.parse(m[1]);
    assert.match(r.key,/^[a-f0-9]{64}$/);assert.match(r.repairKey,/^[a-f0-9]{64}$/);
    assert.equal(r.visual,null);assert.equal(r.cost,24);assert.deepEqual(r.windows,[[0,11],[11,40]]);
    assert.deepEqual(r.clock,{fps:24,frames:40,sourceFrameZero:0});
    assert.deepEqual(r.otio,['draft',40]);assert.deepEqual(r.markers,[[5,'cue'],[11,'cut'],[22,'cue']]);
    assert.deepEqual(r.pair.slice(1),[0,120]);
    const art=result.content.filter(c=>c.type==='image').map(c=>png(c.data));
    assert.equal(art.length,3);assert.equal(art[0].frames.length,0);
    const names=[r.pair[0],...r.images];
    for(const [i,p] of art.entries()){assert.equal(names[i].sha256,sha(p.bytes));assert.equal(names[i].proxyOnly,true);}
    for(const p of art.slice(1))closeNum(p.frames.reduce((t,s)=>t+s,0),40/24,3e-5);
  }finally{close();}
});
