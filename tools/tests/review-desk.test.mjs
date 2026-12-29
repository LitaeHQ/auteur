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
import { packDeliveryBag } from '../post/pack-delivery-bag.mjs';
import { readReviewBag,sha } from '../post/read-review-bag.mjs';
import { encodeStereoPCM16 } from '../post/render-foley.mjs';

const cli=fileURLToPath(new URL('../post/reopen-review-bag.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o)+'\n');
const pix=(n,v,w,h)=>Buffer.from(Array.from({length:3*w*h},(_,i)=>(i+13*n+v)%251));
const W=144,H=112,fps=24,rate='24/1',sourceFrames=16;
function ff(args,opts={}) {
  const x=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin',...args],{timeout:300000,maxBuffer:4<<20,...opts});
  assert.equal(x.status,0,String(x.error??x.stderr));return x.stdout;
}
function make(dir,name,tint) {
  const file=join(dir,name);
  ff(['-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate',rate,'-i','pipe:0',
    '-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24','-f','mov',file],
    {input:Buffer.concat(Array.from({length:sourceFrames},(_,i)=>pix(i,tint,W,H)))});
  return readFileSync(file);
}
function input(dir){
  const bytes=new Map([['wide.mov',make(dir,'wide.mov',3)],['cut.mov',make(dir,'cut.mov',39)]]);
  const a=Buffer.alloc(35000*4),b=Buffer.alloc(a.length);
  for(let i=0;i<35000;i++){
    a.writeInt16LE(3200,4*i);a.writeInt16LE(-4200,4*i+2);
    b.writeInt16LE(-8200,4*i);b.writeInt16LE(2200,4*i+2);
  }
  bytes.set('wide.wav',encodeStereoPCM16(a,48000));bytes.set('cut.wav',encodeStereoPCM16(b,48000));
  const take=(id)=>({picture:{file:id+'.mov',sha256:sha(bytes.get(id+'.mov')),rate,encoding:'full-rgb'},
    sound:{file:id+'.wav',sha256:sha(bytes.get(id+'.wav'))}});
  const edit={fps,sources:{wide:{fps,frames:sourceFrames},cut:{fps,frames:sourceFrames}},
    segments:[{id:'start',source:'wide',outputFrames:6,pins:[{at:0,frame:2},{at:6,frame:8}]},
      {id:'turn',source:'cut',outputFrames:5,pins:[{at:0,frame:1},{at:5,frame:11}]},
      {id:'hold',source:'cut',outputFrames:3,holdFrame:10}],
    beats:[{id:'arrive',segment:'start',atFrame:2,sourceFrame:4}]};
  const spec={plan:{format:'auteur.review-press/1',revision:'accept-03',rate,transfer:'srgb',fadeMs:0,
    turnover:{format:'auteur.editorial-turnover/1',name:'Review Desk Test',edit,globalStartFrame:140,placeholders:true},
    captions:{sourceCues:[{id:'one',source:'wide',from:2,to:8,text:'Box & key',kind:'visual'}],
      layout:{style:{maxGlyphPx:5,linePx:10,padPx:2,minReadMs:0,maxCps:60},
        slots:[{id:'bottom',center:.5,top:.8,width:.8}]}}},sources:{wide:take('wide'),cut:take('cut')}};
  return buildReviewPress(spec,name=>bytes.get(name));
}
function may(cmd,args=['-version']){return spawnSync(cmd,args,{timeout:300000}).status===0;}
function run(dir,data,{expected=sha(data),out,otio=false,requireSubtitles=true}={}){
  const bag=join(dir,'received.tar'),spec=join(dir,'acceptance-spec.json');
  writeFileSync(bag,data);
  writeFileSync(spec,json({format:'auteur.review-desk/1',archiveSha256:expected,requireOtio:otio,requireSubtitles}));
  return spawnSync(process.execPath,[cli,'--spec',spec,'--in',bag,...(out?['--out',join(dir,out)]:[])],
    {timeout:300000,maxBuffer:4<<20,encoding:'utf8'});
}
function repack(bag,edit){
  const parsed=readReviewBag(bag,sha(bag)),g=parsed.g;
  const by=Object.fromEntries(parsed.payload.map(path=>[path,parsed.open(path).bytes]));
  const proof=JSON.parse(by['technical-proof.json']),author=JSON.parse(by['authoring.json']),
    caption=JSON.parse(by['caption-proof.json']);
  const old=Object.fromEntries(parsed.payload.map(k=>[k,sha(by[k])]));
  edit(by,proof,author,caption,parsed);
  by['authoring.json']=json(author);
  for(const [path,key] of [['authoring.json','authoring'],['edit.otio','timeline'],['edit-mix.wav','editMix']]){
    const d=sha(by[path]);proof.inputSha256=proof.inputSha256.map(x=>x===old[path]?d:x);
    proof[key].sha256=d;proof[key].bytes=by[path].length;
  }
  caption.authoringSha256=sha(by['authoring.json']);
  by['caption-proof.json']=json(caption);by['technical-proof.json']=json(proof);
  const updated=packDeliveryBag({format:'auteur.delivery-bag/1',title:g.title,revision:g.revision,intent:g.intent,
    requiredRoles:g.requiredRoles,entries:g.files.map(x=>({id:x.id,path:x.path,file:x.path,role:x.role,
      sha256:sha(by[x.path]),dependsOn:x.dependsOn,...(x.evidence?{evidence:x.evidence}:{})}))},p=>by[p]);
  assert.equal(updated.report.state,'packed',JSON.stringify(updated.report.issues));
  return updated.data;
}

test('fresh recipient opens exact Review Press package and reuses portable edit in a new directory',{timeout:300000},t=>{
  for(const cmd of ['ffmpeg','ffprobe'])if(!may(cmd))return t.skip(cmd+' unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-review-desk-positive-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const delivery=input(dir),want=may(python(),['-c','import opentimelineio']);
  const check=run(dir,delivery.data,{otio:want});
  assert.equal(check.status,0,check.stderr);
  assert.equal(JSON.parse(check.stdout).materialized,false);
  assert.ok(!existsSync(join(dir,'accepted')));
  const accepted=run(dir,delivery.data,{out:'accepted',otio:want});
  assert.equal(accepted.status,0,accepted.stderr);
  const r=JSON.parse(accepted.stdout);
  assert.deepEqual(r.open,{movie:'media/review.mov',editable:'media/edit.otio',subtitles:'media/captions.vtt'});
  assert.equal(r.state,'accepted');assert.equal(r.materialized,true);assert.equal(r.archiveSha256,delivery.report.sha256);
  assert.equal(r.packageKey,delivery.report.packageKey);assert.equal(r.gameVerified,null);assert.equal(r.creativeApproved,null);
  assert.deepEqual([r.checked.pictureFrames,r.checked.stereoSamples,r.checked.preparedClips,r.checked.subtitles.cues],[14,28000,2,1]);
  assert.ok(r.checked.decodedSourceFrames>=10);
  if(want)assert.deepEqual([r.checked.openTimelineIO.openedTracks,r.checked.openTimelineIO.relinkedClips],[2,4]);
  else {assert.equal(r.checked.openTimelineIO,null);t.diagnostic('Official OTIO not installed; closed edit checked separately');}
  const move=join(dir,'accepted'),raw=readFileSync(join(move,'acceptance.json'),'utf8');
  assert.equal(JSON.parse(raw).editorPlaybackVerified,null);
  for(const v of r.artifactRefs)assert.equal(sha(readFileSync(join(move,'media',v.path))),v.sha256);
  const tdoc=JSON.parse(readFileSync(join(move,r.open.editable),'utf8'));
  const all=tdoc.tracks.children.flatMap(x=>x.children);
  assert.ok(all.every(x=>existsSync(join(move,'media',x.media_references.DEFAULT_MEDIA.target_url))));
  const dup=run(dir,delivery.data,{out:'accepted'});
  assert.equal(dup.status,1);assert.match(dup.stderr,/fresh simple local directory/);
  assert.equal(readFileSync(join(move,'acceptance.json'),'utf8'),raw);
});

test('repackaging a mismatched native trim, original frame or mix does not make it acceptable',{timeout:300000},t=>{
  for(const cmd of ['ffmpeg','ffprobe'])if(!may(cmd))return t.skip(cmd+' unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-review-desk-block-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {data}=input(dir);
  const refuse=(b,label,expected)=>{
    const x=run(dir,b,{out:'not-accepted',expected});assert.equal(x.status,1,x.stdout+x.stderr);
    assert.match(x.stderr,label);assert.ok(!existsSync(join(dir,'not-accepted')));
  };
  const altered=Buffer.from(data);altered[1400]^=1;
  refuse(altered,/archive SHA-256 disagrees/,sha(data));
  refuse(altered,/manifest digest mismatch|header checksum mismatch/);
  const timeline=repack(data,by=>{
    const d=JSON.parse(by['edit.otio']);
    d.tracks.children[0].children[0].source_range.start_time.value+=1;
    by['edit.otio']=json(d);
  });
  refuse(timeline,/native|editor trim.*shifted/);
  const badPicture=repack(data,(by,proof,authored)=>{
    const p=authored.sources.find(x=>x.id==='wide').picture,prev=p.sha256;
    const swapped=make(dir,'alternative.mov',101);
    by[p.path]=swapped;p.sha256=sha(swapped);p.bytes=swapped.length;
    proof.inputSha256=proof.inputSha256.map(x=>x===prev?p.sha256:x);
  });
  refuse(badPicture,/original source picture does not contain its declared selected frames/);
  const wrongMix=repack(data,by=>{
    by['edit-mix.wav']=Buffer.from(by['edit-mix.wav']);
    by['edit-mix.wav'][44]^=32;
  });
  refuse(wrongMix,/decoded review PCM does not match/);
});

test('disconnected MCP sets recipient digest and gates, but never claims it saw an archive',{timeout:300000},async t=>{
  const id='auteur-desk-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'reviewDesk.plan'})).content[0].text,/independently obtained Review Press archive digest/);
  const r=await client.call('run',{code:'const p=reviewDesk.plan({format:"auteur.review-desk/1",archiveSha256:"a".repeat(64),requireOtio:true});'+
    'return [p.state,p.checks.openTimelineIO,p.filesRead,p.verified,p.gameVerified];'});
  assert.equal(r._meta.requests,0);
  assert.equal(!!r.isError,false,r.content[0].text);
  assert.match(r.content[0].text,/=> \["planned","required",false,null,null\]/);
});
