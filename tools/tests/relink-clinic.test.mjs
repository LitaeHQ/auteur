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
import { readReviewBag,sha } from '../post/read-review-bag.mjs';
import { encodeStereoPCM16 } from '../post/render-foley.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/relink-clinic.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o)+'\n');
const W=64,H=48,N=16,fps=24,rate='24/1';
function exec(args,opts={}){
  const r=spawnSync(args[0],args.slice(1),{timeout:300000,maxBuffer:4<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function ff(args,opts={}){return exec(['ffmpeg','-hide_banner','-v','error','-nostdin',...args],opts);}
function optional(c,a=['-version']){return spawnSync(c,a,{timeout:300000}).status===0;}
function rgb(k){
  const b=Buffer.alloc(W*H*3);
  for(let i=0;i<b.length;i++)b[i]=(11*k+i)%253;
  return b;
}
function mov(dir,name,labels){
  const f=join(dir,name);
  ff(['-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate',rate,'-i','pipe:0',
    '-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24','-f','mov',f],
    {input:Buffer.concat(labels.map(rgb))});
  return readFileSync(f);
}
function input(dir,labels,requested=true){
  const assets=new Map([['plate.mov',mov(dir,'plate.mov',labels)]]);
  const pcm=Buffer.alloc(35000*4);
  for(let i=0;i<35000;i++){pcm.writeInt16LE(4500,4*i);pcm.writeInt16LE(-2300,4*i+2);}
  assets.set('source.wav',encodeStereoPCM16(pcm,48000));
  const edit={fps,sources:{wide:{fps,frames:N}},segments:[
    {id:'enter',source:'wide',outputFrames:5,pins:[{at:0,frame:4},{at:5,frame:9}]},
    {id:'park',source:'wide',outputFrames:4,holdFrame:10}],
    beats:[{id:'door',segment:'enter',atFrame:2,sourceFrame:6}]};
  const media=buildReviewPress({plan:{format:'auteur.review-press/1',revision:'repair-4',rate,transfer:'srgb',fadeMs:0,
    turnover:{format:'auteur.editorial-turnover/1',name:'Relink test',edit,globalStartFrame:23,placeholders:true}},
    sources:{wide:{picture:{file:'plate.mov',rate,encoding:'full-rgb',sha256:sha(assets.get('plate.mov'))},
      sound:{file:'source.wav',sha256:sha(assets.get('source.wav'))}}}},name=>assets.get(name));
  const bag=readReviewBag(media.data,media.report.sha256),old=JSON.parse(bag.open('edit.otio').bytes),
    doc=structuredClone(old),v=doc.tracks.children[0].children,a=doc.tracks.children[1].children[0];
  const editRef=v[0].media_references.DEFAULT_MEDIA;
  editRef.OTIO_SCHEMA='MissingReference.1';delete editRef.target_url;editRef.available_range=null;
  const still=v[1].media_references.DEFAULT_MEDIA.target_url,prep=bag.open(still).bytes;
  v[1].media_references.DEFAULT_MEDIA.target_url='file:///previous-local-editor/retime.mov';
  a.media_references.DEFAULT_MEDIA.target_url='D:/old/mix.wav';
  writeFileSync(join(dir,'renamed-prepared.mov'),prep);
  const bytes=json(doc);
  const put=(name,data)=>writeFileSync(join(dir,name),data);
  put('current.otio',bytes);put('accepted.tar',media.data);
  const approval={format:'auteur.relink-clinic/1',archiveSha256:media.report.sha256,
    currentSha256:sha(bytes),packageKey:media.report.packageKey,requireOtio:requested,bindings:[
      {clip:'park',mode:'exact-copy',file:'renamed-prepared.mov',sha256:sha(prep)},
      {clip:'@mix',mode:'bundled'}
    ]};
  return {old,doc,bytes,approval,labels,put};
}
function run(dir,fixture,{apply,out='fixed',doc=fixture.doc,spec=fixture.approval}={}){
  writeFileSync(join(dir,'current.otio'),json(doc));
  writeFileSync(join(dir,'repair.json'),json(spec));
  return spawnSync(process.execPath,[cli,'--spec',join(dir,'repair.json'),'--archive',join(dir,'accepted.tar'),
    '--current',join(dir,'current.otio'),'--media-root',dir,...(apply?['--approve',apply,'--out',join(dir,out)]:[])],
    {encoding:'utf8',timeout:300000,maxBuffer:4<<20});
}
const ready=()=>optional('ffmpeg')&&optional('ffprobe');
test('propose, approve exact key and reopen media relinks while a lossless handle trim rebases only the source origin',
  {timeout:420000},t=>{
  if(!ready())return t.skip('FFmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-relink-clip-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const otio=optional(python(),['-c','import opentimelineio']);
  const f=input(dir,Array.from({length:N},(_,i)=>i),otio);
  const b=mov(dir,'trimmed-handles.mov',f.labels.slice(2,14));
  f.approval.bindings.push({clip:'enter',mode:'native-handles',file:'trimmed-handles.mov',sha256:sha(b)});
  const before=run(dir,f);
  assert.equal(before.status,0,before.stderr);
  const p=JSON.parse(before.stdout);
  assert.equal(p.state,'proposed');assert.equal(p.output,null);assert.ok(!existsSync(join(dir,'fixed')));
  const row=p.changes.find(x=>x.clip==='enter');
  assert.equal(row.evidence.matchingOriginInOriginalFile,2);
  assert.deepEqual(row.evidence.preservedUsedFrames,{original:[4,9],replacement:[2,7]});
  assert.deepEqual([row.before.start,row.after.start,row.after.duration,row.after.availableFrames],[4,2,5,12]);
  assert.equal(p.changes.find(x=>x.clip==='@mix').after.target,'edit-mix.wav');
  if(otio)assert.deepEqual([p.actualOpenTimelineIO.relinkedClips,p.actualOpenTimelineIO.frames],[3,9]);
  else t.diagnostic('Official OTIO not installed; portable file and relink math tested separately');
  const stale=run(dir,f,{apply:'c'.repeat(64)});
  assert.equal(stale.status,1);assert.match(stale.stderr,/stale or does not bind/);
  assert.ok(!existsSync(join(dir,'fixed')));
  const ok=run(dir,f,{apply:p.approvalKey});
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(JSON.parse(ok.stdout).state,'applied');
  const editable=join(dir,'fixed','edit.otio'),fixed=JSON.parse(readFileSync(editable));
  assert.equal(sha(readFileSync(editable)),p.repairedOTIOSha256);
  const view=fixed.tracks.children[0];
  assert.deepEqual(view.markers,f.old.tracks.children[0].markers);
  const targets=fixed.tracks.children.flatMap(x=>x.children).map(x=>x.media_references.DEFAULT_MEDIA.target_url);
  assert.ok(targets.every(x=>existsSync(join(dir,'fixed',x))));
  assert.equal(view.children[0].source_range.start_time.value,2);
  const out=ff(['-i',join(dir,'fixed',targets[0]),'-vf','select=between(n\\,2\\,6)','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  sameData(out,Buffer.concat([4,5,6,7,8].map(rgb)));
  assert.equal(sha(readFileSync(join(dir,'current.otio'))),f.approval.currentSha256);
  assert.ok(!readFileSync(join(dir,'fixed','relink-proof.json'),'utf8').includes('previous-local-editor'));
  const protectedAgain=run(dir,f,{apply:p.approvalKey});
  assert.equal(protectedAgain.status,1);assert.match(protectedAgain.stderr,/fresh simple local directory/);
});

test('rejects creative drift, nonidentical copy, incomplete handles and ambiguous repeated frames without a repair',
  {timeout:420000},t=>{
  if(!ready())return t.skip('FFmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-relink-refuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const f=input(dir,Array.from({length:N},(_,i)=>i),false);
  function no(f,opts,why){
    const r=run(dir,f,opts);assert.equal(r.status,1,r.stdout+r.stderr);assert.match(r.stderr,why);
    assert.ok(!existsSync(join(dir,'fixed')));
  }
  const clipped=mov(dir,'missing-head.mov',f.labels.slice(5,14));
  const scoped=structuredClone(f.approval);
  scoped.bindings.push({clip:'enter',mode:'native-handles',file:'missing-head.mov',sha256:sha(clipped)});
  no(f,{spec:scoped},/remove frames used by the authored edit/);
  const creative=structuredClone(f.doc);
  creative.tracks.children[0].children[0].source_range.duration.value=4;
  const creativeSpec=structuredClone(scoped);creativeSpec.currentSha256=sha(json(creative));
  no(f,{doc:creative,spec:creativeSpec},/other editorial changes/);
  const wrong=structuredClone(f.approval);wrong.bindings.push({clip:'enter',mode:'bundled'});
  wrong.bindings.find(b=>b.clip==='park').file='missing-head.mov';
  wrong.bindings.find(b=>b.clip==='park').sha256=sha(clipped);
  no(f,{spec:wrong},/exact-copy must be byte-identical/);
  const cycle=input(dir,Array.from({length:N},(_,i)=>i%2),false);
  const repeated=mov(dir,'ambiguous.mov',cycle.labels.slice(2,12));
  cycle.approval.bindings.push({clip:'enter',mode:'native-handles',file:'ambiguous.mov',sha256:sha(repeated)});
  no(cycle,{},/one unique contiguous source window/);
});

test('real disconnected MCP scopes explicit repairs but reports no verification or approval',{timeout:300000},async t=>{
  const id='auteur-relink-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'relinkClinic.plan'});assert.match(h.content[0].text,/stale or missing OTIO links/);
  const r=await client.call('run',{code:'const p=relinkClinic.plan({format:"auteur.relink-clinic/1",archiveSha256:"a".repeat(64),'+
    'currentSha256:"b".repeat(64),bindings:[{clip:"enter",mode:"bundled"}]});return [p.state,p.filesRead,p.approvalKey,p.gameVerified];'});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",false,null,null\]/);
});
