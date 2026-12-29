import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/chase_route.mjs';
import {install as framingFollow} from '../../mcp/lang/modules/framing_follow.mjs';
import {install as playblast} from '../../mcp/lang/modules/playblast.mjs';
import {install as editTime} from '../../mcp/lang/modules/edit_time.mjs';
import {install as animatic} from '../../mcp/lang/modules/animatic.mjs';
import {exportEditorialOtio} from '../../mcp/lang/modules/turnover.mjs';
import {axesFromRotation,obbCorners,toLocal} from '../../mcp/lang/modules/spatial.mjs';

const SCENE={name:"Transfer through moving scenery",fps:24,frames:48,
  boxes:{
    parcel:{"pos":[-0.55,0,1.35],"min":[-0.28,-0.16,-0.26],"max":[0.28,0.16,0.26],"colour":"#e89647"},
    screen:{"pos":[2.4,-1.85,1.4],"min":[-0.35,-0.06,-0.37],"max":[0.35,0.06,0.37],"colour":"#6298f1"},
    art:{"pos":[-0.6,1.6,1.05],"min":[-0.9,-0.08,-0.43],"max":[0.9,0.08,0.56],"colour":"#ce6893"},
    desk:{"pos":[0.9,0.8,0.55],"min":[-0.7,-0.42,-0.45],"max":[0.7,0.42,0.3],"colour":"#3ac39a"},
  },
  motion:{
    parcel:[{"frame":0,"pos":[-0.55,0,1.35]},{"frame":24,"pos":[-0.05,0.2,1.35]},{"frame":48,"pos":[0.55,0.65,1.35]}],
    screen:[{"frame":0,"pos":[2.4,-1.85,1.4]},{"frame":14,"pos":[2.4,-1.85,1.4]},{"frame":34,"pos":[-2.4,-1.85,1.4]},{"frame":48,"pos":[-2.4,-1.85,1.4]}],
  },
  gates:[
    {"frame":0,"eyes":{"start":{"pos":[-1.6,-5,1.45]}}},
    {"frame":12,"eyes":{"low":{"pos":[-0.95,-5,1.45]},"lift":{"pos":[-0.9,-5,2.26],"penaltyM":0.04}}},
    {"frame":24,"eyes":{"low":{"pos":[0.05,-5,1.45]},"mid":{"pos":[0.02,-5,2.32]},"high":{"pos":[0.05,-5,3.02],"penaltyM":0.07}}},
    {"frame":36,"eyes":{"low":{"pos":[0.95,-5,1.45]},"lift":{"pos":[0.95,-5,2.35],"penaltyM":0.04}}},
    {"frame":48,"eyes":{"end":{"pos":[1.55,-4.9,1.45]}}},
  ],
  aim:{"weights":{"parcel":1}},
  sight:{"parcelCenter":{"role":"parcel","local":[0,0,0.03]}},
  formats:{"wide":{"raster":[160,90],"minProjectedPx":70,"minVisible":0.75},"portrait":{"raster":[99,176],"minProjectedPx":180,"minVisible":0.75}},
  fovs:[43,48],
  cues:[{"id":"enter","frame":7},{"id":"seam","frame":25},{"id":"release","frame":41}],
  limits:{"speedMps":3.2,"climbMps":3.2,"joinDeltaMps":4.8},
};
const fixture=()=>structuredClone(SCENE);
function intro(mode='sight'){
  const x=fixture();x.gates.slice(1,-1).forEach(k=>{k.eyes={low:k.eyes.low};});
  const crossing=(x,y,z)=>[{frame:0,pos:[x,y,z]},{frame:24,pos:[x,y,z]},{frame:25,pos:[-x,y,z]},{frame:48,pos:[-x,y,z]}];
  if(mode==='sight')x.motion.screen=crossing(2.4,-1.85,1.4);
  else{
    delete x.motion.screen;delete x.boxes.screen;
    x.boxes.trolley={pos:[1.6,-5.2,1.45],min:[-.1,-.1,-.13],max:[.1,.1,.13],colour:'#6298f1'};
    x.motion.trolley=crossing(1.6,-5.2,1.45);
  }
  return x;
}
const requested={fromFrame:24,from:'low',to:'low',fov:43,format:'wide',samples:[24,24.5,25]};
const make=()=>{
  const globals={},s={images:[]};for(const fn of [install,framingFollow,playblast,editTime,animatic]){
    Object.assign(globals,fn({GtaError:Error,globals,s}).globals);
  }
  return {tool:globals.chaseRoute,s};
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
test('native timed chase rises early rather than taking the superficially shorter route through the moving screen',()=>{
  const {tool}=make(),x=fixture(),before=JSON.stringify(x),p=tool.plan(x);
  assert.equal(p.state,'planned');assert.equal(p.objectiveProven,true);
  assert.match(p.routeKey,/^[a-f0-9]{64}$/);assert.equal(JSON.stringify(x),before);
  assert.deepEqual(p.draft,{fov:43,choices:['start','lift','high','lift','end']});
  assert.equal(p.route[2].xyzUm[2],3020000);assert.deepEqual(p.route.map(k=>k.frame),[0,12,24,36,48]);
  assert.ok(p.rejections['moving-sight-obstruction']>=3);
  assert.ok(p.rejections['camera-speed-or-climb']>=1);
  assert.deepEqual(p.clock,{fps:24,frames:48,sourceFrameZero:0});
  assert.ok(p.lengthUm>4100000);assert.equal(p.preferenceUm,150000);
  assert.equal(p.work.tiles,96);assert.equal(p.joinDeltaUmS.length,3);
  assert.ok(p.proofs.every(k=>k.raster.wide.roles.parcel.minVisiblePermille===1000&&k.raster.portrait.roles.parcel.minVisiblePermille===1000));
  const h=tool.handoff(p),ot=exportEditorialOtio(h.turnover);
  assert.equal(h.format,'auteur.chase-route/1');assert.equal(h.routeKey,p.routeKey);assert.equal(p.worldClearance,null);
  assert.deepEqual(ot.report.beats.map(k=>[k.atFrame,k.sourceFrame]),[[7,7],[25,25],[41,41]]);
  assert.deepEqual(ot.report.manifest.map(x=>x.sourceRange),[[0,48]]);
  assert.equal(ot.otio.tracks.children[0].children[0].media_references.DEFAULT_MEDIA.OTIO_SCHEMA,'MissingReference.1');
});
test('dense independent relative projection confirms the moving box in wide and portrait between native frames',()=>{
  const {tool}=make(),x=fixture(),p=tool.plan(x),A=x.boxes.parcel;
  const R=Math.PI/180;
  for(let n=0;n<=192;n++){
    const f=tool.frame(p,n/4),b=f.poses.parcel,v=f.view,F=2*Math.tan(v.fov*R/2);
    for(const aspect of [16/9,9/16]){
      for(const q of obbCorners({pos:b.pos,...axesFromRotation(b.rotDeg)},A.min,A.max)){
        const [X,Y,Z]=toLocal({pos:v.pos,...axesFromRotation(v.rotDeg)},q);
        assert.ok(Y>0);const u=.5+X/(Y*F*aspect),w=.5-Z/(Y*F);
        assert.ok(u>.05&&u<.95&&w>.05&&w<.95);
      }
    }
  }
  const q=tool.frame(p,18);q.view.pos.forEach((v,i)=>closeNum(v,[-.425,-5,2.64][i],1e-10));
});
test('a moving blocker fully hides the parcel only at a fractional frame, despite both adjacent native renders passing',()=>{
  const {tool,s}=make(),x=intro(),p=tool.plan(x),r=tool.edge(x,requested);
  assert.equal(p.state,'blocked');assert.equal(p.routeKey,null);
  assert.equal(r.state,'blocked');assert.equal(r.reason,'moving-sight-obstruction');
  assert.equal(r.witness.interiorOnly,true);assert.deepEqual(r.witness.piece,[24,25]);
  assert.ok(r.witness.atMicroFrame>24400000&&r.witness.atMicroFrame<24500000);
  assert.ok(r.witness.exitMicroFrame>24500000&&r.witness.exitMicroFrame<24600000);
  assert.deepEqual(r.samples.map(k=>k.stats.parcel.visiblePx),[144,0,144]);
  const a=png(s.images[r.image-1].data);assert.match(a.bytes.toString('latin1'),/NOT GAME CAPTURE/);
  assert.equal(sha(a.bytes),r.artifact.sha256);
  assert.deepEqual(r.samples.map(k=>orange(a,k.tile,160,90)),[144,0,144]);
  assert.throws(()=>tool.preview(p,{format:'wide'}),/original verified/);
});
test('another moving block intersects the conservative eye body mid-frame even when sight and gate endpoints look clear',()=>{
  const {tool}=make(),x=intro('body'),{samples,format,...o}=requested,r=tool.edge(x,o);
  assert.equal(r.state,'blocked');assert.equal(r.reason,'moving-eye-clearance');assert.equal(r.witness.blocker,'trolley');
  assert.equal(r.witness.interiorOnly,true);assert.deepEqual(r.witness.piece,[24,25]);
  assert.ok(r.witness.atFrame>24.3&&r.witness.exitFrame<24.6);
  assert.equal(tool.plan(x).state,'blocked');
});
test('a clear point-ray alone does not qualify the moving solid; raster failure rejects its exact edge and the graph retries',()=>{
  const {tool}=make(),x=fixture();x.boxes.screen.max[2]=-.065;
  x.formats.wide.minVisible=.9;x.formats.portrait.minVisible=.9;
  const E=tool.edge(x,{fromFrame:12,from:'low',to:'low',fov:43,format:'wide',samples:[23]});
  assert.equal(E.state,'checked');assert.equal(E.samples[0].stats.parcel.visiblePx,112);
  const p=tool.plan(x);
  assert.equal(p.state,'planned');assert.equal(p.work.rasterRefusals,1);assert.equal(p.work.routesRechecked,2);
  assert.deepEqual(p.draft.choices,['start','low','mid','low','end']);
  assert.ok(p.issues.some(x=>x.reason==='proxy-occluded-or-tied'&&x.atFrame===23));
  const bad=tool.check(x,{fov:43,choices:['start','low','low','low','end']});
  assert.equal(bad.reason,'proxy-occluded-or-tied');assert.equal(bad.routeKey,null);
});
test('scarce resources and a tight camera velocity-change authority do not produce a partial successful camera receipt',()=>{
  const {tool}=make(),x=fixture();x.limits.edgeBudget=1;
  let p=tool.plan(x);assert.equal(p.state,'inconclusive');assert.equal(p.reason,'edge-budget');
  x.limits.edgeBudget=100;x.limits.rasterBudget=6;
  p=tool.plan(x);assert.equal(p.state,'inconclusive');assert.equal(p.reason,'raster-budget');assert.equal(p.work.tiles,6);
  x.limits.rasterBudget=150;x.limits.joinDeltaMps=1.6;
  p=tool.plan(x);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-qualified-camera-route');assert.ok(p.work.joinRefusals>=1);
  assert.ok(p.issues.some(x=>x.reason==='join-velocity-delta'&&x.witnessedUmS>x.limitUmS));
});
test('only offered lenses and eyes can qualify, and an independently rechecked route preserves its exact receipt',()=>{
  const {tool}=make(),x=fixture();x.fovs=[18,43];x.formats.portrait.safe=[.30,.22,.70,.78];
  const p=tool.plan(x);assert.equal(p.state,'planned');assert.equal(p.draft.fov,43);
  assert.ok(p.issues.some(x=>x.fov===18&&x.reason==='continuous-framing'&&x.witness.format==='portrait'));
  const d=structuredClone(p.draft),q=tool.check(x,d);
  assert.equal(q.routeKey,p.routeKey);assert.equal(q.objectiveProven,false);
  const h=tool.handoff(p);h.draft.choices[2]='unoffered';
  assert.throws(()=>tool.check(x,h.draft),/unoffered/);
  assert.throws(()=>tool.handoff({...p}),/original verified/);
  p.route=[];assert.equal(tool.handoff(p).route.length,5);
  let ran=false;Object.defineProperty(x.gates[0],'eyes',{get(){ran=true;return {};}});assert.throws(()=>tool.plan(x),/accessors/);
  assert.equal(ran,false);
});
test('fresh disconnected public MCP discovers timed chase and emits real wide/portrait playblasts plus subframe diagnostic', {timeout:300000}, async()=>{
  const id='auteur-chase-route-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\\\\\.\\\\pipe\\\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const goal='Find an authored timed dolly through moving scenery without occluding its line of sight.';
    const help=await call('help',{goal});assert.match(help.content[0].text,/chaseRoute\.plan/);
    const code='const b='+JSON.stringify(fixture())+';const s='+JSON.stringify(intro())+';'+
      'const p=chaseRoute.plan(b);const h=chaseRoute.handoff(p);'+
      'const w=chaseRoute.preview(p,{format:"wide",strip:false,previewFps:8});'+
      'const v=chaseRoute.preview(p,{format:"portrait",strip:false,previewFps:8});'+
      'const bad=chaseRoute.edge(s,'+JSON.stringify(requested)+');'+
      'return {key:h.routeKey,choices:h.draft.choices,clock:h.clock,turnover:JSON.stringify(h.turnover),'+
      'markers:v.samples.filter(x=>x.marker==="cue").map(x=>x.frame),visual:v.visualConfirmed,artifacts:[w.artifacts[0],v.artifacts[0],bad.artifact],'+
      'blocked:[bad.reason,bad.witness.atMicroFrame,bad.samples.map(x=>x.stats.parcel.visiblePx)]};';
    const R=await call('run',{code}),text=R.content.find(c=>c.type==='text').text;
    assert.ok(!R.isError,text);assert.equal(R._meta.requests,0);
    const q=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(text);
    assert.ok(q,text);const v=JSON.parse(q[1]);
    assert.match(v.key,/^[a-f0-9]{64}$/);assert.equal(v.visual,null);assert.deepEqual(v.markers,[7,25,41]);
    assert.deepEqual(v.choices,['start','lift','high','lift','end']);assert.equal(v.clock.frames,48);
    assert.equal(v.blocked[0],'moving-sight-obstruction');assert.deepEqual(v.blocked[2],[144,0,144]);
    const art=R.content.filter(c=>c.type==='image').map(c=>png(c.data));
    assert.equal(art.length,3);assert.equal(art[2].frames.length,0);
    for(const [i,p] of art.entries()){assert.equal(v.artifacts[i].sha256,sha(p.bytes));assert.equal(v.artifacts[i].proxyOnly,true);}
    for(const p of art.slice(0,2)){assert.equal(p.frames.length,19);closeNum(p.frames.reduce((t,s)=>t+s,0),2,3e-5);}
    const ot=exportEditorialOtio(JSON.parse(v.turnover));assert.deepEqual(ot.report.manifest.map(k=>k.sourceRange),[[0,48]]);
  }finally{close();}
});
