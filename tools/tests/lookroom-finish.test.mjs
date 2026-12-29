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
import {axesFromRotation,obbCorners,toLocal} from '../../mcp/lang/modules/spatial.mjs';

const SCENE={brief:{name:"Gallery dialogue finish",fps:24,frames:36,
  boxes:{
    host:{"pos":[-1.05,0,1.35],"colour":"#e89647","min":[-0.28,-0.14,-0.48],"max":[0.28,0.14,0.53]},
    guest:{"pos":[1.05,0,1.35],"colour":"#4cc595","min":[-0.28,-0.14,-0.48],"max":[0.28,0.14,0.53]},
    backdrop:{"pos":[0,1,1.36],"colour":"#5a7cc8","min":[-0.3,-0.05,-0.3],"max":[0.3,0.05,0.35]},
  },
  cameras:{
    open:{"pos":[0.32,-5.7,1.47],"target":[0.32,0,1.53],"fov":47},
    lead:{"pos":[-0.4,-5,1.51],"target":[-0.4,0,1.51],"fov":45},
    loose:{"pos":[-0.43,-5.4,1.49],"target":[-0.43,0,1.49],"fov":45},
    answer:{"pos":[0.4,-5,1.51],"target":[0.4,0,1.51],"fov":45},
  },
  axis:["host","guest"],
  beats:[
    {"id":"open","atFrame":0,"roles":["guest"],"cues":[{"id":"room","frame":3}]},
    {"id":"host","atFrame":10,"roles":["host"],"join":"cut","cues":[{"id":"ask","frame":14}]},
    {"id":"answer","atFrame":22,"roles":["guest"],"join":"cut","cues":[{"id":"reply","frame":27}]},
  ],
  formats:{"wide":{"raster":[160,90]},"portrait":{"raster":[99,176],"maxPanUVPerS":[0.2,0.15]}}},
  axisSide:"right",
  marks:{"host_eye":{"role":"host","local":[0,-0.13,0.435]},"guest_eye":{"role":"guest","local":[0.15,-0.13,0.43]}},
  checks:{"host":{"eyeline":{"out":"guest_eye","in":"host_eye","minRoom":0.42,"outDirection":"left"}},"answer":{"eyeline":{"out":"host_eye","in":"guest_eye","minRoom":0.55,"outDirection":"right"}}},
  schedules:{
    close:{"cameras":{"open":"open","host":"lead","answer":"answer"}},
    loose:{"cameras":{"open":"open","host":"loose","answer":"answer"}},
  }};
const fixture=()=>structuredClone(SCENE);
const authority=()=>({windows:[{enter:'answer',format:'portrait',side:'outgoing',spanFrames:8,holdFrames:2,maxDeltaUV:[.04,0]}]});
const make=()=>{
  const globals={},s={images:[]};for(const fn of [install,camera,coverage,playblast,reframe,editTime,animatic]){
    Object.assign(globals,fn({GtaError:Error,globals,s}).globals);
  }
  return {tool:globals.cutAudition,camera:globals.cameraEditorial,s};
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const closeNum=(a,b,t)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const pinned=(x,id='close')=>({...x.brief,beats:x.brief.beats.map(q=>({...q,
  avoidCameras:Object.keys(x.brief.cameras).filter(c=>c!==x.schedules[id].cameras[q.id])}))});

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
  let n=0,s=0;
  for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++){
    const i=y*(p.w*3+1)+1+x*3,r=p.raw[i],g=p.raw[i+1],b=p.raw[i+2];
    if(r>128&&r>g*1.35&&g>b*1.25){n++;s+=x-x0;}
  }
  return {n,x:s/n};
}
const reframeDirect=(cam,base,delta)=>cam.reframeLocal(base,{windows:[{shot:'host',format:'portrait',keys:[
  {frame:14,deltaUV:[0,0]},{frame:20,deltaUV:[delta,0]},{frame:22,deltaUV:[delta,0]}
]}]});

test('finish rescues only the rejected portrait’s declared outgoing eye room and retains a new exact native handoff',()=>{
  const {tool,camera}=make(),x=fixture(),before=JSON.stringify(x),a=tool.plan(x),r=tool.finish(a,'close',authority());
  assert.equal(a.state,'blocked');assert.deepEqual(a.options[0].issues.map(x=>[x.enter,x.reason,x.format]),[['answer','look-room','portrait']]);
  assert.equal(r.state,'finish-qualified');assert.deepEqual(r.qualified,['close']);assert.equal(JSON.stringify(x),before);
  assert.equal(r.baselinePackageKey,a.options[0].packageKey);assert.notEqual(r.baselinePackageKey,r.packageKey);
  assert.equal(r.checkedCutFormats,4);assert.deepEqual(r.clock,{fps:24,frames:36,sourceFrameZero:0});
  assert.equal(r.visualConfirmed,null);assert.equal(r.gazeObserved,null);assert.equal(r.executed,false);
  const c=r.changes[0],w=r.localWindows[0];
  assert.deepEqual(c.deltaUvNano,[14599432,0]);assert.deepEqual(c.window,[14,22]);
  assert.deepEqual(c.before.lookRoomUvNano,[503860586,569958151]);assert.deepEqual(c.after.lookRoomUvNano,[550002000,569958151]);
  assert.equal(c.before.heightJumpUvNano,c.after.heightJumpUvNano);
  assert.equal(w.framesReaudited,12);assert.equal(w.exactPinsChecked,4);
  const h=tool.handoff(r,'close'),old=camera.handoff(camera.plan(pinned(x)));
  assert.equal(h.format,'auteur.camera-editorial/1');
  for(const field of ['shots','clock','edit','formats','turnover'])assert.deepEqual(h[field],old[field]);
  assert.deepEqual(h.edit.beats.map(k=>[k.atFrame,k.sourceFrame]),[[3,3],[14,14],[27,27]]);
  assert.deepEqual(exportEditorialOtio(h.turnover).report.manifest.map(x=>x.sourceRange),[[0,10],[10,22],[22,36]]);
  assert.throws(()=>tool.handoff(a,'close'),/not qualified/);
  assert.throws(()=>tool.compareFinish({...r},'answer','portrait'),/expected a finish/);
});

test('localized proof preserves the exact crop outside its window, the untouched aspect, and every physical view across fractional frames',()=>{
  const {camera}=make(),x=fixture(),old=camera.plan(pinned(x)),p=reframeDirect(camera,old,.0146);
  assert.equal(p.state,'planned');assert.notEqual(old.packageKey,p.packageKey);
  const h=camera.shot(p,'host'),before=camera.shot(old,'host');
  assert.deepEqual(h.master,before.master);assert.deepEqual(h.formats.wide,before.formats.wide);
  assert.equal(h.formats.portrait.visibility.sampledFrames,12);
  for(let j=0;j<=144;j++){
    const t=j/4,f=camera.frame(p,t,{format:'portrait'}),I=camera.frame(old,t,{format:'portrait'}),
      wf=camera.frame(p,t,{format:'wide'}),wi=camera.frame(old,t,{format:'wide'});
    assert.deepEqual(wf,wi);
    if(t<=14||t>=22)assert.deepEqual(f,I);
    assert.deepEqual(f.view.pos,I.view.pos);assert.deepEqual(f.view.rotDeg,I.view.rotDeg);
    assert.equal(f.view.fov,I.view.fov);
    if(t>=10&&t<22){
      const role=f.poses.host,b=x.brief.boxes.host,v=f.view,K=2*Math.tan(v.fov*Math.PI/360),[u0,v0]=v.opticalCenter,
        corners=obbCorners({pos:role.pos,...axesFromRotation(role.rotDeg)},b.min,b.max);
      for(const q of corners){
        const [X,Y,Z]=toLocal({pos:v.pos,...axesFromRotation(v.rotDeg)},q),
          u=u0+X/(Y*K*9/16),w=v0-Z/(Y*K);
        assert.ok(u>=.06-1e-8&&u<=.94+1e-8&&w>=.06-1e-8&&w<=.94+1e-8);
      }
    }
  }
  const at=t=>camera.frame(p,t,{format:'portrait',side:'left'}).rectUvNano[0]-
    camera.frame(old,t,{format:'portrait',side:'left'}).rectUvNano[0];
  assert.equal(at(14),0);assert.equal(at(17),7300000);assert.equal(at(20),14600000);assert.equal(at(22),14600000);
  assert.equal(camera.frame(p,22,{format:'portrait'}).shot,'answer');
});

test('deny authority overflow, a crop pan that cannot reach the hold, and a raster budget that ends before all affected frames',()=>{
  const {tool}=make(),x=fixture(),a=tool.plan(x),short=authority();short.windows[0].maxDeltaUV=[.008,0];
  let p=tool.finish(a,'close',short);
  assert.equal(p.state,'finish-blocked');assert.equal(p.issues[0].reason,'offset-exceeds-authority');
  assert.deepEqual(p.issues[0].neededUvNano,[14599432,0]);assert.equal(p.packageKey,null);
  assert.throws(()=>tool.handoff(p,'close'),/not qualified/);
  const timeout=tool.finish(a,'close',{...authority(),maxTiles:6});
  assert.equal(timeout.cameraWitness.reason,'proxy-work-budget');assert.equal(timeout.cameraWitness.workTiles,6);
  x.brief.formats.portrait.maxPanUVPerS=[.01,.1];
  p=tool.finish(tool.plan(x),'close',authority());
  assert.equal(p.reason,'reframed-camera-refused');assert.equal(p.cameraWitness.witness.witness.why,'pan-speed');
  assert.equal(p.packageKey,null);
});

test('incoming correction only holds at the new speaker’s first native frames and fades back to the original path',()=>{
  const {tool}=make(),x=fixture();
  x.marks.host_eye.local[0]=-.16;x.marks.guest_eye.local[0]=0;
  const a=tool.plan(x),opts=authority();opts.windows[0].side='incoming';
  const p=tool.finish(a,'close',opts);
  assert.equal(p.state,'finish-qualified');
  assert.ok(p.changes[0].deltaUvNano[0]<0);
  assert.deepEqual(p.changes[0].window,[22,30]);
  assert.deepEqual(p.localWindows[0].windows[0].map(x=>x.frame),[22,24,30]);
  const q=tool.compareFinish(p,'answer','portrait');assert.equal(q.atFrame,22);
  assert.ok(q.eyeReadback.after.lookRoomUvNano[1]>=550000000);
  assert.equal(q.eyeReadback.after.lookRoomUvNano[0],q.eyeReadback.before.lookRoomUvNano[0]);
});

test('vertical eye alignment only uses the explicitly allowed Y axis on a letterbox extraction',()=>{
  const {tool}=make(),x=fixture();
  x.brief.formats={square:{raster:[128,128]},wide:{raster:[160,90],maxPanUVPerS:[.2,.3]}};
  x.marks.guest_eye.local[2]=.06;
  x.checks.host.eyeline.maxHeightJump=.3;
  x.checks.answer.eyeline.minRoom=.35;x.checks.answer.eyeline.maxHeightJump=.11;
  const y=authority();y.windows[0].format='wide';y.windows[0].maxDeltaUV=[0,.06];
  const a=tool.plan(x),p=tool.finish(a,'close',y);
  assert.ok(a.options[0].issues.some(q=>q.format==='wide'&&q.reason==='eye-height-jump'));
  assert.equal(p.state,'finish-qualified');assert.ok(p.changes[0].deltaUvNano[1]<0);
  assert.equal(p.changes[0].deltaUvNano[0],0);
  assert.ok(p.changes[0].after.heightJumpUvNano<110000000);
  assert.deepEqual(p.changes[0].after.lookRoomUvNano,p.changes[0].before.lookRoomUvNano);
});

test('crop room cannot fake reciprocal directions or repair the unauthorized counterpart',()=>{
  const {tool}=make(),x=fixture();
  x.checks.answer.eyeline.outDirection='left';
  let p=tool.finish(tool.plan(x),'close',authority());
  assert.equal(p.issues[0].reason,'eyeline-not-solvable-by-crop');assert.equal(p.issues[0].witness,'outgoing-look-direction');
  x.checks.answer.eyeline.outDirection='right';
  x.checks.answer.eyeline.minRoom=.6;
  p=tool.finish(tool.plan(x),'close',authority());
  assert.equal(p.issues[0].reason,'other-side-needs-correction');assert.equal(p.packageKey,null);
});
test('a successfully re-rendered local crop still cannot turn a different failed cut or format into an accepted handoff',()=>{
  const {tool,s}=make(),x=fixture();
  x.checks.host.eyeline.outDirection='right';
  const a=tool.plan(x),p=tool.finish(a,'close',authority());
  assert.equal(p.state,'finish-blocked');assert.equal(p.reason,'rechecked-cut-conflict');
  assert.ok(p.previewPackageKey);assert.equal(p.packageKey,null);
  assert.ok(p.changes[0].after.lookRoomUvNano[0]>=550000000);
  assert.ok(p.issues.every(q=>q.reason==='outgoing-look-direction'&&q.enter==='host'));
  assert.deepEqual(tool.cut(p,'close','answer','portrait',{attach:false}).state,'qualified');
  assert.throws(()=>tool.handoff(p,'close'),/not qualified/);
  assert.throws(()=>tool.preview(p,'close',{format:'portrait'}),/not qualified/);
  assert.equal(s.images.length,0);
});

test('same-frame diagnostic renders actual pixel translation without master, world or cut changes',()=>{
  const {tool,s}=make(),a=tool.plan(fixture()),r=tool.finish(a,'close',authority()),
    p=tool.compareFinish(r,'answer','portrait');
  assert.equal(p.state,'proxy_rendered');assert.equal(p.atFrame,21);assert.equal(p.exactEyeBoundaryFrame,22);
  assert.equal(p.packageKey,r.packageKey);assert.equal(p.baselinePackageKey,r.baselinePackageKey);
  assert.equal(p.after.rectUvNano[0]-p.before.rectUvNano[0],14599432);
  assert.equal(p.after.rectUvNano[1],p.before.rectUvNano[1]);
  const k=png(s.images[p.picture.image-1].data);assert.equal(p.picture.sha256,sha(k.bytes));
  assert.deepEqual([k.w,k.h],[210,197]);assert.match(k.bytes.toString('latin1'),/NOT GAME CAPTURE/);
  assert.ok(p.before.visiblePx>600&&p.after.visiblePx>600);
  const left=orange(k,p.before.tile,99,176),right=orange(k,p.after.tile,99,176);
  assert.equal(left.n,p.before.visiblePx);assert.equal(right.n,p.after.visiblePx);
  closeNum(left.x-right.x,4.6,.6);
});
test('low-level windows cannot introduce overnight crop drift or take two overlapping crop authorities',()=>{
  const {camera}=make(),x=fixture(),p=camera.plan(pinned(x));
  assert.throws(()=>camera.reframeLocal(p,{windows:[{shot:'host',format:'portrait',keys:[
    {frame:14,deltaUV:[.02,0]},{frame:22,deltaUV:[.02,0]}
  ]}]}),/return to the original path/);
  const w={shot:'host',format:'portrait',keys:[{frame:14,deltaUV:[0,0]},{frame:22,deltaUV:[.02,0]}]};
  assert.throws(()=>camera.reframeLocal(p,{windows:[w,w]}),/must not overlap/);
  const q=camera.reframeLocal(p,{windows:[{...w,format:'wide'}]});
  assert.equal(q.state,'blocked');assert.equal(q.witness.witness.why,'incompatible-frame');
});

test('fresh disconnected public MCP discovers precise finish, emits actual same-event PNG/APNG and an exact editable native handoff',{timeout:300000},async()=>{
  const id='auteur-lookroom-finish-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\\\\\.\\\\pipe\\\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const goal='Recover look room at an authored portrait cut with only a local crop shift.';
    const help=await call('help',{goal});
    assert.match(help.content[0].text,/cutAudition\.finish/);assert.match(help.content[0].text,/Offline production leads/);
    const code='const a=cutAudition.plan('+JSON.stringify(fixture())+');'+
      ' const s=cutAudition.finish(a,"close",'+JSON.stringify(authority())+');'+
      ' const h=cutAudition.handoff(s,"close"); const p=cutAudition.compareFinish(s,"answer","portrait");'+
      ' const f=cutAudition.preview(s,"close",{format:"portrait",previewFps:8,strip:false});'+
      ' const marks=f.samples.filter(v=>v.marker==="cut"||v.marker==="cue").map(v=>[v.frame,v.marker]);'+
      ' return {key:s.auditionKey,key2:h.packageKey,prior:s.baselinePackageKey,state:s.state,windows:s.localWindows,marks,'+
      ' pictures:[p.picture,f.artifacts[0]],handoff:JSON.stringify(h),visual:s.visualConfirmed};';
    const result=await call('run',{code}),message=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,message);assert.equal(result._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);const r=JSON.parse(m[1]),h=JSON.parse(r.handoff);
    assert.match(r.key,/^[a-f0-9]{64}$/);assert.equal(r.visual,null);assert.equal(r.state,'finish-qualified');
    assert.equal(h.packageKey,r.key2);assert.notEqual(h.packageKey,r.prior);assert.equal(r.windows[0].framesReaudited,12);
    assert.deepEqual(r.marks,[[3,'cue'],[10,'cut'],[14,'cue'],[22,'cut'],[27,'cue']]);
    assert.deepEqual(exportEditorialOtio(h.turnover).report.manifest.map(x=>x.sourceRange),[[0,10],[10,22],[22,36]]);
    const art=result.content.filter(c=>c.type==='image').map(c=>png(c.data));
    assert.equal(art.length,2);assert.equal(art[0].frames.length,0);
    for(const [i,p] of art.entries()){assert.equal(r.pictures[i].sha256,sha(p.bytes));assert.equal(r.pictures[i].proxyOnly,true);}
    closeNum(art[1].frames.reduce((t,s)=>t+s,0),36/24,4e-5);
  }finally{close();}
});
