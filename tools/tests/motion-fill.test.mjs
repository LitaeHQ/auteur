import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createMotionFill} from '../../mcp/lang/modules/motion_fill.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {cameraFixture} from './motion-fill-fixture.mjs';
import { sameData } from '../lib/same-data.mjs';

const make=()=>{const s={images:[]};return {s,...createMotionFill({GtaError:Error,s})};};
const sha=b=>createHash('sha256').update(b).digest('hex');
function PNG(b){
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];
  assert.equal(b[25],6);
  for(let i=8;i<b.length;){
    const len=b.readUInt32BE(i),e=i+8+len;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(b.toString('ascii',i+4,i+8)==='IDAT')parts.push(b.subarray(i+8,e));
    i=e+4;
  }
  const inbuf=inflateSync(Buffer.concat(parts)),out=Buffer.alloc(w*h*4);
  for(let y=0;y<h;y++){
    const a=y*(4*w+1);assert.equal(inbuf[a],0);inbuf.copy(out,y*w*4,a+1,a+1+w*4);
  }
  return {out,w,h,pixel:(x,y)=>[...out.subarray(4*(y*w+x),4*(y*w+x)+4)]};
}
const srgb=x=>x<=10.31475?x/3294.6:((x+14.025)/269.025)**2.4;
const code=x=>Math.round(x<=.0031308?3294.6*x:269.025*x**(1/2.4)-14.025);
test('three actual endpoints and two independent intermediate frames support a byte-exact nine-frame modeled result',()=>{
  const {api,s,picture}=make(),x=cameraFixture(),p=api.plan(x.spec);
  assert.equal(p.state,'checked');assert.deepEqual(p.clock,{num:24000,den:1001,firstFrame:100,exclusiveEnd:109});
  const h=api.handoff(p);assert.equal(h.state,'verified');assert.equal(h.realMotionBetweenFramesVerified,null);
  assert.deepEqual(h.frameBindings.filter(f=>f.kind==='actual_anchor').map(f=>f.sourceFrame),[100,104,108]);
  assert.deepEqual(h.frameBindings.filter(f=>f.kind==='generated_with_independent_witness').map(f=>f.sourceFrame),[101,105]);
  assert.deepEqual(h.frameBindings.filter(f=>f.kind==='generated_unobserved').map(f=>f.sourceFrame),[102,103,106,107]);
  sameData(picture(p),x.native.map(f=>f.rgb));
  const f=api.frame(p,101);
  assert.equal(f.witness.meanDelta8,0);assert.equal(f.witness.changedPixels,0);assert.ok(f.support.one_endpoint>=100);
  assert.equal(f.origins[0][0],41.5);
  assert.equal(s.images.length,3);
  const a=PNG(Buffer.from(s.images[0].data,'base64'));
  assert.equal(sha(a.out),f.rgbaSha256);
  const expected=[197,75,50].map((v,i)=>code((srgb(v)+srgb([191,123,62][i]))/2));
  assert.deepEqual(a.pixel(41,26),[...expected,255]);
});
test('both endpoints hide real texels under different foreground objects; passing withheld evidence does not authorize painting unknowns',()=>{
  const {api,s,picture}=make(),x=cameraFixture('double'),p=api.plan(x.spec);
  assert.equal(p.state,'blocked');assert.deepEqual(p.failedFrames,[103,104,105]);
  const check=api.frame(p,101,{attach:false});assert.equal(check.witness.state,'checked');assert.equal(check.witness.meanDelta8,0);
  const before=api.frame(p,100,{attach:false}),after=api.frame(p,108,{attach:false});
  assert.equal(before.kind,'actual_anchor');assert.equal(after.kind,'actual_anchor');
  assert.equal(x.native[0].roleAt(48.5,31.5).id,'slat');
  assert.equal(x.native[8].roleAt(48.5,31.5).id,'stand');
  assert.equal(x.native[4].roleAt(48.5,31.5).id,'poster');
  const f=api.frame(p,104);
  assert.equal(f.reason,'visible_double_hidden_disocclusion');assert.equal(f.support.unobserved,126);
  assert.equal(f.witness,null);assert.equal(s.images.length,2);
  assert.deepEqual(PNG(Buffer.from(s.images[0].data,'base64')).pixel(48,31),[0,0,0,0]);
  assert.deepEqual(PNG(Buffer.from(s.images[1].data,'base64')).pixel(48,31),[186,103,29,255]);
  assert.equal(api.handoff(p).reason,'all_native_frames_must_be_supported');
  assert.throws(()=>picture(p),/fully supported/);
});
test('real withheld marker drift vetoes the same modeled pixels without substituting the observed image',()=>{
  const {api}=make(),a=cameraFixture(),b=cameraFixture('trajectory'),p=api.plan(a.spec),q=api.plan(b.spec);
  assert.deepEqual(q.failedFrames,[105]);const f=api.frame(q,105,{attach:false}),x=api.frame(p,105,{attach:false});
  assert.equal(f.reason,'withheld_trajectory_disagrees');
  assert.deepEqual(f.witness.marks.map(v=>v.errorPx),[2,2,0,0]);
  assert.notEqual(f.witnessSourceSha256,x.witnessSourceSha256);
  assert.equal(f.rgbaSha256,x.rgbaSha256);
  assert.equal(f.witness.meanDelta8,1.819);
});
test('different actual endpoint texture, a wrong authored opacity mask and fixed reference drift remain distinct refusals',()=>{
  const {api}=make();
  const t=api.plan(cameraFixture('texture').spec);
  assert.ok(t.failedFrames.includes(102));const a=api.frame(t,102,{attach:false});
  assert.equal(a.reason,'visible_endpoint_texture_disagreement');assert.equal(a.support.disagreement,25);
  const m=api.plan(cameraFixture('mask').spec);assert.equal(m.reason,'anchor_evidence_refused');
  assert.equal(m.failed[0].reason,'endpoint_visible_masks_disagree');assert.equal(m.failed[0].maskChanged,1);
  const r=api.plan(cameraFixture('control').spec),b=api.frame(r,105,{attach:false});
  assert.equal(b.reason,'withheld_fixed_reference_failed');assert.equal(b.witness.controls[0].changed,1);
});
test('declared independent intervals and detached portable data cannot be silently replaced or retimed',()=>{
  const {api}=make(),{spec}=cameraFixture(),p=api.plan(spec);
  p.clock.firstFrame=0;p.frames[2].reason='invented';
  const f=api.frame(p,101,{attach:false});f.origins[0][0]=-700;f.witness.marks[0].predicted[0]=-1000;
  assert.equal(api.frame(p,101,{attach:false}).origins[0][0],41.5);
  assert.equal(api.handoff(p).clock.firstFrame,100);assert.equal(api.handoff(p).frameBindings[2].reason,null);
  assert.equal(api.plan({...spec,expectedKey:p.fillKey}).state,'checked');
  assert.equal(api.plan({...cameraFixture('trajectory').spec,expectedKey:p.fillKey}).reason,'fill_key_mismatch');
  const no=structuredClone(spec);no.witnesses.shift();
  assert.throws(()=>api.plan(no),/each interval needs withheld evidence/);
  const copied=structuredClone(spec);copied.witnesses[0].png=copied.anchors[0].png;
  assert.throws(()=>api.plan(copied),/must be unique actual between-key/);
  const overlapping=structuredClone(spec);overlapping.controls.push({...overlapping.controls[0],id:'duplicate_region'});
  assert.throws(()=>api.plan(overlapping),/must be separate, disjoint/);
  const partial=structuredClone(spec);partial.anchors[0].masks.slat='AAAA';
  assert.throws(()=>api.plan(partial),/base64|budget/);
});
test('specific supplied fixed-camera gap directs to exact motion fill, not a game action',()=>{
  const q='Use the supplied fixed-camera opaque masks for witnessed motion fill across a native gap.';
  assert.deepEqual(productionClauses(q).flatMap(x=>x.specs.map(r=>r.use)),['motionFill.plan']);
  assert.equal(productionClauses(q.replace('gap.','gap and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP emits independently verified real PNG evidence and a transparent negative, zero game calls',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-witnessed-motion-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'double']){
      const x=cameraFixture(mode);
      const code='const p=motionFill.plan('+JSON.stringify(x.spec)+');const f=motionFill.frame(p,'+(mode?104:101)+');const h=motionFill.handoff(p);return [p.state,f.reason,h.state,p.fillKey];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*visible_double_hidden_disocclusion[\s\S]*blocked/:/checked[\s\S]*verified/);
      const images=r.content.filter(c=>c.type==='image');
      assert.equal(images.length,mode?2:3);
      if(mode)assert.deepEqual(PNG(Buffer.from(images[0].data,'base64')).pixel(48,31),[0,0,0,0]);
      else sameData(PNG(Buffer.from(images[0].data,'base64')).out,PNG(Buffer.from(images[2].data,'base64')).out);
    }
  }finally{close();}
});
function disk(root,mode=null){
  const x=cameraFixture(mode),a=join(root,mode??'pass');mkdirSync(a);
  for(const z of x.spec.layers){
    const name=z.id+'-template.mask8';writeFileSync(join(a,name),Buffer.from(z.template8,'base64'));
    delete z.template8;z.templateFile=name;
  }
  const name='empty.png';writeFileSync(join(a,name),x.bg.png);x.spec.background={pngFile:name};
  for(const z of [...x.spec.anchors,...x.spec.witnesses]){
    const f=z.sourceFrame,n='source-'+f+'.png';writeFileSync(join(a,n),x.native[f-100].png);z.pngFile=n;delete z.png;
    if(z.masks){
      z.maskFiles={};
      for(const [k,b] of Object.entries(z.masks)){
        const n='mask-'+k+'-'+f+'.mask8';writeFileSync(join(a,n),Buffer.from(b,'base64'));z.maskFiles[k]=n;
      }
      delete z.masks;
    }
  }
  const spec=join(a,'inputs.json');writeFileSync(spec,JSON.stringify(x.spec));return {spec,a,x};
}
test('lossless native QuickTime matches independent all-frame rendering and diagnostic refusal writes no fill movie',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-witnessed-motion-test-'));
  const invoke=(spec,out,frame)=>spawnSync(process.execPath,['tools/export/export-motion-fill.mjs','--spec',spec,'--out',out,'--frame',String(frame)],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.spec,out,105);
    assert.equal(r.status,0,r.stderr);
    const movie=join(out,'witnessed-motion-fill.mov');
    const read=spawnSync('ffmpeg',['-v','error','-i',movie,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'],{maxBuffer:2**21});
    assert.equal(read.status,0,read.stderr.toString());
    sameData(read.stdout,Buffer.concat(good.x.native.map(f=>f.rgb)));
    const b=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,pix_fmt,time_base,r_frame_rate,nb_frames:frame=pts','-of','json',movie],{encoding:'utf8'});
    assert.equal(b.status,0,b.stderr);
    assert.deepEqual(JSON.parse(b.stdout).frames.map(f=>f.pts),[0,1001,2002,3003,4004,5005,6006,7007,8008]);
    assert.deepEqual(JSON.parse(b.stdout).streams,[{codec_name:'png',pix_fmt:'rgb24',r_frame_rate:'24000/1001',time_base:'1/24000',nb_frames:'9'}]);
    assert.equal(invoke(good.spec,out,105).status,2);
    const bad=disk(home,'double'),bin=join(home,'diagnostic'),n=invoke(bad.spec,bin,104);
    assert.equal(n.status,1,n.stderr);
    assert.equal(existsSync(join(bin,'witnessed-motion-fill.mov')),false);
    assert.equal(JSON.parse(readFileSync(join(bin,'report.json'),'utf8')).diagnostic.reason,'visible_double_hidden_disocclusion');
    assert.deepEqual(PNG(readFileSync(join(bin,'picture-review.png'))).pixel(48,31),[0,0,0,0]);
  }finally{rmSync(home,{force:true,recursive:true});}
});
