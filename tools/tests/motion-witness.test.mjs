import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/motion_witness.mjs';

const tool=install({GtaError:Error});
const sha=x=>createHash('sha256').update(x).digest('hex');
const [W,H,N]=[164,152,6],first=27;
function spec(){
  const views=[{id:'east',role:'fit',pos:[-1.6,.2,.3],rotDeg:[0,0,0],fov:66},
    {id:'west',role:'fit',pos:[1.4,-.1,.4],rotDeg:[0,0,0],fov:62},
    {id:'loft',role:'withheld',pos:[.2,-1.7,1.3],rotDeg:[0,0,0],fov:70}];
  return {format:'auteur.motion-witness/1',title:'Lift card from fixed source plates',imageSize:[W,H],rate:[24000,1001],views,
    controls:[{id:'fixed1',rgb:[236,60,31],world:[-2.0,7.5,-1.2]},{id:'fixed2',rgb:[22,223,231],world:[1.9,8,1.85]}],
    targets:[{id:'slider',rgb:[241,59,174],minTravelM:1,maxStepM:.4}],
    frames:Array.from({length:N},(_,i)=>({frame:first+i,images:Object.fromEntries(views.map(v=>[v.id,{file:v.id+'-'+i+'.png',sha256:'a'.repeat(64)}]))}))};
}
function at(i){return [-.62+i*.268,6.7+.17*Math.sin(i*.4),.54+.05*i];}
function chunk(t,b){
 const q=Buffer.alloc(b.length+12);q.writeUInt32BE(b.length);q.write(t,4,'ascii');b.copy(q,8);
 q.writeUInt32BE(crc32(q.subarray(4,-4)),q.length-4);return q;
}
function png(cfg,i,v,bad=false){
  const marks=[...cfg.controls,{...cfg.targets[0],world:at(i)}].map(m=>{
    const f=H/(2*Math.tan(v.fov*Math.PI/360)),d=m.world.map((x,j)=>x-v.pos[j]);
    return {...m,xy:[W/2+f*d[0]/d[1],H/2-f*d[2]/d[1]]};
  });
  if(bad)marks.at(-1).xy[0]+=7;
  const samples=Buffer.alloc((W*3+1)*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const m=marks.find(z=>(z.xy[0]-x-.5)**2+(z.xy[1]-y-.5)**2<=3.35**2);
    samples.set(m?.rgb??[14+x%9,23+y%9,41+(x+i)%8],y*(W*3+1)+3*x+1);
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(W);header.writeUInt32BE(H,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(samples)),chunk('IEND',Buffer.alloc(0))]);
}
function writeInputs(d,q){
  for(const [i,f] of q.frames.entries())for(const view of q.views){
    const src=f.images[view.id],b=png(q,i,view);
    writeFileSync(join(d,src.file),b);src.sha256=sha(b);
  }
}
function cli(d,x,mode,name){
  const p=join(d,'inputs.json'),path=join(d,name);writeFileSync(p,JSON.stringify(x));
  const r=spawnSync(process.execPath,['tools/export/export-motion-witness.mjs','--spec',p,mode,path],
    {encoding:'utf8',timeout:300000,maxBuffer:40<<20,windowsHide:true});
  if(r.error)throw r.error;return {r,path};
}
function ok(r){assert.equal(r.status,0,r.stderr+r.stdout.slice(0,1200));return r.stdout;}
test('motion witness input is inert, immutable, bounded, and requires genuinely separate calibration/holdout',()=>{
  const x=spec(),q=tool.globals.motionWitness.plan(x);assert.equal(q.state,'planned');assert.equal(q.filesRead,false);assert.equal(q.acquisitionSyncVerified,null);
  assert.deepEqual(q.clock,{num:24000,den:1001,firstFrame:first,frames:N});q.clock.firstFrame=1;x.views[0].pos[0]=0;
  assert.equal(tool.local(q).r.clock.firstFrame,first);assert.equal(tool.local(q).cfg.views[0].pos[0],-1.6);
  const a=spec();a.views[2].pos=a.views[0].pos;
  assert.throws(()=>tool.globals.motionWitness.plan(a),/independent view/);
  const b=spec();b.views[2].role='fit';assert.throws(()=>tool.globals.motionWitness.plan(b),/withheld camera/);
  const c=spec();c.frames[1].frame++;assert.throws(()=>tool.globals.motionWitness.plan(c),/contiguous/);
});
test('real opaque calibrated source frames produce exact native GLB samples and a withheld-only contradiction blocks all export',{timeout:300000},t=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-motion-witness-test-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const q=spec();writeInputs(d,q);
  const a=cli(d,q,'--out','glb'),r=JSON.parse(ok(a.r));assert.equal(r.state,'verified-sampled-motion');assert.equal(r.gameVerified,null);
  assert.deepEqual(r.clock,{num:24000,den:1001,firstFrame:first,frames:N});
  assert.ok(r.frames.every(t=>t.fixed.every(f=>f.pass)&&t.measured[0].fitViews.join(',')==='east,west'));
  const b=readFileSync(join(a.path,'motion.glb')),end=b.readUInt32LE(12)+20,raw=b.subarray(end+8),
    g=JSON.parse(b.toString('utf8',20,end));assert.equal(sha(b),r.editable.sha256);
  const channel=g.animations[0].samplers[0];assert.equal(channel.interpolation,'STEP');
  function get(i){const A=g.accessors[i],V=g.bufferViews[A.bufferView];return Array.from({length:V.byteLength/4},(_,j)=>raw.readFloatLE(V.byteOffset+4*j));}
  const keys=get(channel.output),clock=get(channel.input);
  for(let i=0;i<N;i++){
    const [x,y,z]=keys.slice(i*3,i*3+3),actual=[x,-z,y];assert.equal(clock[i],Math.fround(i*1001/24000));
    assert.deepEqual(actual,r.nativeKeys.slider[i].world);
    assert.ok(Math.hypot(...at(i).map((w,j)=>w-actual[j]))<.045);
  }
  assert.deepEqual(JSON.parse(ok(cli(d,q,'--verify','glb').r)),r);
  const changed=png(q,3,q.views[2],true),bad=structuredClone(q);
  writeFileSync(join(d,'misaligned.png'),changed);bad.frames[3].images.loft={file:'misaligned.png',sha256:sha(changed)};
  const fail=cli(d,bad,'--out','refused');assert.equal(fail.r.status,2,fail.r.stderr+fail.r.stdout.slice(0,1200));assert.ok(!existsSync(fail.path));
  const g2=JSON.parse(fail.r.stdout),f=g2.frames[3];assert.ok(f.fixed.every(x=>x.pass));assert.equal(g2.editable,null);
  assert.ok(f.measured[0].reprojection.filter(x=>x.role==='fit').every(x=>x.pass));
  assert.ok(g2.failures.some(x=>x.frame===first+3&&x.why==='withheld-camera-disagrees'));
  const stale=structuredClone(q);stale.frames[1].images.east.sha256='b'.repeat(64);
  const s=cli(d,stale,'--out','stale');assert.equal(s.r.status,1);assert.match(s.r.stderr,/pinned PNG digest differs/);assert.ok(!existsSync(s.path));
});
test('actual public disconnected source discovery offers pinned fixed-camera track without opening any media',{timeout:300000},async t=>{
  const n='offline-motion-witness-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='Use our supplied native PNGs from fixed calibrated views to triangulate the moving 3D markers, with a withheld third camera.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/motionWitness\.plan/);
  const a=await call('help',{scope:'supplied',goal,sources:['pinned-marker-view-stills']});
  assert.equal(a._meta.requests,0);const v=JSON.parse(a.content[0].text);assert.equal(v.stages[0].route.method,'motionWitness.plan');
  assert.deepEqual(v.stages[0].route.missing,['fixed-multiview-calibration']);assert.equal(v.filesRead,false);
  const r=await call('run',{code:'return motionWitness.plan('+JSON.stringify(spec())+');'});
  assert.equal(r._meta.requests,0);assert.ok(!r.isError,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
