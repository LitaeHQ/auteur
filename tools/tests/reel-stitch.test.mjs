import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { buildReviewPress } from '../post/review-press.mjs';
import { encodeStereoPCM16 } from '../post/render-foley.mjs';
import { sha } from '../post/read-review-bag.mjs';
import { install } from '../../mcp/lang/modules/reel_stitch.mjs';

const cli=fileURLToPath(new URL('../post/reel-stitch.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o)+'\n');
const W=128,H=100,N=106,fps=24000/1001,rate='24000/1001';
function exec(args,opts={}){
  const r=spawnSync(args[0],args.slice(1),{timeout:300000,maxBuffer:16<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function ff(args,opts={}){return exec(['ffmpeg','-hide_banner','-v','error','-nostdin',...args],opts);}
function optional(c,a=['-version']){return spawnSync(c,a,{timeout:300000}).status===0;}
function rgb(k,tint){
  const b=Buffer.alloc(W*H*3);
  for(let i=0;i<b.length;i+=3){b[i]=(k+tint)%253;b[i+1]=(i+tint)%251;b[i+2]=(13*k+i)%249;}
  return b;
}
function mov(dir,name,tint){
  const f=join(dir,name);
  ff(['-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate',rate,'-i','pipe:0',
    '-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24000','-f','mov',f],
    {input:Buffer.concat(Array.from({length:N},(_,i)=>rgb(i,tint)))});
  return readFileSync(f);
}
function chapter(dir,id,tint,sample,hold){
  const picture=mov(dir,id+'.mov',tint),pcm=Buffer.alloc(N*2002*4);
  for(let i=0;i<N*2002;i++){pcm.writeInt16LE(sample,4*i);pcm.writeInt16LE(-sample,4*i+2);}
  const wav=encodeStereoPCM16(pcm,48000);
  const segments=hold?[{id:'steady',source:'take',outputFrames:12,holdFrame:3},
    {id:'move',source:'take',outputFrames:80,pins:[{at:0,frame:5},{at:80,frame:85}]}]:
    [{id:'move',source:'take',outputFrames:90,pins:[{at:0,frame:4},{at:90,frame:94}]}];
  const edit={fps,sources:{take:{fps,frames:N}},segments,beats:[
    {id:'look',segment:'move',atFrame:16,sourceFrame:hold?9:20}]};
  const spec={plan:{format:'auteur.review-press/1',revision:'reel-'+id,rate,transfer:'srgb',fadeMs:0,
    turnover:{format:'auteur.editorial-turnover/1',name:'Reel '+id,edit,globalStartFrame:300,placeholders:true},
    captions:{editCues:[{id:'caption',from:18,to:43,text:hold?'Then > there':'A & panel',kind:'visual'}],
      layout:{style:{maxGlyphPx:5,linePx:10,padPx:2,minReadMs:0,maxCps:60},
        slots:[{id:'bottom',center:.5,top:.8,width:.8}]}}},sources:{
    take:{picture:{file:'plate.mov',rate,encoding:'full-rgb',sha256:sha(picture)},sound:{file:'take.wav',sha256:sha(wav)}}}};
  const out=buildReviewPress(spec,name=>name==='plate.mov'?picture:wav),f=id+'.tar';
  writeFileSync(join(dir,f),out.data);
  return {id,file:f,sha256:out.report.sha256,packageKey:out.report.packageKey,frames:out.report.clock.frames};
}
function run(dir,spec,out='programme'){
  const p=join(dir,'programme.json');writeFileSync(p,json(spec));
  return spawnSync(process.execPath,[cli,'--spec',p,'--out',join(dir,out)],{encoding:'utf8',timeout:300000,maxBuffer:4<<20});
}
const ready=()=>optional('ffmpeg')&&optional('ffprobe');
test('assemble two independently accepted archives into a real >7s programme; preserve RGB, PCM, OTIO and captions',
  {timeout:420000},t=>{
  if(!ready())return t.skip('FFmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-reel-stitch-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const otio=optional(python(),['-c','import opentimelineio']);
  const a=chapter(dir,'one',27,5300,false),b=chapter(dir,'two',125,-4100,true);
  const plan={format:'auteur.reel-stitch/1',title:'A night in two reels',revision:'assembly-01',rate,transfer:'srgb',
    requireOtio:otio,requireSubtitles:true,chapters:[a,b]};
  const r=run(dir,plan);
  assert.equal(r.status,0,r.stderr);
  const p=JSON.parse(r.stdout),out=join(dir,'programme');
  assert.equal(p.state,'verified-programme');assert.equal(p.gameVerified,null);assert.equal(p.creativeApproved,null);
  assert.ok(p.clock.frames/p.clock.fps>7);
  assert.deepEqual(p.sources.map(s=>[s.atFrame,s.endFrame,s.atSample,s.toSample]),[[0,90,0,180180],[90,182,180180,364364]]);
  assert.deepEqual(p.counts,{pictureFrames:182,stereoSamples:364364,sourceClips:3,audioClips:2,cueMarkers:2,subtitleCues:2});
  if(otio)assert.deepEqual([p.officialOpenTimelineIO.pictureLinks,p.officialOpenTimelineIO.audioLinks],[3,2]);
  else t.diagnostic('Official OTIO unavailable; exact programme links and edit boundaries checked separately');
  for(const a of [...p.artifactRefs,...p.editableMedia])assert.equal(sha(readFileSync(join(out,a.path))),a.sha256);
  const movie=join(out,'programme.mov');
  const expected=Buffer.concat([
    ...Array.from({length:90},(_,i)=>rgb(i+4,27)),
    ...Array.from({length:12},()=>rgb(3,125)),
    ...Array.from({length:80},(_,i)=>rgb(i+5,125))
  ]);
  const decoded=ff(['-i',movie,'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  const n=3*W*H,wrong=Array.from({length:182},(_,i)=>i).find(i=>!decoded.subarray(n*i,n*(i+1)).equals(expected.subarray(n*i,n*(i+1))));
  assert.equal(sha(decoded),sha(expected),'unexpected independent programme frame '+wrong);
  const pcm=ff(['-i',movie,'-map','0:a:0','-f','s16le','pipe:1']);
  assert.equal(sha(pcm),p.pcmSha256);
  for(let i=0;i<364364;i++){
    const x=i<180180?5300:i<204204?0:-4100;
    assert.equal(pcm.readInt16LE(4*i),x);assert.equal(pcm.readInt16LE(4*i+2),-x||0);
  }
  const doc=JSON.parse(readFileSync(join(out,'edit.otio'))),[v,s]=doc.tracks.children;
  assert.equal(doc.global_start_time.value,0);
  assert.deepEqual(v.markers.map(x=>[x.name,x.marked_range.start_time.value]),[['one: look',16],['two: look',106]]);
  assert.deepEqual(v.children.map(x=>x.source_range.start_time.value),[4,0,5]);
  assert.deepEqual(s.children.map(x=>x.source_range.duration.value),[90,92]);
  assert.ok([...v.children,...s.children].every(c=>existsSync(join(out,c.media_references.DEFAULT_MEDIA.target_url))));
  const vtt=readFileSync(join(out,'programme.vtt'),'utf8');
  assert.match(vtt,/one-cc001\n00:00:00\.751 --> 00:00:01\.793/);
  assert.match(vtt,/two-cc001\n00:00:04\.504 --> 00:00:05\.546/);
  assert.match(vtt,/A &amp; panel/);assert.match(vtt,/Then &gt; there/);

  const changed=structuredClone(plan);changed.chapters[1].sha256='f'.repeat(64);
  const stale=run(dir,changed,'incorrect');assert.equal(stale.status,1);assert.match(stale.stderr,/archive digest mismatch/);
  assert.ok(!existsSync(join(dir,'incorrect')));
  const wrongRasterIndependent=structuredClone(plan);wrongRasterIndependent.transfer='rec709';
  const incompatible=run(dir,wrongRasterIndependent,'wrong-transfer');
  assert.equal(incompatible.status,1);assert.match(incompatible.stderr,/chapter clock\/count\/transfer differs/);
  assert.ok(!existsSync(join(dir,'wrong-transfer')));
  const dup=run(dir,plan);
  assert.equal(dup.status,1);assert.match(dup.stderr,/new local programme directory/);
});

test('reject fractional PCM seams on an NTSC grid instead of shaving or inserting an audible sample',()=>{
  const tool=install({GtaError:Error}).globals.reelStitch;
  const p={format:'auteur.reel-stitch/1',title:'Two reels',revision:'edit-01',transfer:'srgb',rate:'30000/1001',
    chapters:[{id:'wide',file:'wide.tar',sha256:'a'.repeat(64),packageKey:'b'.repeat(64),frames:96},
      {id:'end',file:'end.tar',sha256:'c'.repeat(64),packageKey:'d'.repeat(64),frames:97}]};
  assert.throws(()=>tool.plan(p),/5-frame grid/);
  p.chapters[0].frames=95;
  const r=tool.plan(p);assert.equal(r.clock.chapterJoinQuantumFrames,5);
  assert.equal(r.chapters[1].atSample,152152);
  assert.equal(r.clock.containerSamples,307508);
  assert.equal(r.filesRead,false);assert.equal(r.verified,null);
});

test('real disconnected MCP plans chapter assembly without opening an archive or using game tools',{timeout:300000},async t=>{
  const id='auteur-stitch-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'reelStitch.plan'});assert.match(h.content[0].text,/2–3 exact known accepted review chapters/);
  const r=await client.call('run',{code:'const p=reelStitch.plan({format:"auteur.reel-stitch/1",title:"Night arrival",revision:"feature-03",rate:"24/1",transfer:"srgb",chapters:[{id:"arrival",file:"arrival.tar",sha256:"a".repeat(64),packageKey:"b".repeat(64),frames:96},{id:"meeting",file:"meeting.tar",sha256:"c".repeat(64),packageKey:"d".repeat(64),frames:95}]});return [p.state,p.clock.frames,p.chapters[1].atSample,p.filesRead,p.gameVerified];'});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",191,192000,false,null\]/);
});
