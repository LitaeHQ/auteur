import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {install} from '../../mcp/lang/modules/stage_matchmove.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {encodeCameraTrack} from '../export/export-stage-matchmove.mjs';
import {cameraFixture} from './stage-matchmove-fixture.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.stageMatchmove};};
const sha=b=>createHash('sha256').update(b).digest('hex');
function PNG(b){
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];
  assert.equal(b.readUInt8(25),6);
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),e=i+8+n,k=b.toString('ascii',i+4,i+8);
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(k==='IDAT')parts.push(b.subarray(i+8,e));
    i=e+4;
  }
  const inbuf=inflateSync(Buffer.concat(parts)),out=Buffer.alloc(w*h*4);
  for(let y=0;y<h;y++){const start=y*(w*4+1);assert.equal(inbuf[start],0);inbuf.copy(out,w*4*y,start+1,start+w*4+1);}
  return out;
}
function glb(b){
  assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  const a=b.readUInt32LE(12);assert.equal(b.toString('ascii',16,20),'JSON');
  const json=JSON.parse(b.toString('utf8',20,20+a)),off=20+a;
  assert.equal(b.toString('ascii',off+4,off+8),'BIN\0');assert.equal(b.readUInt32LE(off)+off+8,b.length);
  const bin=b.subarray(off+8),read=i=>{
    const a=json.accessors[i],v=json.bufferViews[a.bufferView],n={SCALAR:1,VEC3:3,VEC4:4}[a.type];
    assert.equal(a.componentType,5126);assert.equal(v.byteLength,n*4*a.count);
    return Array.from({length:a.count},(_,k)=>Array.from({length:n},(_,j)=>bin.readFloatLE(v.byteOffset+4*(k*n+j))));
  };
  return {json,read};
}
function project(a,T,Q,focal,w,h){
  // Independent glTF transform: quaternion converted to matrix basis, then
  // multiply world-to-local with the transpose rather than using the solver.
  let [x,y,z,t]=Q;const length=Math.hypot(x,y,z,t);x/=length;y/=length;z/=length;t/=length;
  const col0=[1-2*(y*y+z*z),2*(x*y+t*z),2*(x*z-t*y)],
    col1=[2*(x*y-t*z),1-2*(x*x+z*z),2*(y*z+t*x)],
    col2=[2*(x*z+t*y),2*(y*z-t*x),1-2*(x*x+y*y)],
    d=[a[0]-T[0],a[2]-T[1],-a[1]-T[2]],project=c=>c.reduce((n,x,k)=>n+x*d[k],0),Z=-project(col2);
  return [w/2+focal*project(col0)/Z,h/2-focal*project(col1)/Z];
}
function center(rgb,c,w,h){
  let x=0,y=0,n=0;
  for(let i=0;i<w*h;i++)if(rgb[i*3]===c[0]&&rgb[i*3+1]===c[1]&&rgb[i*3+2]===c[2]){
    x+=(i%w)+.5;y+=Math.floor(i/w)+.5;n++;
  }
  assert.ok(n>=5);return [x/n,y/n];
}
test('real sampled bytes drive all native fits; independent witnesses audit three-dimensional moving cameras',()=>{
  const {tool}=make(),x=cameraFixture(),p=tool.plan(x.spec);
  assert.equal(p.state,'checked');assert.deepEqual(p.clock,{num:24000,den:1001,firstFrame:235,exclusiveEnd:240});
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  assert.ok(p.frames.every(y=>y.witnessPx<.17&&y.fitPx<.15));
  const h=tool.handoff(p);assert.equal(h.state,'verified');assert.deepEqual(h.pins[0].gltfTranslation,[.18,.25,-7.2]);
  assert.equal(h.keys.length,5);assert.deepEqual(h.keys.map(x=>x.sourceFrame),[235,236,237,238,239]);
  for(let i=0;i<h.keys.length;i++){
    const [X,Z,Y]=h.keys[i].translation,actual=x.native[i].cam.origin;
    assert.ok(Math.hypot(X-actual[0],-Y-actual[1],Z-actual[2])<.035);
    assert.equal(h.keys[i].sourceSha256,sha(x.native[i].png));
  }
  assert.equal(tool.plan({...x.spec,expectedKey:p.trackKey}).trackKey,p.trackKey);
  const unknown=tool.plan({...x.spec,expectedKey:'a'.repeat(64)});assert.equal(unknown.reason,'track_key_mismatch');
  assert.throws(()=>tool.handoff({...p}),/same-script/);
});
test('camera receipt independently snapshots its clock, viewport and nested diagnostic data',()=>{
  const {tool}=make(),{spec}=cameraFixture(),p=tool.plan(spec),h=tool.handoff(p);
  assert.equal(h.state,'verified');assert.notEqual(h.clock,p.clock);assert.notEqual(h.viewport,p.viewport);
  const a=tool.frame(p,237,{attach:false}),b=tool.frame(p,237,{attach:false});
  assert.deepEqual(a,b);assert.notEqual(a.statuses,b.statuses);assert.notEqual(a.rows[0].observed,b.rows[0].observed);
  assert.notEqual(a.rows[0].predicted,b.rows[0].predicted);assert.notEqual(a.motion,b.motion);
  assert.notEqual(p.frames[2].motion,a.motion);
  assert.equal(tool.plan({...spec,expectedKey:h.trackKey}).state,'checked');
});

test('withheld-only changed picture does not alter a single fitted prediction and blocks the complete handoff',()=>{
  const {tool,s}=make(),x=cameraFixture(),bad=cameraFixture('displaced'),p=tool.plan(x.spec),q=tool.plan(bad.spec),
    a=tool.frame(p,237,{attach:false}),b=tool.frame(q,237);
  assert.deepEqual(q.failedFrames,[237]);assert.equal(b.reason,'independent_witness_reprojection');
  assert.deepEqual(a.fit,b.fit);assert.deepEqual(a.guard,b.guard);assert.equal(b.witness.worstId,'m11');
  assert.ok(b.witness.worstPx>6.1);
  assert.deepEqual(a.rows.map(v=>v.predicted),b.rows.map(v=>v.predicted));
  assert.equal(tool.handoff(q).reason,'all_native_frames_must_pass');
  const source=PNG(Buffer.from(s.images[0].data,'base64')),overlay=PNG(Buffer.from(s.images[1].data,'base64'));
  for(let i=0;i<source.length/4;i++)assert.deepEqual(source.subarray(4*i,4*i+3),bad.native[2].rgb.subarray(3*i,3*i+3));
  assert.ok([...overlay.keys()].some(i=>i%4===0&&overlay[i]===249&&overlay[i+1]===38&&overlay[i+2]===172));
});
test('duplicated, absent, or physically separated native evidence cannot produce a usable track',()=>{
  const {tool}=make();
  for(const mode of ['missing','duplicate','jump']){
    const b=cameraFixture(mode),p=tool.plan(b.spec);
    assert.equal(p.state,'blocked');assert.deepEqual(p.failedFrames,[237]);
    const q=tool.frame(p,237,{attach:false});
    if(mode==='jump'){
      assert.equal(q.reason,'discontinuous_native_camera');
      assert.ok(q.motion.speedMps>15&&q.witness.worstPx<.15);
    }else{
      assert.equal(q.reason,'witness_marker_missing_or_unprojectable');
      assert.equal(q.failedIds[0],'m11');
      assert.equal(q.statuses.m11.reason,mode==='missing'?'wrong-pixel-count':'multiple-or-fragmented-markers');
    }
    assert.equal(tool.handoff(p).state,'blocked');
  }
  const x=cameraFixture().spec;
  const d=structuredClone(x);d.frames[1].png=d.frames[0].png;
  assert.throws(()=>tool.plan(d),/identical decoded/);
  const old=structuredClone(x);old.frames.splice(1,1);
  assert.throws(()=>tool.plan(old),/every contiguous/);
  const malformed=structuredClone(x);malformed.markers[1].rgb=malformed.markers[0].rgb;
  assert.throws(()=>tool.plan(malformed),/overlapping marker/);
});
test('actual binary GLB decodes to editable fixed-lens translation and unit rotations, reprojects source RGB witnesses',()=>{
  const {tool}=make(),x=cameraFixture(),p=tool.plan(x.spec),h=tool.handoff(p),g=glb(encodeCameraTrack(h));
  const [w,H]=x.spec.imageSize,F=H/(2*Math.tan(g.json.cameras[0].perspective.yfov/2)),t=g.read(0).flat(),xyz=g.read(1),rot=g.read(2);
  assert.deepEqual(g.json.animations[0].channels.map(y=>y.target.path),['translation','rotation']);
  assert.deepEqual(g.json.animations[0].extras.clock,p.clock);
  assert.deepEqual(g.json.animations[0].extras.nativeFrameSourceSha256,h.keys.map(a=>a.sourceSha256));
  assert.equal(g.json.cameras[0].perspective.aspectRatio,w/H);
  for(let i=0;i<t.length;i++){
    assert.ok(Math.abs(t[i]-i*1001/24000)<1e-8);
    assert.ok(Math.abs(Math.hypot(...rot[i])-1)<1e-7);
    for(const a of x.spec.markers.filter(k=>k.role==='witness')){
      const P=project(a.world,xyz[i],rot[i],F,w,H),P0=center(x.native[i].rgb,a.rgb,w,H);
      assert.ok(Math.hypot(P[0]-P0[0],P[1]-P0[1])<.17);
    }
    for(const pin of x.spec.pins){
      const P=project(pin.world,xyz[i],rot[i],F,w,H),P0=x.native[i].pins[pin.id];
      assert.ok(Math.hypot(P[0]-P0[0],P[1]-P0[1])<.22);
    }
  }
});
test('explicit offline marker matchmove leads to camera track tools; no live-macro reinterpretation',()=>{
  const goal='Use these supplied native stage marker PNGs and surveyed XYZ to solve an editable camera matchmove track.';
  assert.deepEqual(productionClauses(goal).flatMap(x=>x.specs.map(r=>r.use)),['stageMatchmove.plan']);
  assert.equal(productionClauses(goal.replace('track.','track and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP yields true photo diagnostics and a blocked handoff, zero game/native calls',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-stage-matchmove-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'displaced']){
      const x=cameraFixture(mode);
      const code='const p=stageMatchmove.plan('+JSON.stringify(x.spec)+');const f=stageMatchmove.frame(p,237);const h=stageMatchmove.handoff(p);return [p.state,f.reason,h.state,p.trackKey];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*independent_witness_reprojection[\s\S]*blocked/:/checked[\s\S]*verified/);
      const imgs=r.content.filter(c=>c.type==='image');assert.equal(imgs.length,2);
      const source=PNG(Buffer.from(imgs[0].data,'base64'));
      assert.deepEqual(source.subarray(4*(100*288+124),4*(100*288+124)+3),x.native[2].rgb.subarray(3*(100*288+124),3*(100*288+124)+3));
    }
  }finally{close();}
});
function disk(root,mode=null){
  const x=cameraFixture(mode),a=join(root,mode??'pass');
  mkdirSync(a);
  for(const [i,z] of x.spec.frames.entries()){
    const n='native-'+z.sourceFrame+'.png';
    writeFileSync(join(a,n),x.native[i].png);z.pngFile=n;delete z.png;
  }
  const spec=join(a,'inputs.json');writeFileSync(spec,JSON.stringify(x.spec));
  return {spec,a,x};
}
test('editable local export is recomputed from originals and retains diagnostic-only failure without replacing any output',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-stage-matchmove-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/export/export-stage-matchmove.mjs','--spec',spec,'--out',out,'--frame','237'],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.spec,out);
    assert.equal(r.status,0,r.stderr);
    const report=JSON.parse(readFileSync(join(out,'report.json'),'utf8')),asset=readFileSync(join(out,'matchmove.glb'));
    assert.equal(report.state,'delivered');assert.equal(report.artifacts['matchmove.glb'].sha256,sha(asset));
    assert.equal(glb(asset).read(0).length,5);
    assert.equal(invoke(good.spec,out).status,2);
    const bad=disk(home,'displaced'),bin=join(home,'diagnostic'),n=invoke(bad.spec,bin);
    assert.equal(n.status,1,n.stderr);
    const reason=JSON.parse(readFileSync(join(bin,'report.json'),'utf8'));
    assert.equal(reason.selectedFrame.reason,'independent_witness_reprojection');
    assert.equal(existsSync(join(bin,'matchmove.glb')),false);
    assert.equal(existsSync(join(bin,'marker-review.png')),true);
    good.x.spec.frames[0].pngFile='../pass/native-235.png';writeFileSync(good.spec,JSON.stringify(good.x.spec));
    assert.equal(invoke(good.spec,join(home,'should-not-create')).status,2);
    assert.equal(existsSync(join(home,'should-not-create')),false);
  }finally{rmSync(home,{force:true,recursive:true});}
});
