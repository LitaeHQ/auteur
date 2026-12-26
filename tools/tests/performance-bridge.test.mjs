import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {install,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {preparePerformanceArtifacts} from '../export/export-performance-bridge.mjs';
const a=install({GtaError:Error,s:{images:[]}}),P=a.globals.performanceBridge;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const ax=(i,d)=>{const a=d*Math.PI/360,q=[0,0,0,Math.cos(a)];q[i]=Math.sin(a);return q;};
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestProof=({sha256,...m})=>assert.equal(performanceDigest(m),sha256);
function spec(){
  return {name:'Performance proxy',clock:{fps:'24/1',firstFrame:0,frames:13},
    take:{rig:{root:{parent:null},tip:{parent:'root',offset:[0,0,.4]}},
      frames:[{atS:0,root:[0,0,1]},{atS:.5,root:[.30,0,1],rotations:{root:ax(1,45)}}]},
    resample:'linear-slerp',proxy:{roles:{performer:{joint:'root',min:[-.1,-.1,-.25],max:[.1,.1,.25]},
      hand:{joint:'tip',min:[-.07,-.07,-.07],max:[.07,.07,.07],colour:'#bd6621'}},
      width:96,height:64,view:{pos:[1,-4,2],target:[0,0,1],fov:48}},
    bvh:{basis:{root:{aim:'tip',localUp:[1,0,0]}},ends:{tip:[0,0,.1]}}};
}
function bindSpec(){
  const sources={intro:{fps:24,frames:13},end:{fps:24,frames:13}};
  const shots=[{id:'intro',source:'intro',camera:'wide',atFrame:0,endFrame:6,roles:['performer']},
    {id:'end',source:'end',camera:'close',atFrame:6,endFrame:13,roles:['performer','hand']}];
  return {format:'auteur.camera-editorial/1',packageKey:'a'.repeat(64),clock:{fps:24,frames:13,sourceFrameZero:0},
    edit:{fps:24,sources,segments:shots.map(s=>({id:s.id,source:s.source,outputFrames:s.endFrame-s.atFrame,
      pins:[{at:0,frame:s.atFrame},{at:s.endFrame-s.atFrame,frame:s.endFrame}]}))},shots};
}
test('exact rational frames unwrap source motion and existing BVH reproduces every marker',()=>{
  const p=P.plan(spec());assert.equal(p.state,'planned');digestProof(p.package);
  assert.equal(p.package.bvh.state,'encoded');assert.equal(p.package.bvh.frames,13);assert.ok(p.package.bvh.maxPositionM<.00001);
  assert.deepEqual(p.package.bvh.unobservedLeafOrientation,['tip']);
  const x=P.frame(p,6,{joints:['tip']});
  assert.deepEqual(x.clock.presentation,{timeNumerator:6,timeDenominator:24});assert.equal(x.sampleKind,'authored-linear-slerp');
  near(x.joints.tip.position[0],.15+.4*Math.sin(Math.PI/8));
  assert.equal(x.runtimeContact,null);
});

test('default exact-key mode refuses implicit interpolation and hashed receipts resist mutation',()=>{
  const m=spec();delete m.resample;
  const f=P.plan(m);assert.equal(f.state,'blocked');assert.equal(f.reason,'missing-exact-source-frame');assert.equal(f.missingFrames.length,11);
  const p=P.plan(spec()),original=p.package.sha256;
  p.package.sha256='forged';p.package.clock.frames=100;
  const x=P.frame(p,3);x.clock.presentation.timeNumerator=777;
  assert.equal(P.frame(p,3).clock.presentation.timeNumerator,3);
  assert.equal(P.sheet(p,{frames:[1]}).packageSha256,original);
  assert.throws(()=>P.frame({...p},0),/original performance/);
});

test('all-frame guards find mid-pose contact drift; only explicit negative review may render',()=>{
  const m=spec(),L=.4*Math.cos(Math.PI/3),Y=.4*Math.sin(Math.PI/3);
  m.take.rig.tip.offset=[.4,0,0];
  m.take.frames=[{atS:0,root:[-L,-Y,1],rotations:{root:ax(2,60)}},{atS:.5,root:[-L,Y,1],rotations:{root:ax(2,-60)}}];
  m.guards=[{id:'hold',joint:'tip',target:[0,0,1],positionM:.025}];delete m.bvh;
  const p=P.plan(m);assert.equal(p.state,'blocked');assert.equal(p.reason,'protected-frame-witnesses-failed');
  assert.equal(P.frame(p,0).guards[0].passed,true);assert.equal(P.frame(p,12).guards[0].passed,true);
  const x=P.frame(p,6);assert.ok(x.guards[0].positionErrorM>.19);
  assert.throws(()=>P.sheet(p,{frames:[0,6,12]}),/reviewFailed/);
  const r=P.sheet(p,{frames:[0,6,12],reviewFailed:true});assert.equal(r.state,'failed-review');
  assert.match(r.sheetSha256,/^[a-f0-9]{64}$/);assert.equal(r.tiles[1].poseSha256,x.poseSha256);
  const b=preparePerformanceArtifacts(m,{reviewFailed:true});
  assert.equal(b.state,'failed-review');assert.deepEqual(b.manifest.files.map(x=>x.path),['failed-review.png']);
  assert.ok(b.manifest.reviewFrames.includes(6));assert.equal(b.manifest.exactFrameEvidence.length,0);
});

test('rational time and explicit nonzero editorial mapping reject nearest-frame substitution',()=>{
  const m=spec();delete m.bvh;m.clock={fps:'24000/1001',frames:12,firstFrame:100};m.take.frames[1].atS=.55;
  const p=P.plan(m),f=P.frame(p,111);
  assert.deepEqual(f.clock.editorial,{timeNumerator:111111,timeDenominator:24000});
  near(f.clock.sourceS,11011/24000);
  assert.equal(P.bind(p,bindSpec(),{performanceStartFrame:100}).reason,'clock-mismatch');
  const same=spec();same.clock.firstFrame=100;
  const s=P.plan(same);
  assert.equal(P.bind(s,bindSpec()).reason,'clock-mismatch');
  const b=P.bind(s,bindSpec(),{performanceStartFrame:100});
  assert.equal(b.state,'bound');digestProof(b.binding);
  assert.deepEqual(b.binding.shots[1].performanceSpan,[106,113]);assert.equal(b.binding.cameraProofInherited,false);
});

test('camera binding refuses foreign roles, time-warped edit pins and source clock mismatch',()=>{
  const p=P.plan(spec()),x=bindSpec();assert.equal(P.bind(p,x).state,'bound');
  x.shots[1].roles.push('unknown');assert.equal(P.bind(p,x).reason,'shot-span-source-or-role-mismatch');
  const y=bindSpec();y.edit.segments[0].pins[1].frame=7;assert.equal(P.bind(p,y).reason,'nonidentity-editorial-source-mapping');
  const z=bindSpec();z.edit.sources.end.frames=12;assert.equal(P.bind(p,z).reason,'source-clock-mismatch');
});

test('produces verified PNG bytes for exact frames and a review strip without creating any encoder',()=>{
  const m=spec(),b=preparePerformanceArtifacts(m,{cameraHandoff:bindSpec()});
  assert.equal(b.state,'authored-proxy-artifacts');digestProof(b.manifest);
  assert.equal(b.manifest.exactFrameEvidence.length,13);
  assert.deepEqual(b.manifest.exactFrameEvidence.map(f=>f.frame),Array.from({length:13},(_,i)=>i));
  for(const artifact of b.artifacts)assert.equal(sha(artifact.bytes),artifact.sha256);
  const frame=b.artifacts.find(x=>x.path==='frames/000006.png');
  assert.equal(frame.bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(frame.bytes.includes(Buffer.from('NOT GAME CAPTURE')));
  assert.equal(b.manifest.exactFrameEvidence[6].imageSha256,frame.sha256);
  assert.equal(b.manifest.files.find(f=>f.path==='performance.bvh').sha256,b.package.bvh.sha256);
  assert.match(b.artifacts.find(f=>f.path==='performance.bvh').bytes.toString(),/Frames: 13/);
  assert.equal(b.manifest.editorialBinding.cameraProofInherited,false);
});

test('named proxy tiles match independently decoded role pixels, including role-specific visibility',()=>{
  const local={images:[]},bridge=install({GtaError:Error,s:local}).globals.performanceBridge;
  const m=spec(),colours={hand:'#ecad32',performer:'#3c90eb'};
  for(const [role,colour] of Object.entries(colours))m.proxy.roles[role].colour=colour;
  const review=bridge.sheet(bridge.plan(m),{frames:[0,6,12]}),bytes=Buffer.from(local.images[0].data,'base64');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),chunks=[];
  assert.equal(sha(bytes),review.sheetSha256);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<bytes.length;){
    const n=bytes.readUInt32BE(i),end=i+n+8;
    assert.equal(crc32(bytes.subarray(i+4,end)),bytes.readUInt32BE(end));
    if(bytes.toString('ascii',i+4,i+8)==='IDAT')chunks.push(bytes.subarray(i+8,end));
    i=end+4;
  }
  const rgb=inflateSync(Buffer.concat(chunks)),row=width*3+1;
  assert.equal(rgb.length,height*row);
  assert.deepEqual(review.proxyEvidence.palette,Object.entries(colours));
  const ink=new Map();
  // Distinct blue/amber synthetic inks: even after neutral face shading,
  // their channels identify each role; never count a shared background.
  for(const [name,colour] of Object.entries(colours)){
    const c=[1,3,5].map(i=>parseInt(colour.slice(i,i+2),16));
    for(const factor of [.64,.76,.82,.88,1]){
      const n=c.map(x=>Math.round(x*factor)).join(',');assert.ok(!ink.has(n)||ink.get(n)===name);
      ink.set(n,name);
    }
  }
  for(const t of review.tiles){
    const [x0,y0]=t.xy, actual={hand:0,performer:0};
    assert.deepEqual(Object.keys(t.counts),['hand','performer']);
    for(let y=y0;y<y0+m.proxy.height;y++){
      assert.equal(rgb[y*row],0);
      for(let x=x0;x<x0+m.proxy.width;x++){
        const k=y*row+1+x*3,role=ink.get([rgb[k],rgb[k+1],rgb[k+2]].join(','));
        if(role)actual[role]++;
      }
    }
    for(const name of Object.keys(actual)){
      const [projected,visible,behind,tied]=t.counts[name];
      assert.equal(visible,actual[name]);assert.ok(visible>0);
      assert.equal(projected,visible+behind+tied);
    }
    assert.notEqual(actual.hand,actual.performer);
  }
});

test('frozen role geometry and refused BVH produce scoped diagnostics',()=>{
  const m=spec();m.take.rig.tip.offset=[0,0,0];
  const p=P.plan(m);assert.equal(p.state,'blocked');assert.equal(p.reason,'bvh-needs-nonzero-rest-marker-offsets');
  delete m.bvh;assert.equal(P.plan(m).state,'planned');
  m.take.frames[1].rotations.root=[0,1,0,0];
  assert.throws(()=>P.plan(m),/ambiguous 180 degree/);
  const q=spec();q.take.totalFrames=3;
  assert.throws(()=>P.plan(q),/join all keyed export pages/);
});

test('CLI writes a new indexed frame sequence and hash manifest, refuses overwriting',()=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-performance-bridge-test-'));
  try{
    const input=join(dir,'spec.json'),out=join(dir,'pkg'),handoff=join(dir,'camera.json');
    writeFileSync(input,JSON.stringify(spec()));writeFileSync(handoff,JSON.stringify(bindSpec()));
    const args=['tools/export/export-performance-bridge.mjs','--spec',input,'--out',out,'--camera-handoff',handoff];
    const r=spawnSync(process.execPath,args,{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
    const m=JSON.parse(readFileSync(join(out,'manifest.json'),'utf8'));
    for(const f of m.files)assert.equal(sha(readFileSync(join(out,f.path))),f.sha256);
    assert.ok(existsSync(join(out,'review.png')));
    const retry=spawnSync(process.execPath,args,{encoding:'utf8'});assert.equal(retry.status,1);
    assert.equal(JSON.parse(readFileSync(join(out,'manifest.json'),'utf8')).sha256,m.sha256);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('public MCP help and disconnected image-bearing exact-frame review does not issue game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-performance-bridge-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-performance-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?performance-bridge');
  try{
    const help=await call('help',{goal:'performanceBridge.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/performanceBridge\.plan/);
    const code='const p=performanceBridge.plan('+JSON.stringify(spec())+'); return {p,at:performanceBridge.frame(p,6,{joints:["tip"]}),sheet:performanceBridge.sheet(p,{frames:[0,6,12]})};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"state":\s*"proxy-reviewed"/);
    const image=out.content.find(c=>c.type==='image');
    assert.equal(image.mimeType,'image/png');assert.match(s,new RegExp(sha(Buffer.from(image.data,'base64'))));
  }finally{close();}
});

test('public PosePins → performance frames → actual CameraEditorial cuts in one capture-free workflow',{
  skip:!existsSync(new URL('../../mcp/lang/modules/camera_editorial.mjs',import.meta.url))||
    !existsSync(new URL('../../mcp/lang/modules/pose_pins.mjs',import.meta.url))
},async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-pose-camera-bridge-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-pose-camera-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?pose-camera');
  const fit={rig:{root:{parent:null,axes:[{axis:[0,1,0],minDeg:-45,maxDeg:45}]},tip:{parent:'root',offset:[0,0,.4]}},
    frames:[{atS:0,root:[0,0,1],pins:[{id:'aim',joint:'tip',position:[0,0,1.4],positionM:.002}]},
      {atS:.5,root:[.30,0,1],pins:[{id:'aim',joint:'tip',position:[.52,0,1+Math.sqrt(.16-.22**2)],positionM:.002}]}]};
  const r=spec();delete r.take;r.proxy.width=160;r.proxy.height=90;
  r.guards=[{id:'protected-hand',joint:'tip',track:[[0,[0,0,1.4]],[12,fit.frames[1].pins[0].position]],positionM:.045}];
  const camera={name:'Authored cut',fps:24,frames:13,
    boxes:{performer:{pos:[0,0,1],min:[-.13,-.1,-.27],max:[.13,.1,.27],colour:'#a77239'},
      hand:{pos:[.25,0,1.37],min:[-.1,-.1,-.1],max:[.1,.1,.1],colour:'#489e75'}},
    cameras:{wide:{pos:[0,-5,1.4],target:[0,0,1.25],fov:48},detail:{pos:[1,-3,1.6],target:[.32,0,1.36],fov:49}},
    beats:[{id:'intro',atFrame:0,roles:['performer'],height:.07,avoidCameras:['detail']},
      {id:'gesture',atFrame:6,roles:['hand'],height:.04,join:'cut',avoidCameras:['wide']}],formats:{standard:{raster:[160,90]}}};
  const code='const fit=posePins.rehearse('+JSON.stringify(fit)+'); const plan=performanceBridge.plan({...'+JSON.stringify(r)+',take:posePins.keys(fit)}); const cameras=cameraEditorial.plan('+JSON.stringify(camera)+'); if(cameras.state!=="planned")return {camera:cameras,performance:plan}; return {fit:fit.state,performance:plan.state,camera:cameras.state,bind:performanceBridge.editorialSheet(plan,cameras,{format:"standard",frames:[5,6,12]})};';
  try{
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"fit":\s*"planned"/);assert.match(s,/"camera":\s*"planned"/);assert.match(s,/"performance":\s*"planned"/);
    assert.match(s,/"frame":\s*5,\s*"source":\s*"intro"/);assert.match(s,/"frame":\s*6,\s*"source":\s*"gesture"/);
    assert.match(s,/"cameraProofInherited":\s*false/);
    const img=out.content.find(c=>c.type==='image');
    assert.equal(img.mimeType,'image/png');assert.match(s,new RegExp(sha(Buffer.from(img.data,'base64'))));
  }finally{close();}
});
