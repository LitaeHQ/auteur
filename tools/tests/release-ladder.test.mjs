import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join,dirname } from 'node:path';
import { existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { buildReviewPress } from '../post/review-press.mjs';
import { buildReelStitch } from '../post/reel-stitch.mjs';
import { encodeStereoPCM16 } from '../post/render-foley.mjs';
import { sha } from '../post/read-review-bag.mjs';

const cli=fileURLToPath(new URL('../post/release-ladder.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const W=128,H=128,N=33,fps=24,rate='24/1';
function exec(args,opts={}){
  const r=spawnSync(args[0],args.slice(1),{timeout:300000,maxBuffer:12<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function ff(args,opts={}){return exec(['ffmpeg','-hide_banner','-v','error','-nostdin',...args],opts);}
function optional(c,a=['-version']){return spawnSync(c,a,{timeout:300000}).status===0;}
function rgb(k,tint){
  const b=Buffer.alloc(W*H*3);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=3*(y*W+x);
    if(x<40&&y<40){b[i]=128;b[i+1]=128;b[i+2]=128;continue;}
    if(x<40&&y>=56&&y<104){b[i]=220;b[i+1]=76;b[i+2]=15;continue;}
    const v=(x*91+y*73+k*19+(x*y*17)%173+tint)%256;
    b[i]=v;b[i+1]=(v*2+y*7)%256;b[i+2]=(v*3+x*11)%256;
  }
  return b;
}
function mov(dir,name,tint){
  const f=join(dir,name);
  ff(['-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate',rate,'-i','pipe:0',
    '-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24','-f','mov',f],
    {input:Buffer.concat(Array.from({length:N},(_,i)=>rgb(i,tint)))});
  return readFileSync(f);
}
function chapter(dir,id,tint){
  const picture=mov(dir,id+'.mov',tint),pcm=Buffer.alloc(N*2000*4);
  for(let i=0;i<N*2000;i++){
    const env=Math.min(1,i/300,(N*2000-1-i)/300),x=i/48000,m=Math.round(8100*env*Math.sin(2*Math.PI*(tint+410)*x));
    const r=Math.round(5700*env*Math.sin(2*Math.PI*(tint+710)*x+.7));
    pcm.writeInt16LE(m,4*i);pcm.writeInt16LE(r,4*i+2);
  }
  const wav=encodeStereoPCM16(pcm,48000);
  const edit={fps,sources:{take:{fps,frames:N}},segments:[
    {id:'move',source:'take',outputFrames:30,pins:[{at:0,frame:1},{at:30,frame:31}]}]};
  const spec={plan:{format:'auteur.review-press/1',revision:'reel-'+id,rate,transfer:'srgb',fadeMs:4,
    turnover:{format:'auteur.editorial-turnover/1',name:'Reel '+id,edit,placeholders:true},
    captions:{editCues:[{id:'caption',from:5,to:22,text:id==='one'?'A & B':'Turn > walk',kind:'visual'}],
      layout:{style:{maxGlyphPx:5,linePx:10,padPx:2,minReadMs:0,maxCps:60},
        slots:[{id:'bottom',center:.5,top:.8,width:.8}]}}},sources:{
    take:{picture:{file:'plate.mov',rate,encoding:'full-rgb',sha256:sha(picture)},sound:{file:'take.wav',sha256:sha(wav)}}}};
  const out=buildReviewPress(spec,name=>name==='plate.mov'?picture:wav),f=id+'.tar';
  return {bytes:out.data,ref:{id,file:f,sha256:out.report.sha256,packageKey:out.report.packageKey,frames:out.report.clock.frames}};
}
function programme(dir){
  const a=chapter(dir,'one',27),b=chapter(dir,'two',125);
  const result=buildReelStitch({format:'auteur.reel-stitch/1',title:'Release trial',revision:'reels-1',rate,transfer:'srgb',
    requireOtio:false,requireSubtitles:true,chapters:[a.ref,b.ref]},name=>name===a.ref.file?a.bytes:b.bytes);
  const root=join(dir,'programme');mkdirSync(root);
  for(const [rel,bytes] of result.files){
    const p=join(root,rel);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,bytes);
  }
  const proof=json(result.report);
  writeFileSync(join(root,'programme-proof.json'),proof);
  return {root,proof,result};
}
function run(dir,root,spec,out='release'){
  const p=join(dir,'release.json');writeFileSync(p,json(spec));
  return spawnSync(process.execPath,[cli,'--spec',p,'--programme',root,'--out',join(dir,out)],
    {encoding:'utf8',timeout:300000,maxBuffer:4<<20});
}
function supports(t){
  if(!optional('ffmpeg')||!optional('ffprobe')){t.skip('FFmpeg unavailable');return false;}
  const filters=ff(['-filters']).toString('utf8'),enc=ff(['-encoders']).toString('utf8');
  if(!/\bzscale\b/.test(filters)||!/\blibx264\b/.test(enc)){t.skip('FFmpeg zscale or x264 unavailable');return false;}
  return true;
}
test('real verified programme produces two fast-start Rec.709 MP4s, exact presented clocks and caption sidecar',
  {timeout:420000},t=>{
  if(!supports(t))return;
  const dir=mkdtempSync(join(tmpdir(),'auteur-release-ladder-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const q=programme(dir),min={crf:15,minYPSNR:31,minSSIM:.93,minAudioSNR:15},r=[
    {id:'screen',width:128,height:128,...min},{id:'mobile',width:64,height:64,...min}];
  const spec={format:'auteur.release-ladder/1',programmeKey:q.result.report.programmeKey,proofSha256:sha(q.proof),requireSubtitles:true,
    renditions:r,protect:[{id:'details',fromFrame:28,toFrame:33,rect:[.5,.5,.95,.95],minYPSNR:30}]};
  const runOk=run(dir,q.root,spec);
  assert.equal(runOk.status,0,runOk.stderr);
  const a=JSON.parse(runOk.stdout);
  assert.equal(a.state,'verified-distribution');assert.equal(a.published,false);assert.equal(a.gameVerified,null);
  assert.equal(a.checkedClock.frames,60);assert.equal(a.checkedClock.containerSamples,120000);
  assert.deepEqual(a.artifacts.map(x=>x.raster),[[128,128],[64,64]]);
  for(const k of a.artifacts){
    const p=join(dir,'release',k.path),d=readFileSync(p);
    assert.equal(sha(d),k.sha256);assert.ok(d.indexOf('moov')<d.indexOf('mdat'));
    assert.equal(k.video.frames,60);assert.equal(k.audio.presentationSamples,120000);
    assert.equal(k.audio.decodedPrimingSamples,1024);assert.ok(k.audio.decodedTailPaddingSamples<=1023);
    assert.ok(k.audio.channels.every(c=>c.zeroShiftSNRDb>=15));assert.equal(k.video.regions[0].id,'details');
    const info=JSON.parse(exec(['ffprobe','-v','error','-show_entries',
      'stream=codec_name,profile,pix_fmt,color_range,color_space,color_transfer,color_primaries,nb_frames,duration_ts,sample_rate,start_pts',
      '-of','json',p]));
    assert.equal(info.streams.length,2);
    assert.deepEqual([info.streams[0].codec_name,info.streams[0].pix_fmt,info.streams[0].color_range,
      info.streams[0].color_transfer,info.streams[0].color_primaries,info.streams[0].color_space,info.streams[0].nb_frames],
    ['h264','yuv420p','tv','bt709','bt709','bt709','60']);
    assert.deepEqual([info.streams[1].codec_name,info.streams[1].profile,info.streams[1].start_pts,info.streams[1].duration_ts],
      ['aac','LC',0,120000]);
    const raw=ff(['-i',p,'-map','0:v:0','-frames:v','1','-pix_fmt','yuv420p','-f','rawvideo','pipe:1']);
    const [w,h]=k.raster,x=w/8,y=h/8,L=((128/255+.055)/1.055)**2.4,expected=16+219*(1.099*L**.45-.099);
    assert.ok(Math.abs(raw[y*w+x]-expected)<=3,'sRGB gray should actually convert to Rec.709 luma, not merely get a new tag: '+k.id+' '+raw[y*w+x]+' vs '+expected);
    const encoded709=c=>{
      const s=c/255,linear=s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
      return linear<.018?4.5*linear:1.099*linear**.45-.099;
    };
    const [red,green,blue]=[220,76,15].map(encoded709),y709=.2126*red+.7152*green+.0722*blue;
    const px=w/8,py=h*5/8,ci=(py/2)*(w/2)+px/2;
    const expectedColor=[16+219*y709,128+224*(blue-y709)/1.8556,128+224*(red-y709)/1.5748];
    const actualColor=[raw[py*w+px],raw[w*h+ci],raw[5*w*h/4+ci]];
    actualColor.forEach((v,i)=>assert.ok(Math.abs(v-expectedColor[i])<=5,
      k.id+' independent converted Y/Cb/Cr code '+i+': '+v+' vs '+expectedColor[i]));
  }
  const original=readFileSync(join(q.root,'programme.vtt'));
  assert.ok(original.equals(readFileSync(join(dir,'release','captions.vtt'))));
  assert.equal(a.subtitles.cues,2);assert.equal(a.subtitles.transcriptVerified,null);
  const bad=structuredClone(spec);bad.renditions=[bad.renditions[0]];bad.protect[0].minYPSNR=55;
  const negative=run(dir,q.root,bad,'failed-quality');
  assert.equal(negative.status,1,negative.stdout+negative.stderr);
  assert.match(negative.stderr,/protected region details below its luma threshold/);
  assert.ok(!existsSync(join(dir,'failed-quality')));
  const stale=structuredClone(spec);stale.proofSha256='a'.repeat(64);
  const no=run(dir,q.root,stale,'failed-proof');
  assert.equal(no.status,1);assert.match(no.stderr,/programme proof SHA-256 disagrees/);
  assert.ok(!existsSync(join(dir,'failed-proof')));
  const dup=run(dir,q.root,spec);assert.equal(dup.status,1);assert.match(dup.stderr,/fresh release folder/);
});
test('real disconnected MCP plans release gates without reading, encoding or publishing files',{timeout:300000},async t=>{
  const id='auteur-release-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'releaseLadder.plan'});assert.match(h.content[0].text,/one or two portable MP4 deliveries/);
  const r=await client.call('run',{code:'const p=releaseLadder.plan({format:"auteur.release-ladder/1",programmeKey:"a".repeat(64),'+
    'proofSha256:"b".repeat(64),renditions:[{id:"screen",width:960,height:540,crf:18,minYPSNR:32,minSSIM:.95,minAudioSNR:18}]});'+
    'return [p.state,p.checks.decodedLumaPSNREveryFrame,p.filesRead,p.published,p.gameVerified];'});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",true,false,false,null\]/);
});
