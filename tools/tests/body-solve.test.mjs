import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/body_solve.mjs';

const tool=install({GtaError:Error});
const sha=x=>createHash('sha256').update(x).digest('hex');
const [W,H,N]=[280,224,6],first=1351;
const clock={num:30000,den:1001,firstFrame:first,frames:N};
const views=[{id:'east',role:'fit',pos:[-1.85,.18,.2],rotDeg:[0,0,0],fov:48},
  {id:'west',role:'fit',pos:[1.73,-.28,.47],rotDeg:[0,0,0],fov:49},
  {id:'loft',role:'withheld',pos:[.15,-2.05,1.31],rotDeg:[0,0,0],fov:45}];
const controls=[{id:'grid1',rgb:[236,60,31],world:[-2.7,8.5,1.7]},{id:'grid2',rgb:[22,223,231],world:[2.15,9.3,-1.7]}];
const markers=[{id:'nose',role:'fit',localM:[-.71,0,.03],rgb:[240,55,176]},
  {id:'seat',role:'fit',localM:[.62,.03,.17],rgb:[25,222,70]},
  {id:'pivot',role:'fit',localM:[.04,.18,-.78],rgb:[62,80,240]},
  {id:'rear',role:'withheld',localM:[.17,.75,.53],rgb:[234,220,35]}];
const gates={fitErrorM:.025,witnessErrorM:.035,minAltitudeM:.12,maxStepM:.4,maxStepDeg:35};
const tracks=['basis','witness'];
const map=([x,y,z])=>[x,z,-y],unmap=([x,y,z])=>[x,-z,y];
const d=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
const add=(a,b)=>a.map((v,j)=>v+b[j]),sub=(a,b)=>a.map((v,j)=>v-b[j]),dot=(a,b)=>a.reduce((r,v,j)=>r+v*b[j],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
function pose(i,[x,y,z]){
  const a=.41+i*.09,b=-.2+i*.075,c=.7+i*.16;
  const r=[Math.cos(b)*x+Math.sin(b)*z,y,-Math.sin(b)*x+Math.cos(b)*z];
  const s=[r[0],Math.cos(a)*r[1]-Math.sin(a)*r[2],Math.sin(a)*r[1]+Math.cos(a)*r[2]];
  return [Math.cos(c)*s[0]-Math.sin(c)*s[1]+.1+.08*i,Math.sin(c)*s[0]+Math.cos(c)*s[1]+7.2+.04*i,s[2]+.25+.2*Math.sin(i*.65)];
}
function chunk(t,b){const q=Buffer.alloc(b.length+12);q.writeUInt32BE(b.length);q.write(t,4,'ascii');b.copy(q,8);
  q.writeUInt32BE(crc32(q.subarray(4,-4)),q.length-4);return q;}
function png(i,v,variant){
  const scene=[...controls,...markers.map(m=>({...m,world:pose(i,m.localM)}))];
  if(i===2&&variant==='flex')scene.at(-1).world[0]+=.23;
  if(i===2&&variant==='mirror'){
    const [a,b,c,e]=markers.map(m=>m.localM),n=cross(sub(b,a),sub(c,a)),t=2*dot(n,sub(e,a))/dot(n,n);
    scene.at(-1).world=pose(i,e.map((x,j)=>x-t*n[j]));
  }
  const points=scene.map(m=>{const f=H/(2*Math.tan(v.fov*Math.PI/360)),d=m.world.map((x,j)=>x-v.pos[j]);
    return {...m,xy:[W/2+f*d[0]/d[1],H/2-f*d[2]/d[1]]};});
  const data=Buffer.alloc((3*W+1)*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const m=points.find(p=>(p.xy[0]-x-.5)**2+(p.xy[1]-y-.5)**2<=3.35**2);
    data.set(m?.rgb??[14+x%9+ +(variant==='foreign'&&x===15&&y===36),23+y%9,41+(x+i)%8],y*(3*W+1)+3*x+1);
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(W);header.writeUInt32BE(H,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(data)),chunk('IEND',Buffer.alloc(0))]);
}
function oldSpec(title,selected,frames){return {format:'auteur.motion-witness/1',title,imageSize:[W,H],rate:[clock.num,clock.den],views,controls,
  targets:selected.map(({id,rgb})=>({id,rgb})),frames,gates:{fixedErrorPx:1.4,fitErrorPx:1.15,withheldErrorPx:1.5,minBaselineM:.3,minAngleDeg:3,maxMPerPx:.13}};}
function pathOnly(){
  return {format:'auteur.body-solve/1',title:'Camera cart witness turnover',clock,
    sources:tracks.map((id,i)=>({id,spec:id+'.json',specSha256:String(i+1).repeat(64),folder:id,receiptSha256:String(9-i).repeat(64)})),
    bodies:[{id:'Dolly',markers:markers.map(({id,role,localM})=>({id,role,localM})),gates}]};
}
function run(tool,root,spec,mode,name){
  const dest=join(root,name),p=spawnSync(process.execPath,['tools/export/export-'+tool+'.mjs','--spec',join(root,spec),mode,dest],
    {encoding:'utf8',timeout:300000,maxBuffer:40<<20,windowsHide:true});
  if(p.error)throw p.error;return {...p,dest};
}
function accept(p){
  let x;try{x=JSON.parse(p.stdout);}catch{}
  assert.equal(p.status,0,p.stderr+JSON.stringify(x?.failures?.slice(0,14)??p.stdout.slice(0,1300)));return x;
}
function make(t,variant){
  const root=mkdtempSync(join(tmpdir(),'auteur-rigid-solve-test-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'plates'));
  function plates(kind){
    return Array.from({length:N},(_,i)=>({frame:first+i,images:Object.fromEntries(views.map(v=>{
      const b=png(i,v,kind),file='plates/'+kind+'-'+v.id+'-'+i+'.png';writeFileSync(join(root,file),b);return [v.id,{file,sha256:sha(b)}];
    }))}));
  }
  const common=plates(variant==='foreign'?'unchanged':variant),q=pathOnly();
  for(const [j,s] of q.sources.entries()){
    const data=oldSpec('Calibrated source '+s.id,j?markers.slice(3):markers.slice(0,3),j&&variant==='foreign'?plates('foreign'):common),
      body=Buffer.from(JSON.stringify(data));
    writeFileSync(join(root,s.spec),body);s.specSha256=sha(body);
    const out=run('motion-witness',root,s.spec,'--out',s.folder);
    accept(out);s.receiptSha256=sha(readFileSync(join(out.dest,'world-track.json')));
  }
  writeFileSync(join(root,'rig.json'),JSON.stringify(q));return {root,q};
}
function gltf(p){
  const b=readFileSync(p),end=b.readUInt32LE(12)+20,raw=b.subarray(end+8),g=JSON.parse(b.toString('utf8',20,end));
  function accessor(i){const A=g.accessors[i],V=g.bufferViews[A.bufferView];return Array.from({length:V.byteLength/4},(_,j)=>raw.readFloatLE(V.byteOffset+4*j));}
  return {b,g,accessor};
}
function applyQuaternion(x,y,z,w,v){
  const s=x*x+y*y+z*z+w*w;
  const a=(v[0]*(w*w+x*x-y*y-z*z)+v[1]*2*(x*y-z*w)+v[2]*2*(x*z+y*w))/s,
    b=(v[0]*2*(x*y+z*w)+v[1]*(w*w-x*x+y*y-z*z)+v[2]*2*(y*z-x*w))/s,
    c=(v[0]*2*(x*z-y*w)+v[1]*2*(y*z+x*w)+v[2]*(w*w-x*x-y*y+z*z))/s;
  return [a,b,c];
}
test('inert body custody plan requires an independent off-plane witness and exact native contract',()=>{
  const q=pathOnly(),p=tool.globals.bodySolve.plan(q);assert.deepEqual(p.clock,clock);assert.equal(p.verified,null);assert.equal(p.filesRead,false);
  assert.match(tool.globals.bodySolve.schema().thresholds,/off-plane/);
  const a=structuredClone(q);a.bodies[0].markers.at(-1).localM=a.bodies[0].markers[1].localM;
  assert.throws(()=>tool.globals.bodySolve.plan(a),/distinct/);
  const b=structuredClone(q);b.bodies[0].markers.at(-1).role='fit';
  assert.throws(()=>tool.globals.bodySolve.plan(b),/withheld/);
  const c=structuredClone(q);
  const v=c.bodies[0].markers;c.bodies[0].markers.at(-1).localM=v[0].localM.map((x,j)=>(x+v[1].localM[j]+v[2].localM[j])/3);
  assert.throws(()=>tool.globals.bodySolve.plan(c),/out of its plane/);
  const d=structuredClone(q);d.sources[1].receiptSha256=d.sources[0].receiptSha256;
  assert.throws(()=>tool.globals.bodySolve.plan(d),/independently pinned/);
});
test('replays actual accepted separate camera tracks and recovers editable native rigid pose + off-plane child marks',{timeout:300000},t=>{
  const {root}=make(t,'ok'),out=run('body-solve',root,'rig.json','--out','turnover'),r=accept(out);
  assert.equal(r.state,'verified-sampled-rigid-poses');assert.deepEqual(r.clock,clock);assert.equal(r.observation.gameVerified,null);
  assert.equal(r.observation.sameNativePictureBytes,true);assert.ok(r.bodies[0].frames.every(k=>k.chirality.pass&&k.marks.every(m=>m.pass)));
  const {b,g,accessor}=gltf(join(out.dest,'rig.glb'));assert.equal(sha(b),r.editable.sha256);
  const a=g.animations[0],keys=accessor(a.samplers[0].input),pos=accessor(a.samplers[0].output),rot=accessor(a.samplers[1].output);
  assert.deepEqual(a.samplers.map(s=>s.interpolation),['STEP','STEP']);
  assert.deepEqual(a.channels.map(s=>s.target.path),['translation','rotation']);
  assert.deepEqual(g.nodes[0].children,[1,2,3,4]);assert.equal(g.nodes[4].extras.role,'withheld');
  for(let i=0;i<N;i++){
    assert.equal(keys[i],Math.fround(i*clock.den/clock.num));
    for(const [j,m] of markers.entries()){
      const x=applyQuaternion(...rot.slice(4*i,4*i+4),g.nodes[j+1].translation),w=unmap(add(pos.slice(3*i,3*i+3),x));
      assert.ok(d(w,pose(i,m.localM))<.035,[i,m.id,w,pose(i,m.localM)].join(' '));
      assert.ok(d(g.nodes[j+1].translation,map(m.localM))<1e-6);
    }
    assert.ok(d(unmap(pos.slice(3*i,3*i+3)),pose(i,[0,0,0]))<.027);
  }
  assert.deepEqual(accept(run('body-solve',root,'rig.json','--verify','turnover')),r);
  const input=join(out.dest,'rig.glb'),corrupt=Buffer.from(b);corrupt[corrupt.length-1]^=1;writeFileSync(input,corrupt);
  assert.match(run('body-solve',root,'rig.json','--verify','turnover').stderr,/independently replayed rig/);
  const upstream=join(root,'basis','motion.glb'),parent=readFileSync(upstream);parent[parent.length-1]^=1;writeFileSync(upstream,parent);
  const e=run('body-solve',root,'rig.json','--out','no-rig');assert.equal(e.status,1);assert.match(e.stderr,/original motion artifacts differ/);
  assert.ok(!existsSync(e.dest));
});
test('real underlying footage remains individually valid, but flex, reflected off-plane mark and wrong-frame bytes are consequential refusals',{timeout:300000},t=>{
  for(const kind of ['flex','mirror','foreign']){
    const {root}=make(t,kind),out=run('body-solve',root,'rig.json','--out','refusal');
    assert.equal(out.status,2,kind+' '+out.stderr+out.stdout.slice(0,1300));assert.ok(!existsSync(out.dest));
    const r=JSON.parse(out.stdout);assert.equal(r.editable,null);
    if(kind==='foreign')assert.ok(r.failures.some(f=>f.reason==='source_batches_do_not_witness_identical_frames_and_fixed_calibration'));
    else{
      assert.ok(r.failures.some(f=>f.reason===(kind==='flex'?'withheld_body_marker_disagrees':'withheld_rigid_chirality_disagrees')&&f.frame===first+2));
      assert.ok(!r.failures.some(f=>f.reason==='rigid_fit_disagrees'));
    }
  }
});
test('fresh disconnected public MCP discovers rigid proxy turnover, asks for exact receipts and does not query runtime',{timeout:300000},async t=>{
  const n='offline-rigid-body-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='From the existing measured marker tracks, solve a rigid body and turn it over as an editable Blender proxy.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/bodySolve\.plan/);
  const a=await call('help',{scope:'supplied',goal,sources:['pinned-motion-batches']});
  assert.equal(a._meta.requests,0);const v=JSON.parse(a.content[0].text);assert.equal(v.stages[0].route.method,'bodySolve.plan');
  assert.deepEqual(v.stages[0].route.missing,['rigid-marker-constellation']);assert.equal(v.filesRead,false);
  const p=await call('run',{code:'return bodySolve.plan('+JSON.stringify(pathOnly())+');'});
  assert.equal(p._meta.requests,0);assert.ok(!p.isError,p.content[0].text);assert.match(p.content[0].text,/"filesRead":\s*false/);
});
