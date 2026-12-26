import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {install} from '../../mcp/lang/modules/moving_clean.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {cameraFixture,encodeTestPNG} from './moving-clean-fixture.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.movingClean};};
const sha=b=>createHash('sha256').update(b).digest('hex');
const bin=(s,a)=>Buffer.from(s.images[a-1].data,'base64');
function decode(png){
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const w=png.readUInt32BE(16),h=png.readUInt32BE(20);
  assert.equal(png[24],8);assert.equal(png[25],6);
  const parts=[];
  for(let i=8;i<png.length;){
    const len=png.readUInt32BE(i),k=png.toString('ascii',i+4,i+8),e=i+8+len;
    assert.equal(crc32(png.subarray(i+4,e)),png.readUInt32BE(e));
    if(k==='IDAT')parts.push(png.subarray(i+8,e));
    if(k==='IEND')assert.equal(e+4,png.length);
    i=e+4;
  }
  const bytes=inflateSync(Buffer.concat(parts)),pixels=Buffer.alloc(4*w*h);
  for(let y=0;y<h;y++){
    const start=y*(4*w+1);assert.equal(bytes[start],0);
    bytes.copy(pixels,y*4*w,start+1,start+4*w+1);
  }
  return {w,h,pixels,pixel:(x,y)=>Array.from(pixels.subarray((y*w+x)*4,(y*w+x+1)*4))};
}

test('reprojects two independently textured depths and copies no held-out colors',()=>{
  const f=cameraFixture(),{s,tool}=make(),p=tool.build(f.spec);
  assert.equal(p.state,'qualified');assert.equal(p.requires[0].supported,154);
  assert.equal(p.controls.every(r=>r.state==='passed'),true);
  assert.equal(p.counts.supported,2344);assert.equal(p.counts.build_short,216);
  assert.deepEqual(p.sources.map(x=>x.excludedPixels>0),Array(6).fill(true));
  const trace=tool.trace(p,[[12,14],[32,20],[25,14]]).pixels;
  assert.equal(trace[0].state,'supported');
  assert.equal(trace[1].state,'supported');
  assert.equal(trace[2].state,'build_short');assert.equal(trace[2].owner,null);
  for(let k=0;k<2;k++){
    const p0=trace[k],owned=p0.samples.find(s=>s.id===p0.owner);
    assert.equal(owned.role,'build');assert.equal(owned.depthM,k?6:3);
    const [x,y]=p0.pixel;
    const cfg=f.spec.sources.find(o=>o.id===owned.id);
    // Independently derive source pixel centers from physical world-depth/pinhole geometry.
    const expected=[x+.5+16-cfg.view.pos[0]*60/(k?6:3),y+.5+10];
    assert.deepEqual(owned.sourceCenterPx,expected);
    assert.deepEqual(owned.rgb,[...f.clean.rgb.subarray((y*64+x)*3,(y*64+x)*3+3)]);
    assert.ok(p0.samples.filter(s=>s.checked).length>=2);
  }
  const png=decode(bin(s,p.images.plate));
  assert.equal(sha(png.pixels),p.plateRasterSha256);
  for(let i=0;i<64*40;i++){
    const at=i*4;
    if(png.pixels[at+3]===0)assert.deepEqual([...png.pixels.subarray(at,at+4)],[0,0,0,0]);
    else assert.deepEqual(png.pixels.subarray(at,at+3),f.clean.rgb.subarray(i*3,i*3+3));
  }
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('lossless selective repair exactly matches a clean independent target and preserves every exterior RGB byte',()=>{
  const {s,tool}=make(),f=cameraFixture(),p=tool.build(f.spec),r=tool.deliver(p,f.repair);
  assert.equal(r.state,'rendered');assert.equal(r.changedPixels,72);assert.equal(r.unchangedOutside,2406);
  assert.equal(r.seamPixels,54);assert.equal(r.seamPeak8,0);
  assert.equal(r.destinationSha256,sha(f.occupied.png));
  const b=bin(s,r.image),png=decode(b);assert.equal(sha(b),r.imageSha256);assert.equal(sha(png.pixels),r.rasterSha256);
  const [l,t,e,bottom]=f.rect;
  for(let y=0;y<png.h;y++)for(let x=0;x<png.w;x++){
    const k=3*(y*png.w+x);
    assert.deepEqual(png.pixel(x,y),[...f.clean.rgb.subarray(k,k+3),255]);
    if(x<l||x>=e||y<t||y>=bottom)assert.deepEqual(png.pixel(x,y),[...f.occupied.rgb.subarray(k,k+3),255]);
  }
});

test('one withheld nearer surface vetoes abundant farther background votes and emits no repaired PNG',()=>{
  const {s,tool}=make(),f=cameraFixture({negative:'near'}),p=tool.build(f.spec);
  assert.equal(p.state,'blocked');assert.equal(p.counts.nearer_witness,96);
  assert.equal(p.controls.every(x=>x.state==='passed'),true);
  const row=tool.trace(p,[[32,20]]).pixels[0];
  assert.equal(row.state,'nearer_witness');assert.ok(row.samples.filter(x=>x.nearestBuild).length>=2);
  assert.ok(row.samples.filter(x=>x.checked).length>=2);assert.equal(row.owner,null);
  assert.equal(row.samples.find(x=>x.id==='check_f').depthM,2);
  assert.equal(row.samples.find(x=>x.id==='check_f').surface,27);
  assert.deepEqual(decode(bin(s,p.images.plate)).pixel(32,20),[0,0,0,0]);
  assert.deepEqual(decode(bin(s,p.images.evidence)).pixel(32,20),[173,56,95,255]);
  const r=tool.deliver(p,f.repair);assert.equal(r.reason,'source_build_not_qualified');assert.equal(r.image,null);
  assert.equal(s.images.length,2);
});

test('at the same depth, a withheld distinct surface or changed actual encoded color is fatal, not an average',()=>{
  for(const [kind,state] of [['surface','witness_geometry'],['colour','witness_colour']]){
    const f=cameraFixture({negative:kind}),{s,tool}=make(),p=tool.build(f.spec);
    assert.equal(p.state,'blocked');assert.ok(p.counts[state]>20);
    const a=tool.trace(p,[[32,20]]).pixels[0];
    assert.equal(a.state,state);assert.equal(a.owner,null);
    assert.deepEqual(decode(bin(s,p.images.plate)).pixel(32,20),[0,0,0,0]);
  }
});

test('independent destination fences, diagonal seam, permission and non-overwrite are real hard gates',()=>{
  const {s,tool}=make(),f=cameraFixture(),p=tool.build({...f.spec,attach:false});
  const forged=Buffer.from(f.occupied.rgb),[l,t]=f.rect,w=f.spec.target.imageSize[0],h=f.spec.target.imageSize[1];
  function repaint(x,y){
    f.occupied.rgb.copy(forged);forged[(y*w+x)*3]=255;
    return {png:encodeTestPNG(w,h,forged).toString('base64')};
  }
  const mismatch=tool.deliver(p,{...f.repair,target:repaint(l-1,t-1)});
  assert.equal(mismatch.reason,'untouched_seam_drift');assert.deepEqual(mismatch.at,[l-1,t-1]);
  const cp=f.spec.controls[0].rect;
  assert.equal(tool.deliver(p,{...f.repair,target:repaint(cp[0],cp[1])}).reason,'destination_control_drift');
  assert.equal(tool.deliver(p,{...f.repair,rects:[[cp[0],cp[1],cp[0]+1,cp[1]+1]]}).reason,'protected_control_in_repair');
  const mask=Buffer.alloc(w*h);mask[19*w+l-1]=255;
  assert.equal(tool.deliver(p,{...f.repair,mask8:mask.toString('base64')}).reason,'mask_outside_permission');
  assert.equal(tool.deliver(p,{...f.repair,rects:[[0,2,2,4]]}).reason,'repair_touches_unwitnessed_image_edge');
  assert.equal(s.images.length,0);
});

test('protected and required rectangle reports are read-only snapshots, and remain exact across a fresh replay',()=>{
  const {tool}=make(),{spec}=cameraFixture(),p=tool.build({...spec,attach:false});
  assert.equal(p.state,'qualified');
  for(const [summary,original] of [[p.controls,spec.controls],[p.requires,spec.requires]]){
    for(const [i,row] of summary.entries()){
      assert.deepEqual(row.rect,original[i].rect);
      assert.notEqual(row.rect,original[i].rect);
      assert.equal(Object.isFrozen(row.rect),true);
      assert.equal(Reflect.set(row.rect,0,row.rect[0]),false);
    }
  }
  assert.equal(tool.build({...spec,attach:false,expectedKey:p.proofKey}).state,'qualified');
});

test('portable replays bind exact source bytes, geometry and masks and ignore accidental source order',()=>{
  const {tool}=make(),{spec}=cameraFixture(),p=tool.build({...spec,attach:false});
  assert.equal(tool.build({...spec,sources:[...spec.sources].reverse(),attach:false,expectedKey:p.proofKey}).proofKey,p.proofKey);
  const changed=structuredClone(spec);
  const m=Buffer.from(changed.sources[0].mask8,'base64');m[0]=255;changed.sources[0].mask8=m.toString('base64');
  const failed=tool.build({...changed,expectedKey:p.proofKey});
  assert.equal(failed.reason,'plate_key_mismatch');assert.notEqual(failed.proofKey,p.proofKey);
  assert.throws(()=>tool.trace({...p},[[30,19]]),/original/);
  const deep=structuredClone(spec);deep.sources[5].png=deep.sources[0].png;
  assert.throws(()=>tool.build(deep),/identical decoded frames/);
  const near=structuredClone(spec);near.sources[5].view.pos=[...near.sources[0].view.pos];
  assert.throws(()=>tool.build(near),/separate baselines/);
  const bad=structuredClone(spec);const mask=Buffer.from(bad.sources[0].mask8,'base64');mask[0]=1;
  bad.sources[0].mask8=mask.toString('base64');assert.throws(()=>tool.build(bad),/binary 0\/255/);
});

test('the clear offline moving RGB-D task routes to the exact public tool, not a game action',()=>{
  const goal='Turn these supplied axial depth views into a moving clean plate and validate it with withheld cameras.';
  assert.deepEqual(productionClauses(goal).flatMap(x=>x.specs.map(r=>r.use)),['movingClean.build']);
  assert.equal(productionClauses('Make a clean plate from supplied axial depth and record this in story mode.').length,0);
});

test('fresh disconnected public MCP returns real decoded PNGs and traces refusals without game calls',async()=>{
  process.env.AUTEUR_BENCH='1';
  const uid='auteur-moving-clean-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const f=cameraFixture(),b=cameraFixture({negative:'near'});
    const code='const p=movingClean.build('+JSON.stringify(f.spec)+'); const d=movingClean.deliver(p,'+JSON.stringify(f.repair)+'); return {p:p.state,k:p.proofKey,d:d.state,c:d.changedPixels};';
    const a=await call('run',{code}),contents=a.content;
    assert.equal(a._meta.requests,0);assert.equal(a.isError,undefined);
    assert.match(contents.find(c=>c.type==='text').text,/qualified[\s\S]*rendered[\s\S]*72/);
    const pngs=contents.filter(c=>c.type==='image');
    assert.equal(pngs.length,3);assert.deepEqual(decode(Buffer.from(pngs[2].data,'base64')).pixel(32,20),[230,170,54,255]);
    const n=await call('run',{code:'const p=movingClean.build('+JSON.stringify(b.spec)+');const a=movingClean.trace(p,[[32,20]]);return {p:p.state,x:a.pixels[0].state};'});
    assert.equal(n._meta.requests,0);assert.match(n.content.find(c=>c.type==='text').text,/blocked[\s\S]*nearer_witness/);
    assert.deepEqual(decode(Buffer.from(n.content.find(c=>c.type==='image').data,'base64')).pixel(32,20),[0,0,0,0]);
  }finally{close();}
});

function assets(root,neg=null){
  const f=cameraFixture({negative:neg}),q=structuredClone(f.spec);
  const a=join(root,neg?'refused-input':'good-input');mkdirSync(a);mkdirSync(join(a,'sources'));
  for(const s of q.sources){
    const x=f.inputImages[s.id],stem='sources/'+s.id;
    for(const [k,path,v] of [['png','pngFile',x.png],['depth16le','depthFile',x.dep],['surface8','surfaceFile',x.sid],['mask8','maskFile',x.msk]]){
      const fn=stem+'.'+k;writeFileSync(join(a,fn),v);s[path]=fn;delete s[k];
    }
  }
  writeFileSync(join(a,'original.png'),f.occupied.png);
  q.repair={...f.repair,target:{pngFile:'original.png'}};
  const spec=join(a,'inputs.json');writeFileSync(spec,JSON.stringify(q));
  return {q,a,spec,f};
}
test('local-file workflow emits checked asset hashes, blocks rebaking contradicted pixels, and never overwrites',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-moving-clean-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/post/restore-moving-clean.mjs','--spec',spec,'--out',out],{encoding:'utf8'});
  try{
    const one=assets(home),out=join(home,'good'),run=invoke(one.spec,out);
    assert.equal(run.status,0,run.stderr);
    const q=JSON.parse(readFileSync(join(out,'report.json'),'utf8'));
    assert.equal(q.state,'delivered');assert.equal(q.delivery.changedPixels,72);
    assert.equal(sha(readFileSync(join(out,'selected-repair.png'))),q.artifacts['selected-repair.png'].sha256);
    assert.equal(invoke(one.spec,out).status,2);
    assert.ok(existsSync(join(out,'selected-repair.png')));
    const two=assets(home,'near'),bin=join(home,'diagnostic'),bad=invoke(two.spec,bin);
    assert.equal(bad.status,1,bad.stderr);
    const d=JSON.parse(readFileSync(join(bin,'report.json'),'utf8'));
    assert.equal(d.stage.counts.nearer_witness,96);assert.equal(d.state,'blocked');
    assert.equal(existsSync(join(bin,'selected-repair.png')),false);
    assert.equal(existsSync(join(bin,'clean-plate.png')),false);
    const forbidden=join(one.a,'never-made');
    one.q.sources[0].pngFile='../good-input/original.png';writeFileSync(one.spec,JSON.stringify(one.q));
    assert.equal(invoke(one.spec,forbidden).status,2);assert.equal(existsSync(forbidden),false);
  }finally{rmSync(home,{recursive:true,force:true});}
});
