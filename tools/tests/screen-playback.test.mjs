import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createScreenPlayback} from '../../mcp/lang/modules/screen_playback.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {cameraFixture} from './screen-playback-fixture.mjs';
import { sameData } from '../lib/same-data.mjs';

const make=()=>{const s={images:[]};return {s,...createScreenPlayback({GtaError:Error,s})};};
const sha=b=>createHash('sha256').update(b).digest('hex');
function rgbFromRGBA(data){
  const w=data.readUInt32BE(16),h=data.readUInt32BE(20),parts=[];
  assert.equal(data[25],6);
  for(let i=8;i<data.length;){
    const len=data.readUInt32BE(i),e=i+8+len;
    assert.equal(crc32(data.subarray(i+4,e)),data.readUInt32BE(e));
    if(data.toString('ascii',i+4,i+8)==='IDAT')parts.push(data.subarray(i+8,e));
    i=e+4;
  }
  const inbuf=inflateSync(Buffer.concat(parts)),out=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++){
    const at=y*(1+4*w);assert.equal(inbuf[at],0);
    for(let x=0;x<w;x++){
      const i=at+1+4*x;assert.equal(inbuf[i+3],255);inbuf.copy(out,3*(y*w+x),i,i+3);
    }
  }
  return out;
}
function audit(frames,F){
  let changed=0,held=0;
  const [l,t,r,b]=F.spec.activeUV,[w,h]=F.spec.source.size;
  const probes=[];
  for(let i=0;i<frames.length;i++){
    const a=frames[i],o=F.originals[i];let count=0,preserve=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=y*w+x,T=3*j;
      const isChanged=!o.rgb.subarray(T,T+3).equals(a.subarray(T,T+3));
      const [u,v]=o.cam.uv(x+.5,y+.5);
      if(o.mask[j]){assert.equal(isChanged,false);preserve++;}
      if(isChanged){
        // Independently constructed physical homography, not the fitted
        // one. Permit only a subpixel boundary for sampled paint edges.
        assert.ok(u>l-.015&&u<r+.015&&v>t-.015&&v<b+.015);
        assert.deepEqual([...o.rgb.subarray(T,T+3)],[31,83,104]);
        count++;
      }
    }
    const selected=[0,0,1,2,3,4][i],colors=F.art[selected].probes,rows=[];
    for(const z of colors){
      const xy=o.cam.xy(l+(r-l)*z.uv[0],t+(b-t)*z.uv[1]),
        i=(Math.floor(xy[1])*w+Math.floor(xy[0])),T=i*3;
      const got=[...a.subarray(T,T+3)],original=[...o.rgb.subarray(T,T+3)];
      if(o.mask[i])assert.deepEqual(got,original);
      else assert.deepEqual(got,z.rgb);
      rows.push({id:z.id,pixel:xy.map(Math.floor),expected:z.rgb,actual:got,occluded:!!o.mask[i]});
    }
    probes.push(rows);changed+=count;held+=preserve;
  }
  return {changed,held,probes};
}
test('fixed-duration hold and moving native playback preserve the old recipient outside the independently derived plane',()=>{
  const {api,s,extract}=make(),x=cameraFixture(),p=api.plan(x.spec);
  assert.equal(p.state,'checked');assert.deepEqual(p.clock,{num:24000,den:1001,firstFrame:410,exclusiveEnd:416});
  assert.deepEqual(p.frames.map(a=>a.artFrame),[50,50,51,52,53,54]);
  assert.ok(p.frames.every(y=>y.bezelWorstPx<.3));
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  const a=api.frame(p,413),h=api.handoff(p);
  assert.equal(h.state,'verified');assert.deepEqual(h.frameBindings.map(a=>a.sourceFrame),[410,411,412,413,414,415]);
  assert.equal(a.detail.foreground,158);assert.equal(a.detail.changed,2036);assert.equal(a.detail.visible,3);
  assert.equal(a.detail.probes.find(x=>x.id==='left').state,'occluded');
  assert.equal(a.detail.probes.find(x=>x.id==='left').rgb[0],184);
  const frames=extract(p),ind=audit(frames,x);
  assert.ok(ind.changed>12000);assert.ok(ind.held>1500);
  assert.equal(sha(frames[3]),h.frameBindings[3].outputRgbSha256);
  const supplied=rgbFromRGBA(Buffer.from(s.images[0].data,'base64'));
  sameData(supplied,x.originals[3].rgb);
  sameData(rgbFromRGBA(Buffer.from(s.images[1].data,'base64')),frames[3]);
  assert.deepEqual(a.images.insert.sha256,sha(Buffer.from(s.images[1].data,'base64')));
});
test('a physically displaced bezel refuses a good corner geometry, with no patched PNG or editable handoff',()=>{
  const {api,s,extract}=make(),x=cameraFixture('bezel'),p=api.plan(x.spec);
  assert.deepEqual(p.failedFrames,[413]);assert.equal(p.state,'blocked');
  const f=api.frame(p,413);
  assert.equal(f.reason,'bezel_projection_refused');
  assert.equal(f.detail.geometry,'witness_mismatch');
  assert.ok(f.detail.bezelWorstPx>5.8);
  assert.ok(f.detail.witnesses.filter(z=>z.id!=='top').every(z=>z.ok));
  assert.equal(s.images.length,1);assert.equal(f.images.insert,undefined);
  assert.equal(api.handoff(p).reason,'all_native_frames_must_pass');assert.throws(()=>extract(p),/fully checked/);
});
test('omitted protection, overprotection and substituted timed art do not silently conform',()=>{
  for(const [mode,reason] of [['omitted','foreground_holdout_omitted'],['overmask','exposed_screen_overmasked'],['art','artwork_frame_probe_mismatch']]){
    const {api}=make(),x=cameraFixture(mode),p=api.plan(x.spec);
    assert.deepEqual(p.failedFrames,[413]);const row=api.frame(p,413,{attach:false});assert.equal(row.reason,reason);
    if(mode==='omitted'){assert.equal(row.detail.omitted,158);assert.equal(row.detail.foreground,158);}
    if(mode==='art'){assert.equal(row.artFrame,52);assert.ok(row.detail.delta8>20);}
  }
});
test('a real pose jump or invented timing fails closed, while an exact different rate ratio representation replays',()=>{
  const {api}=make(),x=cameraFixture(),ok=api.plan(x.spec);
  const j=api.plan(cameraFixture('jump').spec);const d=api.frame(j,413,{attach:false});
  assert.equal(d.reason,'native_screen_jump');assert.ok(d.detail.maxCornerSpeedPxS>350);assert.ok(d.detail.bezelWorstPx<.1);
  const q=structuredClone(x.spec);q.art.rate=[24,1];
  assert.throws(()=>api.plan(q),/same rational/);
  const g=structuredClone(x.spec);g.cues[1].startFrame=413;
  assert.throws(()=>api.plan(g),/exact source span/);
  const missing=structuredClone(x.spec);missing.source.frames.splice(1,1);
  assert.throws(()=>api.plan(missing),/without a gap/);
  const p=api.plan({...x.spec,expectedKey:ok.renderKey,source:{...x.spec.source,rate:[48000,2002]}});
  assert.equal(p.renderKey,ok.renderKey);assert.equal(p.state,'checked');
  const changed=api.plan({...x.spec,expectedKey:'a'.repeat(64)});assert.equal(changed.reason,'render_key_mismatch');
});
test('mutating a public clock, diagnostic or handoff leaves private evidence unchanged',()=>{
  const {api}=make(),{spec}=cameraFixture(),p=api.plan(spec);
  p.clock.firstFrame=1;p.artClock.num=1;
  const f=api.frame(p,413,{attach:false});f.detail.visible=0;f.detail.changed=0;
  f.state='blocked';
  const a=api.handoff(p);assert.equal(a.clock.firstFrame,410);assert.equal(a.artClock.num,24000);
  assert.equal(a.frameBindings[3].visibleProbes,3);assert.equal(a.frameBindings[3].changedPixels,2036);
  a.cues[0].exclusiveEnd=416;assert.equal(api.handoff(p).cues[0].exclusiveEnd,412);
  assert.throws(()=>api.handoff({...p}),/same-script/);
});
test('moving-practical request surfaces the exact offline workflow, not a game action',()=>{
  const text='Conform the supplied native artwork to a moving practical screen using separate bezel marks and a foreground mask.';
  assert.deepEqual(productionClauses(text).flatMap(x=>x.specs.map(r=>r.use)),['screenPlayback.plan']);
  assert.equal(productionClauses(text.replace('mask.','mask and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP emits real original, insert and mask images; refusal retains the original only',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-practical-screen-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'omitted']){
      const x=cameraFixture(mode);
      const code='const p=screenPlayback.plan('+JSON.stringify(x.spec)+');const f=screenPlayback.frame(p,413);const h=screenPlayback.handoff(p);return [p.state,f.reason,h.state,p.renderKey];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*foreground_holdout_omitted[\s\S]*blocked/:/checked[\s\S]*verified/);
      const imgs=r.content.filter(c=>c.type==='image');assert.equal(imgs.length,mode?1:3);
      sameData(rgbFromRGBA(Buffer.from(imgs[0].data,'base64')),x.originals[3].rgb);
    }
  }finally{close();}
});
function disk(root,mode=null){
  const f=cameraFixture(mode),a=join(root,mode??'pass');
  mkdirSync(a);
  for(const [i,z] of f.spec.source.frames.entries()){
    const n='native-'+z.sourceFrame+'.png',m='native-'+z.sourceFrame+'.mask8';
    writeFileSync(join(a,n),f.originals[i].png);writeFileSync(join(a,m),f.originals[i].mask);
    z.pngFile=n;z.protectFile=m;delete z.png;delete z.protect8;
  }
  for(const z of f.spec.art.frames){
    const n='art-'+z.artFrame+'.png';writeFileSync(join(a,n),Buffer.from(z.png,'base64'));z.pngFile=n;delete z.png;
  }
  const path=join(a,'inputs.json');writeFileSync(path,JSON.stringify(f.spec));
  return {path,a,f};
}
test('independent tool decode proves native PTS plus foreground and artwork pixels on every actual delivered MOV frame',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-practical-screen-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/export/export-screen-playback.mjs','--spec',spec,'--out',out,'--frame','413'],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.path,out);
    assert.equal(r.status,0,r.stderr);
    const report=JSON.parse(readFileSync(join(out,'report.json'),'utf8')),asset=join(out,'screen-playback.mov');
    assert.equal(report.state,'delivered');assert.equal(report.artifacts['screen-playback.mov'].sha256,sha(readFileSync(asset)));
    const p=spawnSync('ffprobe',['-v','error','-select_streams','v','-show_entries','stream=time_base,r_frame_rate,nb_frames,codec_name,pix_fmt:frame=pts',
      '-of','json',asset],{encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);const probe=JSON.parse(p.stdout);
    assert.deepEqual(probe.frames.map(x=>x.pts),[0,1001,2002,3003,4004,5005]);
    assert.deepEqual(probe.streams[0],{codec_name:'png',pix_fmt:'rgb24',r_frame_rate:'24000/1001',time_base:'1/24000',nb_frames:'6'});
    const mov=spawnSync('ffmpeg',['-v','error','-i',asset,'-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:2**20});
    assert.equal(mov.status,0,mov.stderr.toString());assert.equal(mov.stdout.length,128*84*3*6);
    const frames=Array.from({length:6},(_,i)=>mov.stdout.subarray(i*128*84*3,(i+1)*128*84*3));
    const a=audit(frames,good.f);
    assert.equal(report.movie.exactDecodedRgbSha256,sha(mov.stdout));
    assert.deepEqual(a.probes[3].find(x=>x.id==='left').actual,[184,60,37]);
    assert.equal(invoke(good.path,out).status,2);
    const bad=disk(home,'bezel'),bin=join(home,'diagnostic'),n=invoke(bad.path,bin);
    assert.equal(n.status,1,n.stderr);
    assert.equal(JSON.parse(readFileSync(join(bin,'report.json'),'utf8')).selectedFrame.reason,'bezel_projection_refused');
    assert.equal(existsSync(join(bin,'screen-playback.mov')),false);
    assert.equal(existsSync(join(bin,'original-review.png')),true);
  }finally{rmSync(home,{force:true,recursive:true});}
});
