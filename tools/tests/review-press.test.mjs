import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { createHash,randomUUID } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { install } from '../../mcp/lang/modules/review_press.mjs';
import { packDeliveryBag } from '../post/pack-delivery-bag.mjs';
import { reopenReviewDesk } from '../post/reopen-review-bag.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/review-press.mjs',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
const renderRate='30000/1001',sourceRate='24000/1001',W=64,H=40;
const tempo=(q)=>q.split('/').map(Number).reduce((a,b)=>a/b);
const order=[['A',2],['A',3],['A',4],['A',5],['B',1],['B',2],['B',4],['B',5],['B',7],['B',5],['B',5],['B',5]];
function plan(){
  return {format:'auteur.review-press/1',revision:'preview-07',rate:renderRate,transfer:'srgb',fadeMs:0,
    turnover:{format:'auteur.editorial-turnover/1',name:'Night station',globalStartFrame:100,placeholders:true,
      edit:{fps:tempo(renderRate),sources:{wide:{fps:tempo(renderRate),frames:14},detail:{fps:tempo(sourceRate),frames:24}},
        segments:[{id:'arrive',source:'wide',outputFrames:4,pins:[{at:0,frame:2},{at:4,frame:6}]},
          {id:'turn',source:'detail',outputFrames:5,pins:[{at:0,frame:11},{at:5,frame:19}]},
          {id:'hold',source:'detail',outputFrames:3,holdFrame:15}]}}};
}
function bytes(args,options={}){
  const r=spawnSync(args[0],args.slice(1),{timeout:300000,maxBuffer:16*1024*1024,...options});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
const ff=(args,opt)=>bytes(['ffmpeg','-hide_banner','-v','error','-nostdin',...args],opt);
const probe=(args,opt)=>JSON.parse(bytes(['ffprobe','-v','error','-of','json',...args],opt).toString('utf8'));
const maybe=(c,flag='-version')=>!spawnSync(c,[flag],{timeout:300000}).error;
function rgb(name,i,[w,h]=[W,H]){
  const b=Buffer.alloc(w*h*3),code=name==='A'?21:151;
  for(let n=0;n<w*h;n++){
    b[n*3]=code+4*i;
    b[n*3+1]=(31+i*3+n%w)&255;
    b[n*3+2]=(73+n%11+i)&255;
  }
  return b;
}
function makeSource(dst,name,rate,{vfr=false,yuv=false,raster=[W,H]}={}){
  const data=Buffer.concat(Array.from({length:14},(_,i)=>rgb(name,i,raster)));
  const [num]=rate.split('/');
  ff(['-f','rawvideo','-pixel_format','rgb24','-video_size',raster.join('x'),'-framerate',rate,'-i','pipe:0',
    ...(vfr?['-vf',"setpts=PTS+if(eq(N\\,3)\\,0.25\\,0)/TB",'-fps_mode','vfr','-enc_time_base','1/'+num]:[]),
    ...(yuv?['-vf','scale=out_color_matrix=bt709:in_range=pc:out_range=tv,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
      '-c:v','libx264','-preset','ultrafast','-crf','0','-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709','-movflags','+write_colr','-color_range','tv','-colorspace','bt709',
      '-color_primaries','bt709','-color_trc','bt709']:['-c:v','png','-pix_fmt','rgb24']),
    '-threads:v','1','-video_track_timescale',num,'-f','mov',dst],{input:data});
}
function localWave(path,n,value){
  // Independent RIFF writer. Sound is constant within each source's trim so
  // any false boundary, varispeed bleed, source swap or hold won't be masked.
  const b=Buffer.alloc(44+4*n);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);
  b.writeUInt32LE(48000,24);b.writeUInt32LE(192000,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(4*n,40);
  for(let i=0;i<n;i++){b.writeInt16LE(value,44+4*i);b.writeInt16LE(-value,46+4*i);}
  writeFileSync(path,b);
}
function assets(dir,{wideVfr=false,yuv=false}={}){
  makeSource(join(dir,'wide.mov'),'A',renderRate,{vfr:wideVfr,yuv});
  makeSource(join(dir,'detail.mov'),'B',sourceRate,{yuv});
  localWave(join(dir,'wide.wav'),30000,6480);
  localWave(join(dir,'detail.wav'),30000,-8920);
  const mk=(file,x={})=>({file,sha256:sha(readFileSync(join(dir,file))),...x});
  const m={plan:plan(),sources:{
    wide:{picture:mk('wide.mov',{rate:renderRate,encoding:yuv?'bt709-limited':'full-rgb'}),sound:mk('wide.wav')},
    detail:{picture:mk('detail.mov',{rate:sourceRate,sourceFrame0:10,encoding:yuv?'bt709-limited':'full-rgb'}),
      sound:mk('detail.wav',{firstSample:19500})}
  }};
  if(yuv)m.plan.transfer='rec709';
  return m;
}
function run(dir,spec,out='review.tar'){
  const file=join(dir,'review.json');
  writeFileSync(file,JSON.stringify(spec));
  return spawnSync(process.execPath,[cli,'--spec',file,'--out',join(dir,out)],{encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024});
}
const verifyTar=String.raw`
import sys, json, tarfile, hashlib
from pathlib import Path
src, target = map(Path, sys.argv[1:3])
target.mkdir()
with tarfile.open(src, 'r:') as t:
    for m in ['manifest-sha256.txt','tagmanifest-sha256.txt']:
        for row in t.extractfile(m).read().decode('ascii').splitlines():
            h, name = row.split('  ',1)
            assert hashlib.sha256(t.extractfile(name).read()).hexdigest() == h, name
    files = [m.name for m in t if m.name.startswith('data/')]
    assert all('/../' not in n and not n.startswith('/') and t.getmember(n).isreg() for n in files)
    for n in files:
        p = target / n.removeprefix('data/')
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_bytes(t.extractfile(n).read())
    (target / 'graph.json').write_bytes(t.extractfile('auteur-graph.json').read())
    print(json.dumps(files))
`;
const verifyOtio=String.raw`
import sys, json
from pathlib import Path
import opentimelineio as otio
p=Path(sys.argv[1])
timeline=otio.adapters.read_from_file(str(p))
shots=[c for c in timeline.video_tracks()[0]]
audio=[c for c in timeline.audio_tracks()[0]]
assert len(shots)==3 and len(audio)==1
for clip in shots+audio:
    path=p.parent / clip.media_reference.target_url
    assert path.is_file() and path.stat().st_size>0
print(json.dumps(dict(durations=[round(c.duration().rescaled_to(30000/1001).value,7) for c in shots],
    first=shots[0].source_range.start_time.value, globalStart=timeline.global_start_time.value,
    refs=[c.media_reference.target_url for c in shots+audio],
    audioFrames=round(audio[0].duration().rescaled_to(30000/1001).value,7))))
`;

test('portable plan links authored native/retimed/held owners and exact rational PCM cuts',()=>{
  const host=install({GtaError:Error}),x=host.globals.reviewPress.plan(plan());
  assert.deepEqual(x.shots.map(s=>s.mode),['native','retime','hold']);
  assert.deepEqual([x.clock.contentSamples,x.clock.containerSamples],[19219,19220]);
  assert.deepEqual(host.globals.reviewPress.frames(x,3,7).rows.map(r=>[r.outFrame,r.source,r.sourceFrame,r.pcm[0]]),
    [[3,'wide',5,4805],[4,'detail',11,6406],[5,'detail',12,8008],[6,'detail',14,9610],
      [7,'detail',15,11211],[8,'detail',17,12813],[9,'detail',15,14414]]);
  assert.equal(x.mediaVerified,null);assert.equal(x.gameVerified,null);
  x.shots[0].atFrame=999;assert.equal(host.local(x).shots[0].atFrame,0);
  assert.throws(()=>host.globals.reviewPress.frames({...x},0,2),/original plan/);
  const p=plan();p.turnover.media={wide:{file:'fake.mov'}};
  assert.throws(()=>host.globals.reviewPress.plan(p),/fields/);
});

test('one CLI creates a playable frame/sample-proven MOV, native/retimed OTIO and independently checked BagIt',
  {timeout:300000},t=>{
  for(const name of ['ffmpeg','ffprobe',python()])if(!maybe(name,name===python()?'--version':'-version'))return t.skip(name+' unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-review-press-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const m=assets(dir),r=run(dir,m);
  assert.equal(r.status,0,r.stderr);
  const result=JSON.parse(r.stdout),archive=join(dir,'review.tar'),opened=join(dir,'opened');
  assert.equal(result.state,'packed-verified-media');
  assert.equal(result.mediaVerified,true);assert.equal(result.sourceSyncVerified,null);assert.equal(result.gameVerified,null);
  assert.equal(result.sha256,sha(readFileSync(archive)));
  const contents=JSON.parse(bytes([python(),'-c',verifyTar,archive,opened]).toString('utf8'));
  assert.ok(contents.includes('data/edit.otio')&&contents.includes('data/review.mov')&&contents.includes('data/technical-proof.json'));
  for(const a of result.artifactRefs){
    const file=a.role==='delivery-bag'?archive:join(opened,a.path);
    assert.equal(a.sha256,sha(readFileSync(file)));
    assert.equal(a.bytes,readFileSync(file).length);
  }
  const doc=name=>JSON.parse(readFileSync(join(opened,name),'utf8'));
  const proof=doc('technical-proof.json'),graph=doc('graph.json');
  assert.deepEqual(graph.evidence.map(e=>e.claim),['decoded-review-frame-and-PCM-closure']);
  assert.equal(graph.evidence[0].subjectSha256,proof.sha256);
  assert.deepEqual(graph.evidence[0].boundInputSha256,proof.inputSha256);
  assert.deepEqual(proof.cutAudioSpans.map(s=>[s.fromSample,s.toSample,s.policy]),
    [[0,6406,'source-synchronous-varispeed'],[6406,14414,'source-synchronous-varispeed'],[14414,19219,'silence']]);
  assert.equal(proof.explicitTerminalSilenceSamples,1);
  assert.deepEqual(proof.exactFrames.map(f=>[f.source==='wide'?'A':'B',f.fileFrame]),order);
  const decode=(file)=>ff(['-i',file,'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  const final=join(opened,'review.mov'),expect=Buffer.concat(order.map(([name,j])=>rgb(name,j)));
  sameData(decode(final),expect);
  assert.deepEqual(proof.exactFrames.map(f=>f.sha256RGB),order.map(([name,j])=>sha(rgb(name,j))));
  for(const [i,d] of proof.derivatives.entries()){
    const segment=i===0?order.slice(4,9):order.slice(9);
    sameData(decode(join(opened,d.path)),Buffer.concat(segment.map(([name,j])=>rgb(name,j))));
  }
  const meta=probe(['-show_entries','stream=codec_name,avg_frame_rate,color_transfer,color_primaries,start_pts,time_base,duration_ts',final]).streams;
  assert.equal(meta.length,2);
  assert.deepEqual(meta[0],{codec_name:'png',color_transfer:'iec61966-2-1',color_primaries:'bt709',
    avg_frame_rate:renderRate,time_base:'1/30000',start_pts:0,duration_ts:12012});
  assert.deepEqual(meta[1],{codec_name:'pcm_s16le',avg_frame_rate:'0/0',time_base:'1/48000',start_pts:0,duration_ts:19220});
  const pcm=ff(['-i',final,'-map','0:a:0','-f','s16le','pipe:1']);
  assert.equal(pcm.length,19220*4);
  for(let i=0;i<19220;i++){
    const expected=i<6406?6480:i<14414?-8920:0;
    assert.equal(pcm.readInt16LE(i*4),expected);
    assert.equal(pcm.readInt16LE(i*4+2),-expected||0);
  }
  const ot=doc('edit.otio');
  assert.equal(ot.tracks.children[0].children[0].source_range.start_time.value,2);
  assert.equal(ot.tracks.children[0].children[1].source_range.start_time.value,0);
  assert.equal(ot.tracks.children[0].children[1].metadata.auteur.preconformedDeclared,true);
  const reader=spawnSync(python(),['-c',verifyOtio,join(opened,'edit.otio')],{encoding:'utf8',timeout:300000});
  if(reader.status!==0)assert.match(reader.stderr,/No module named 'opentimelineio'/);
  else assert.deepEqual(JSON.parse(reader.stdout),{durations:[4,5,3],first:2,globalStart:100,
    refs:['takes/picture-01.mov','prepared/segment-01.mov','prepared/segment-02.mov','edit-mix.wav'],audioFrames:12});
  if(reader.status!==0)t.diagnostic('OpenTimelineIO unavailable; exact playable media and links checked independently');

  // Alter only a claimed output frame fingerprint and re-hash the mutated receipt:
  // digest-only packaging is not enough for Review Press evidence.
  const bytesBy=Object.fromEntries(graph.files.map(f=>[f.path,readFileSync(join(opened,f.path))]));
  proof.exactFrames[4].sha256RGB='a'.repeat(64);
  bytesBy['technical-proof.json']=Buffer.from(JSON.stringify(proof));
  const graphEntries=graph.files.map(x=>({id:x.id,role:x.role,file:x.path,path:x.path,dependsOn:x.dependsOn,
    sha256:sha(bytesBy[x.path]),...(x.evidence?{evidence:x.evidence}:{})}));
  const stopped=packDeliveryBag({format:'auteur.delivery-bag/1',title:graph.title,revision:graph.revision,
    intent:'technical-review',requiredRoles:graph.requiredRoles,entries:graphEntries},p=>bytesBy[p]);
  assert.equal(stopped.data,null);assert.match(JSON.stringify(stopped.report.issues),/invalid-or-failed-technical-receipt/);
});

test('stale, unavailable, wrongly tagged and irregular media cannot produce an export',
  {timeout:300000},t=>{
  for(const name of ['ffmpeg','ffprobe'])if(!maybe(name))return t.skip(name+' unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-review-press-refuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const m=assets(dir);
  const rejects=(spec,why)=>{
    const target='blocked.tar',r=run(dir,spec,target);
    assert.equal(r.status,1,r.stdout+r.stderr);assert.match(r.stderr,why);assert.ok(!existsSync(join(dir,target)));
  };
  const stale=structuredClone(m);stale.sources.wide.picture.sha256='f'.repeat(64);
  rejects(stale,/source hash mismatch/);
  const missing=structuredClone(m);delete missing.sources.detail.sound;
  rejects(missing,/moving source needs sound/);
  const encoding=structuredClone(m);encoding.sources.wide.picture.encoding='bt709-limited';
  rejects(encoding,/encoding disagrees/);
  const outside=structuredClone(m);outside.sources.wide.picture.file='../take.mov';
  rejects(outside,/explicit local/);
  const short=structuredClone(m);short.sources.detail.picture.sourceFrame0=14;
  rejects(short,/source picture exceeds the authored source extent/);
  rmSync(join(dir,'wide.mov'));makeSource(join(dir,'wide.mov'),'A',renderRate,{vfr:true});
  const nonlinear=structuredClone(m);nonlinear.sources.wide.picture.sha256=sha(readFileSync(join(dir,'wide.mov')));
  rejects(nonlinear,/frame rate does not match|irregular frame time|ordinary video track/);
});

test('real disconnected MCP discovers Review Press and shows exact cut owners with no game calls',
  {timeout:300000},async t=>{
  const id='auteur-review-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'reviewPress.plan'});
  assert.match(h.content[0].text,/concrete review-film contract/);
  const r=await client.call('run',{code:'const p=reviewPress.plan('+JSON.stringify(plan())+');'+
    'const f=reviewPress.frames(p,3,2);return [p.state,p.mediaVerified,f.rows.map(r=>[r.source,r.sourceFrame,r.pcm[0]]),p.gameVerified];'});
  const txt=r.content.find(v=>v.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",null,\[\["wide",5,4805\],\["detail",11,6406\]\],null\]/);
});


async function cameraHandoff(raster){
  try{
    const cam=await import('../../mcp/lang/modules/camera_editorial.mjs');
    const ws=await Promise.all(['coverage','playblast','reframe_track','edit_time','animatic'].map(x=>import('../../mcp/lang/modules/'+x+'.mjs')));
    const globals={},s={images:[]};
    for(const i of [cam,...ws])Object.assign(globals,i.install({GtaError:Error,globals,s}).globals);
    const p=globals.cameraEditorial.plan({
      name:'One shared lens take',fps:24,frames:14,
      boxes:{case:{pos:[0,0,1.3],min:[-.25,-.2,-.25],max:[.25,.2,.25]}},
      cameras:{front:{pos:[0,-6,1.3],target:[0,0,1.3],fov:48}},
      beats:[{id:'walkIn',atFrame:0,roles:['case'],cues:[{id:'notice',frame:3}]},
        {id:'meet',atFrame:7,roles:['case'],cues:[{id:'door',frame:10}]}],
      formats:{review:{raster}}
    });
    assert.equal(p.state,'planned',JSON.stringify(p));
    return {real:true,doc:globals.cameraEditorial.handoff(p)};
  }catch(e){
    if(e.code!=='ERR_MODULE_NOT_FOUND'||!e.message.includes('/camera_editorial.mjs'))throw e;
  }
  // Frozen shape of the public camera contract lets the review-only patch be
  // tested alone. The real planner is exercised whenever its module is present.
  const ranges=[['walkIn',0,7,'notice',3],['meet',7,14,'door',10]];
  const edit={fps:24,sources:{walkIn:{fps:24,frames:14},meet:{fps:24,frames:14}},
    segments:ranges.map(([id,a,b],i)=>({id,source:id,outputFrames:b-a,...(i?{join:'cut'}:{}),
      pins:[{at:0,frame:a},{at:b-a,frame:b}]})),
    beats:ranges.map(([segment,, ,id,f])=>({id,segment,atFrame:f,sourceFrame:f}))};
  const name='One shared lens take';
  return {real:false,doc:{format:'auteur.camera-editorial/1',name,source:'authored-camera-editorial-proxy',
    visualConfirmed:null,mediaVerdict:null,packageKey:'a'.repeat(64),clock:{fps:24,frames:14,sourceFrameZero:0},
    formats:[{id:'review',raster,aspect:raster[0]/raster[1]}],
    shots:ranges.map(([id,a,b,c,f])=>({id,source:id,atFrame:a,endFrame:b,camera:'front',roles:['case'],
      cues:[{id:c,frame:f}]})),edit,turnover:{format:'auteur.editorial-turnover/1',name,edit,placeholders:true}}};
}

test('camera-native shot aliases share one BT.709 delivery plate, with separately verified copyable captions',{timeout:300000},async t=>{
  for(const name of ['ffmpeg','ffprobe',python()])if(!maybe(name,name===python()?'--version':'-version'))return t.skip(name+' unavailable');
  const enc=ff(['-encoders']).toString('utf8');
  if(!/\blibx264\b/.test(enc))return t.skip('FFmpeg libx264 unavailable for independent source fixture');
  const raster=[160,120],dir=mkdtempSync(join(tmpdir(),'auteur-review-camera-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const handoff=await cameraHandoff(raster);
  if(!handoff.real)t.diagnostic('camera module not present in isolated review patch: portable contract fixture');
  const camera=handoff.doc;
  makeSource(join(dir,'camera.mov'),'A','24/1',{yuv:true,raster});
  localWave(join(dir,'camera.wav'),28000,4250);
  const a={picture:{file:'camera.mov',rate:'24/1',encoding:'bt709-limited',sha256:sha(readFileSync(join(dir,'camera.mov')))},
    sound:{file:'camera.wav',sha256:sha(readFileSync(join(dir,'camera.wav')))}};
  const p={revision:'camera-01',rate:'24/1',transfer:'rec709',deliveryFormat:'review',fadeMs:0,captions:{
    sourceCues:[{id:'shown',source:'walkIn',from:1,to:5,text:'Box & key',kind:'visual'}],
    editCues:[{id:'sound',from:8,to:13,text:'(Door)',kind:'sound'}],
    layout:{style:{maxGlyphPx:4,linePx:10,padPx:2,gapPx:0,minReadMs:0,maxCps:60},
      slots:[{id:'bottom',center:.5,top:.81,width:.8},{id:'top',center:.5,top:.1,width:.8,penalty:1}],
      protect:[{id:'case',boxes:[{atMs:0,rect:[.1,.77,.9,.95]},{atMs:600,rect:[.1,.77,.9,.95]}]}]}
  }};
  const spec={plan:p,camera,sources:{walkIn:a,meet:structuredClone(a)}};
  const plan=install({GtaError:Error}).globals.reviewPress.fromCamera(camera,p);
  assert.equal(plan.camera.upstreamPackageKey,camera.packageKey);
  assert.deepEqual(plan.shots.map(s=>s.mode),['native','native']);
  assert.equal(plan.captionPlan.outputCues,2);
  const r=run(dir,spec,'camera-review.tar');
  assert.equal(r.status,0,r.stderr);
  const out=JSON.parse(r.stdout),archive=join(dir,'camera-review.tar'),opened=join(dir,'opened');
  const files=JSON.parse(bytes([python(),'-c',verifyTar,archive,opened]).toString('utf8'));
  assert.equal(files.filter(k=>/takes\/picture-/.test(k)).length,1);
  assert.equal(files.filter(k=>/takes\/sound-/.test(k)).length,1);
  assert.ok(files.includes('data/captions.vtt'));assert.ok(files.includes('data/camera-handoff.json'));
  const load=(x)=>JSON.parse(readFileSync(join(opened,x),'utf8'));
  assert.equal(sha(readFileSync(join(opened,'camera-handoff.json'))),plan.camera.manifestSha256);
  const review=join(opened,'review.mov'),sidecar=join(opened,'captions.vtt'),proof=load('technical-proof.json');
  assert.deepEqual(proof.exactFrames.map(q=>q.fileFrame),Array.from({length:14},(_,i)=>i));
  assert.deepEqual(proof.exactFrames.filter(q=>q.outFrame===6||q.outFrame===7).map(q=>q.source),['walkIn','meet']);
  assert.deepEqual(load('edit.otio').tracks.children[0].children.map(c=>c.media_references.DEFAULT_MEDIA.target_url),
    ['takes/picture-00.mov','takes/picture-00.mov']);
  assert.equal(probe(['-select_streams','v','-show_entries','stream=color_transfer,color_primaries',review]).streams[0].color_transfer,'bt709');
  const clip=join(dir,'camera.mov');
  const independent=ff(['-i',clip,'-map','0:v:0','-vf','scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+bitexact+full_chroma_int',
    '-filter_threads','1','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  const actual=ff(['-i',review,'-map','0:v:0','-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  sameData(actual,independent);
  const vtt=readFileSync(sidecar,'utf8');
  assert.match(vtt,/00:00:00\.042 --> 00:00:00\.208 line:10%/);
  assert.match(vtt,/Box &amp; key/);
  assert.match(vtt,/00:00:00\.333 --> 00:00:00\.542 line:10%/);
  assert.match(vtt,/\(Door\)/);
  assert.deepEqual(load('caption-proof.json').cues.map(c=>[c.startMs,c.endMs,c.slot]),[[42,208,'top'],[333,542,'top']]);
  assert.equal(load('caption-proof.json').reviewSha256,out.artifactRefs.find(q=>q.role==='review-video').sha256);
  assert.equal(load('caption-proof.json').transcriptVerified,null);
  assert.equal(load('caption-proof.json').rendered,null);
  assert.ok(load('graph.json').evidence.some(e=>e.claim==='timed-authored-webvtt-mux-readable-sidecar'));

  const graph=load('graph.json');
  const bytesBy=Object.fromEntries(graph.files.map(f=>[f.path,readFileSync(join(opened,f.path))]));
  const captions=load('caption-proof.json');
  captions.cues[0].startMs++;
  bytesBy['caption-proof.json']=Buffer.from(JSON.stringify(captions));
  const graphEntries=graph.files.map(x=>({id:x.id,role:x.role,file:x.path,path:x.path,dependsOn:x.dependsOn,
    sha256:sha(bytesBy[x.path]),...(x.evidence?{evidence:x.evidence}:{})}));
  const stopped=packDeliveryBag({format:'auteur.delivery-bag/1',title:graph.title,revision:graph.revision,
    intent:'technical-review',requiredRoles:graph.requiredRoles,entries:graphEntries},p=>bytesBy[p]);
  assert.equal(stopped.data,null);
  assert.match(JSON.stringify(stopped.report.issues),/caption-cue-or-review-clock-mismatch/);

  const reopened=reopenReviewDesk({format:'auteur.review-desk/1',
    archiveSha256:out.sha256,packageKey:out.packageKey,requireSubtitles:true,requireCameraHandoff:true},readFileSync(archive)).report;
  assert.equal(reopened.checked.cameraHandoffVerified,true);
  assert.deepEqual(reopened.links.map(x=>[x.target,x.startFrame]),[['takes/picture-00.mov',0],['takes/picture-00.mov',7]]);
  assert.equal(reopened.checked.subtitles.cues,2);
  assert.equal(reopened.checked.pictureFrames,14);
  const stale=structuredClone(spec);stale.camera.shots[0].cues[0].frame=4;
  const no=run(dir,stale,'stale-camera.tar');
  assert.equal(no.status,1);assert.match(no.stderr,/cue frames no longer match/);assert.ok(!existsSync(join(dir,'stale-camera.tar')));
  const blocked=structuredClone(spec);
  blocked.plan.captions.layout.slots=blocked.plan.captions.layout.slots.filter(q=>q.id==='bottom');
  const refuse=run(dir,blocked,'occluded-caption.tar');
  assert.equal(refuse.status,1);assert.match(refuse.stderr,/captions do not fit/);assert.ok(!existsSync(join(dir,'occluded-caption.tar')));
  const wrongRaster=structuredClone(spec);wrongRaster.camera.formats[0].raster=[158,120];
  const noRaster=run(dir,wrongRaster,'wrong-raster.tar');
  assert.equal(noRaster.status,1);assert.match(noRaster.stderr,/selected camera deliverable raster/);
});
