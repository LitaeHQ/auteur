import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {axesFromRotation,obbCorners,toLocal} from '../../mcp/lang/modules/spatial.mjs';
import {install} from '../../mcp/lang/modules/camera_editorial.mjs';
import {install as coverage} from '../../mcp/lang/modules/coverage.mjs';
import {install as playblast} from '../../mcp/lang/modules/playblast.mjs';
import {install as reframe} from '../../mcp/lang/modules/reframe_track.mjs';
import {install as editTime} from '../../mcp/lang/modules/edit_time.mjs';
import {install as animatic} from '../../mcp/lang/modules/animatic.mjs';
import {exportEditorialOtio} from '../../mcp/lang/modules/turnover.mjs';

const make=()=>{
  const globals={},s={images:[]};for(const fn of [install,coverage,playblast,reframe,editTime,animatic]){
    Object.assign(globals,fn({GtaError:Error,globals,s}).globals);
  }
  return {tool:globals.cameraEditorial,s};
};
const rad=Math.PI/180;
const near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,x+' != '+y);
function scene(){
  const box=(pos,min,max,colour)=>({pos,min,max,colour});
  return {
    name:'Parcel wall and signature',fps:24,frames:40,
    boxes:{
      parcel:box([0,0,1.3],[-.3,-.17,-.28],[.3,.17,.28],'#ef9f51'),
      signature:box([1.5,1.2,1.55],[-.18,-.045,-.25],[.18,.045,.25],'#47c798'),
      screen:box([-2,-1.7,1.3],[-.43,-.06,-.55],[.43,.06,.55],'#6298f1')
    },
    motion:{
      screen:[{frame:0,pos:[-2,-1.7,1.3]},{frame:4,pos:[0,-1.7,1.3]},{frame:8,pos:[-2,-1.7,1.3]},{frame:40,pos:[-2,-1.7,1.3]}],
      signature:[{frame:0,pos:[1.5,1.2,1.55]},{frame:13,pos:[1.5,1.2,1.55]},{frame:27,pos:[1.88,1.65,1.57]},{frame:40,pos:[2.15,1.85,1.58]}]
    },
    cameras:{
      front:{pos:[0,-5,1.3],target:[0,0,1.3],fov:48},
      side:{pos:[3,-5,1.3],target:[0,0,1.3],fov:48},
      detail:{pos:[1.65,-2.5,1.55],target:[1.65,1.2,1.55],fov:38}
    },
    beats:[
      {id:'reveal',atFrame:0,roles:['parcel'],height:.129,avoidCameras:['detail'],cues:[{id:'first_look',frame:5}]},
      {id:'signature',atFrame:13,roles:['signature'],join:'cut',avoidCameras:['front','side'],cues:[{id:'brand_lock',frame:22}]}
    ],
    formats:{wide:{raster:[192,108]},portrait:{raster:[99,176],maxPanUVPerS:[.32,.32]}}
  };
}

function decode(data){
  const a=Buffer.from(data,'base64'),w=a.readUInt32BE(16),h=a.readUInt32BE(20);
  assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  let i=8,k=null,header=null;const frames=[],still=[],number=[];
  while(i<a.length){
    const len=a.readUInt32BE(i),type=a.subarray(i+4,i+8).toString(),o=a.subarray(i+8,i+8+len);
    assert.equal(crc32(a.subarray(i+4,i+8+len)),a.readUInt32BE(i+8+len));
    if(type==='acTL')header=o;
    if(type==='fcTL'){
      number.push(o.readUInt32BE(0));k={chunks:[],delay:o.readUInt16BE(20)/o.readUInt16BE(22)};frames.push(k);
    }
    if(type==='fdAT'){number.push(o.readUInt32BE(0));k.chunks.push(o.subarray(4));}
    if(type==='IDAT'){if(k)k.chunks.push(o);else still.push(o);}
    i+=12+len;
  }
  assert.deepEqual(number,number.map((_,i)=>i));
  if(header)assert.equal(header.readUInt32BE(0),frames.length);else frames.push({chunks:still,delay:null});
  return {w,h,bytes:a,frames:frames.map(f=>({...f,raw:inflateSync(Buffer.concat(f.chunks))})),animated:!!header};
}
function colourCount(frame,channel){
  let n=0,sx=0;const {raw,w,h}=frame;
  for(let y=15;y<h;y++)for(let x=0;x<w;x++){
    const i=y*(w*3+1)+1+x*3,r=raw[i],g=raw[i+1],b=raw[i+2];
    if(channel==='orange'?r>128&&r>g*1.35&&g>b*1.25:g>120&&g>r*1.45&&g>b*1.15){n++;sx+=x;}
  }
  return {n,u:n?sx/n:0};
}

test('complete camera audit rejects a view that passes quick probes at both ends and before a subtle occlusion',()=>{
  const {tool}=make(),x=scene(),p=tool.plan(x);
  assert.equal(p.state,'planned');assert.deepEqual(p.shots.map(q=>q.camera),['side','detail']);
  const failed=p.failures.find(x=>x.camera==='front'&&x.shot==='reveal');
  assert.equal(failed.reason,'proxy-occluded-or-tied');assert.equal(failed.frame,4);
  assert.equal(failed.visible,0);assert.ok(failed.projected>150);assert.equal(p.validation.sampledEveryIntegerFrame,true);
  x.motion.screen=x.motion.screen.map(v=>({...v,pos:[-2,-1.7,1.3]}));
  assert.equal(tool.plan(x).shots[0].camera,'front');
});

test('one continuous crop proof supports independent dense rendered camera projections between every frame',()=>{
  const {tool}=make(),z=scene(),p=tool.plan(z),q=tool.shot(p,'signature');
  assert.equal(q.formats.portrait.visibility.sampledFrames,27);
  assert.equal(q.formats.portrait.visibility.firstFrame,13);
  assert.ok(q.formats.portrait.cropKeys[0].rectUvNano[0]<q.formats.portrait.cropKeys.at(-1).rectUvNano[0]);
  assert.ok(q.formats.portrait.continuous.worst.marginDepthM>0);
  for(let i=0;i<271;i++){
    const frame=13+.1*i,f=tool.frame(p,frame,{format:'portrait'}),
      B=f.poses.signature,box=z.boxes.signature,
      c={pos:f.view.pos,...axesFromRotation(f.view.rotDeg)},v=Math.tan(f.view.fov*rad/2);
    const corners=obbCorners({pos:B.pos,...axesFromRotation(B.rotDeg)},box.min,box.max);
    for(const P of corners){
      const [x,y,z]=toLocal(c,P),[u0,v0]=f.view.opticalCenter,
        u=u0+x/(2*y*v*9/16),w=v0-z/(2*y*v);
      assert.ok(u>.06-1e-8&&u<.94+1e-8&&w>.06-1e-8&&w<.94+1e-8);
    }
  }
  const left=tool.frame(p,13,{format:'portrait',side:'left'}),right=tool.frame(p,13,{format:'portrait'});
  assert.equal(left.shot,'reveal');assert.equal(right.shot,'signature');assert.notDeepEqual(left.view.pos,right.view.pos);
});

test('fails an interior perspective-crop violation rather than treating endpoint-linear image boxes as exact',()=>{
  const {tool}=make(),x=scene(),s=-.145*2*Math.tan(24*rad)*16/9,
    start=[s*.8,.8,1.3],end=[-s*8,8,1.3];
  x.frames=24;x.motion={parcel:[{frame:0,pos:start},{frame:24,pos:end}]};
  x.boxes={parcel:{pos:start,min:[-.019,-.02,-.02],max:[.019,.02,.02]}};
  x.cameras={front:{pos:[0,0,1.3],target:[0,5,1.3],fov:48}};
  x.beats=[{id:'one',atFrame:0,roles:['parcel']}];
  x.formats.portrait={raster:[99,176],safe:[.2,.05,.8,.95],maxPanUVPerS:[3,3],minProjectedPx:1};
  x.formats.wide.minProjectedPx=1;
  const p=tool.plan(x);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'no-qualified-view');
  assert.equal(p.failures[0].reason,'continuous-crop-margin');
  assert.ok(p.failures[0].frame>0&&p.failures[0].frame<24&&p.failures[0].marginDepthM<0);
  assert.throws(()=>tool.handoff(p),/verified/);
});

test('action-line reversal and a wholly unavailable view fail closed without fake handoff',()=>{
  const {tool,s}=make(),x=scene();
  x.motion={};
  x.axis=['parcel','signature'];
  x.cameras={south:{pos:[0,-6,1.3],target:[0,0,1.3],fov:48},north:{pos:[1.5,6,1.5],target:[1.5,1.2,1.55],fov:38}};
  x.beats[0].avoidCameras=['north'];x.beats[1].avoidCameras=['south'];
  const p=tool.plan(x);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'no-continuous-editorial-route');
  assert.match(JSON.stringify(p.coverage),/axis reversal/);
  assert.equal(s.images.length,0);
  assert.throws(()=>tool.preview(p,{format:'wide'}),/verified/);
});

test('portable native turnover produces exact editable trims and cue positions but no invented media links',()=>{
  const {tool}=make(),p=tool.plan(scene()),h=tool.handoff(p),a=exportEditorialOtio(h.turnover);
  assert.equal(h.format,'auteur.camera-editorial/1');assert.match(h.packageKey,/^[a-f0-9]{64}$/);
  assert.equal(a.report.state,'draft');assert.equal(a.report.outputFrames,40);assert.equal(a.report.fps,24);
  assert.deepEqual(a.report.manifest.map(x=>[x.mode,x.sourceRange]),[['native',[0,13]],['native',[13,40]]]);
  assert.deepEqual(a.report.beats.map(x=>[x.id,x.atFrame,x.sourceFrame]),[['first_look',5,5],['brand_lock',22,22]]);
  const V=a.otio.tracks.children[0];assert.equal(V.kind,'Video');assert.deepEqual(V.children.map(x=>x.source_range.start_time.value),[0,13]);
  for(const k of V.children)assert.equal(k.media_references.DEFAULT_MEDIA.OTIO_SCHEMA,'MissingReference.1');
  assert.equal(a.report.mediaVerified,null);
  h.turnover.edit.segments[0].outputFrames=100;
  assert.equal(tool.handoff(p).turnover.edit.segments[0].outputFrames,13);
  assert.throws(()=>tool.shot({...p},'reveal'),/original verified/);
});

test('reports deliberate blocked preview cadence, refuses unsupported box motion data and never calls getters',()=>{
  const {tool}=make(),p=tool.plan(scene());
  const q=tool.preview(p,{format:'wide',previewFps:7});assert.equal(q.state,'blocked');
  assert.equal(q.reason,'preview-fps-must-divide-editorial-fps');
  const a=scene();let ran=false;
  Object.defineProperty(a.motion.screen[0],'pos',{get(){ran=true;return [0,0,0];}});
  assert.throws(()=>tool.plan(a),/own data/);assert.equal(ran,false);
  const c=scene();c.motion.signature.at(-1).frame=39;
  assert.throws(()=>tool.plan(c),/terminal key/);
});

test('actual animatic uses same authored camera/crop receipt and holds cut and cue frames off cadence',()=>{
  const {tool,s}=make(),p=tool.plan(scene());
  const q=tool.preview(p,{format:'portrait',previewFps:8}),a=decode(s.images[q.image-1].data);
  assert.equal(q.state,'proxy_rendered');assert.equal(q.visualConfirmed,null);assert.equal(q.packageKey,p.packageKey);
  for(const a of q.artifacts){assert.equal(a.proxyOnly,true);assert.equal(a.sha256,createHash('sha256').update(Buffer.from(s.images[a.image-1].data,'base64')).digest('hex'));}
  assert.equal(a.animated,true);assert.equal(a.w,107);assert.equal(a.h,197);
  assert.equal(q.samples[0].frame,0);assert.ok(q.samples.every(x=>Number.isInteger(x.frame)&&x.frame===x.renderedFrame));
  assert.deepEqual(q.samples.filter(x=>['cut','cue'].includes(x.marker)).map(x=>[x.frame,x.marker]),[[5,'cue'],[13,'cut'],[22,'cue']]);
  near(a.frames.reduce((t,f)=>t+f.delay,0),40/24,.00003);
  const which=q.samples.findIndex(x=>x.frame===13);
  const earlier=colourCount({...a.frames[which-1],w:a.w,h:a.h},'orange'),
    after=colourCount({...a.frames[which],w:a.w,h:a.h},'green');
  assert.ok(earlier.n>100&&after.n>100);
  assert.equal(decode(s.images[q.stripImage-1].data).animated,false);
});

test('fresh disconnected public MCP compiles the scene, verifies turnover, and renders two real timed deliverable proxies',{timeout:300000},async()=>{
  const id='auteur-camera-editorial-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const p=cameraEditorial.plan('+JSON.stringify(scene())+');'+
      ' const h=cameraEditorial.handoff(p);const t=turnover.inspect(h.turnover);'+
      ' const w=cameraEditorial.preview(p,{format:"wide",previewFps:8,strip:false});'+
      ' const v=cameraEditorial.preview(p,{format:"portrait",previewFps:8});'+
      ' return {key:h.packageKey,format:h.format,shots:h.shots.map(s=>s.camera),failure:p.failures.find(x=>x.camera==="front"&&x.shot==="reveal"),'+
      'turnover:{state:t.state,frames:t.outputFrames,cues:t.beats.map(x=>x.atFrame)},'+
      'wide:[w.state,w.image],portrait:[v.state,v.image,v.stripImage],markers:v.samples.filter(x=>x.marker==="cut"||x.marker==="cue").map(x=>[x.frame,x.marker]),visual:v.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.visual,null);assert.match(q.key,/^[a-f0-9]{64}$/);
    assert.equal(q.format,'auteur.camera-editorial/1');assert.deepEqual(q.shots,['side','detail']);
    assert.equal(q.failure.frame,4);assert.deepEqual(q.turnover,{state:'draft',frames:40,cues:[5,22]});
    assert.deepEqual(q.wide,['proxy_rendered',1]);assert.deepEqual(q.portrait,['proxy_rendered',2,3]);
    assert.deepEqual(q.markers,[[5,'cue'],[13,'cut'],[22,'cue']]);
    const images=r.content.filter(c=>c.type==='image').map(c=>decode(c.data));
    assert.equal(images.length,3);assert.equal(images[0].animated,true);assert.equal(images[1].animated,true);assert.equal(images[2].animated,false);
    assert.equal(images[0].w,200);assert.equal(images[1].w,107);
    for(const a of images)assert.ok(a.bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    for(const a of images.slice(0,2))near(a.frames.reduce((t,f)=>t+f.delay,0),40/24,3e-5);
  } finally {close();}
});
