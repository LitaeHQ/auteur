import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createSplitEdit} from '../../mcp/lang/modules/split_edit.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';
import {cameraFixture} from './split-edit-fixture.mjs';

const make=()=>{const s={images:[]};return {s,...createSplitEdit({GtaError:Error,s})};};
const sha=b=>createHash('sha256').update(b).digest('hex');
function rgbPng(b){
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];
  assert.equal(b[25],6);
  for(let i=8;i<b.length;){
    const len=b.readUInt32BE(i),e=i+8+len;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(b.toString('ascii',i+4,i+8)==='IDAT')parts.push(b.subarray(i+8,e));
    i=e+4;
  }
  const inbuf=inflateSync(Buffer.concat(parts)),out=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++){
    const a=y*(4*w+1);assert.equal(inbuf[a],0);
    for(let x=0;x<w;x++){
      const i=a+1+x*4;assert.equal(inbuf[i+3],255);inbuf.copy(out,3*(y*w+x),i,i+3);
    }
  }
  return out;
}
const B=f=>Math.floor(f*48000*1001/30000);
function expectSound(x,seam){
  const A=B(900),count=B(915)-A,
    left=x.media.out.audio,right=x.media.in.audio,
    offsetOut=B(100)-B(900),offsetIn=B(206)-B(906);
  const a=A+offsetOut-left.sample0,b=A+seam+offsetIn-right.sample0;
  return Buffer.concat([left.bytes.subarray(a*4,(a+seam)*4),right.bytes.subarray(b*4,(b+count-seam)*4)]);
}
function expectPicture(x){
  const source=(s,f)=>x.media[s].pics.find(p=>p.sourceFrame===f).rgb;
  return Array.from({length:15},(_,i)=>i<6?source('out',100+i):source('in',206+i-6));
}
test('J and L splices keep exact nonintegral native picture clock and copy every original sample byte',()=>{
  for(const [kind,id,offset,seam] of [['j','leading_room',-1800,7809],['l','outgoing_tail',1700,11309]]){
    const {api,payload,s}=make(),x=cameraFixture(null,kind),p=api.plan(x.spec);
    assert.equal(p.state,'checked');assert.equal(p.selected,id);assert.equal(p.kind,kind);
    assert.equal(p.audition[0].firstCueFailure,'protected_original_cue_truncated');
    assert.equal(p.independent.firstFailure,null);
    assert.deepEqual(p.clock,{num:30000,den:1001,startFrame:900,exclusiveEnd:915,pictureCut:906,
      sampleRate:48000,sample0:B(900),sampleEnd:B(915),pictureCutSample:B(906)});
    const h=api.handoff(p),d=api.inspect(p,{frame:906});
    assert.equal(h.clock.pictureCutSample-h.clock.sample0,9609);assert.equal(d.seam.offsetSamples,offset);
    assert.equal(h.sound.seamRelativeSample,seam);assert.equal(h.sound.sampleFrames,24024);
    assert.deepEqual(h.sound.spans.map(a=>a.output),[[0,seam],[seam,24024]]);
    assert.equal(h.picture[5].side,'out');assert.equal(h.picture[6].side,'in');assert.equal(h.picture[6].sourceFrame,206);
    assert.equal(h.rateNoConversion,true);assert.equal(p.lipSyncVerified,null);assert.equal(p.executed,false);
    const media=payload(p);assert.deepEqual(media.picture,expectPicture(x));assert.deepEqual(media.pcm,expectSound(x,seam));
    assert.deepEqual(rgbPng(Buffer.from(s.images[0].data,'base64')),expectPicture(x)[6]);
    assert.deepEqual(media.otio.tracks.children.map(x=>[x.kind,x.children.length]),[['Video',2],['Audio',2]]);
    assert.equal(media.otio.tracks.children[1].children[1].source_range.duration.value,24024-seam);
    assert.equal(media.otio.tracks.children[0].markers[0].marked_range.start_time.value,6);
    assert.equal(media.otio.tracks.children[1].markers[0].marked_range.start_time.value,seam);
    assert.equal(media.otio.tracks.children[1].markers[1].marked_range.start_time.value,h.sound.cues[0].projectedOutput[0]);
  }
});
test('held-out delayed room step changes real PCM, but near seam and fit winner remain invariant and no new splice is tried',()=>{
  const {api,payload}=make(),a=cameraFixture(),b=cameraFixture('room'),p=api.plan(a.spec),q=api.plan(b.spec);
  assert.equal(q.selected,p.selected);assert.deepEqual(p.audition,q.audition);
  const i=api.inspect(p,{attach:false}),j=api.inspect(q,{attach:false});
  assert.deepEqual(i.seam.near,j.seam.near);
  assert.deepEqual(i.room[0].levelDeltaDb,[.2243,.89883]);assert.deepEqual(j.room[0].levelDeltaDb,[15.9381,9.48213]);
  assert.equal(q.independent.firstFailure,'withheld_room_level_delta');
  assert.equal(q.state,'blocked');assert.equal(api.handoff(q).state,'blocked');assert.throws(()=>payload(q),/independently checked/);
  const changed=expectSound(b,7809),original=expectSound(a,7809);
  assert.deepEqual(changed.subarray(0,7860*4),original.subarray(0,7860*4));
  assert.notDeepEqual(changed.subarray(7860*4,7947*4),original.subarray(7860*4,7947*4));
  assert.equal(api.plan({...b.spec,options:[b.spec.options[2]]}).state,'checked');
});
test('click, missing protected signal and actual original picture cue are distinct independent failures',()=>{
  const {api}=make(),jump=cameraFixture('jump');
  const q=api.plan({...jump.spec,options:jump.spec.options.slice(0,2)});
  assert.equal(q.state,'blocked');assert.equal(q.audition[1].nearReason,'native_pcm_jump');
  assert.equal(q.independent.room,0);
  for(const [mode,reason] of [['cue','protected_signal_unobserved'],['picture','picture_cue_not_observed']]){
    const p=api.plan(cameraFixture(mode).spec);
    assert.equal(p.state,'blocked');assert.equal(p.selected,'leading_room');
    assert.equal(p.independent.firstFailure,reason);
  }
});
test('sample phase mismatch, partial sample bookends, and differently clocked routes do not silently resample',()=>{
  const {api}=make(),{spec}=cameraFixture();
  const a=structuredClone(spec);a.picture.inStart=205;
  assert.throws(()=>api.plan(a),/phases differ/);
  const b=structuredClone(spec);b.output.exclusiveEnd=914;
  assert.throws(()=>api.plan(b),/exact 48 kHz sample boundaries/);
  const c=structuredClone(spec);c.in.rate=[30,1];
  assert.throws(()=>api.plan(c),/picture clocks differ/);
  const d=structuredClone(spec);d.options[0].offsetSamples=100;
  assert.throws(()=>api.plan(d),/changes direction/);
  const e=structuredClone(spec);e.room[0].after=[16,141];
  assert.throws(()=>api.plan(e),/room after span range/);
});
test('edit receipt pins original picture and audio bytes; detached public clock and diagnostics cannot alter it',()=>{
  const {api}=make(),x=cameraFixture(),p=api.plan(x.spec);
  const key=p.editKey;assert.equal(api.plan({...x.spec,expectedKey:key}).state,'checked');
  assert.equal(api.plan({...cameraFixture('room').spec,expectedKey:key}).reason,'edit_key_mismatch');
  p.clock.sample0=17;p.audition[1].passedFit=false;
  const inspect=api.inspect(p,{attach:false});inspect.room[0].after[0]=10;inspect.seam.near.jump16[0]=3900;
  assert.equal(api.handoff(p).clock.sample0,B(900));
  assert.equal(api.inspect(p,{attach:false}).room[0].after[0],7854);
  assert.notEqual(api.inspect(p,{attach:false}).seam.near.jump16[0],3900);
  assert.throws(()=>api.handoff({...p}),/same-script/);
});
test('explicit supplied split-edit request finds the offline tool and keeps live execution out of scope',()=>{
  const q='Use the supplied stereo PCM and native picture for a checked J-cut, preserving the protected cue.';
  assert.deepEqual(productionClauses(q).flatMap(x=>x.specs.map(r=>r.use)),['splitEdit.plan']);
  assert.equal(productionClauses(q.replace('cue.','cue and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP shows exact original visible frame for both checked and refused J cuts, no game calls',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-witnessed-split-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'room']){
      const x=cameraFixture(mode);
      const code='const p=splitEdit.plan('+JSON.stringify(x.spec)+'); const f=splitEdit.inspect(p,{frame:906});const h=splitEdit.handoff(p);return [p.state,p.reason,h.state,f.seam.relativeSample];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*frozen_splice_failed_independent_witnesses[\s\S]*blocked[\s\S]*7809/:/checked[\s\S]*verified[\s\S]*7809/);
      const images=r.content.filter(c=>c.type==='image');
      assert.equal(images.length,1);assert.deepEqual(rgbPng(Buffer.from(images[0].data,'base64')),expectPicture(x)[6]);
    }
  }finally{close();}
});
function disk(root,mode=null){
  const x=cameraFixture(mode),a=join(root,mode??'pass');mkdirSync(a);
  for(const s of ['out','in']){
    for(const [i,z] of x.spec[s].frames.entries()){
      const n=s+'-'+z.sourceFrame+'.png';
      writeFileSync(join(a,n),x.media[s].pics[i].png);z.pngFile=n;delete z.png;
    }
    const p=s+'.wav';
    writeFileSync(join(a,p),encodeStereoPCM16(x.media[s].audio.bytes,48000));
    x.spec[s].sound.wavFile=p;delete x.spec[s].sound.pcm16le;
  }
  const spec=join(a,'inputs.json');writeFileSync(spec,JSON.stringify(x.spec));return {spec,a,x};
}
function movie(f,kind,index=0){
  const map='0:'+kind+':'+index,args=kind==='v'?['-pix_fmt','rgb24','-threads','1','-f','rawvideo','-']:
    ['-c:a','pcm_s16le','-f','s16le','-'];
  const r=spawnSync('ffmpeg',['-v','error','-i',f,'-map',map,...args],{maxBuffer:2**21});
  assert.equal(r.status,0,r.stderr.toString());return r.stdout;
}
test('independent tool decode and separate linked native picture/audio cuts reconstruct the true review',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-witnessed-split-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/export/export-split-edit.mjs','--spec',spec,'--out',out,'--frame','906'],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.spec,out);
    assert.equal(r.status,0,r.stderr);
    const a=JSON.parse(readFileSync(join(out,'split-timeline.otio'),'utf8')),p=join(out,'split-review.mov');
    const report=JSON.parse(readFileSync(join(out,'report.json'),'utf8')),
      b=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,time_base,start_pts,duration_ts,sample_rate,channels','-of','json',p],{encoding:'utf8'});
    assert.equal(b.status,0,b.stderr);
    const info=JSON.parse(b.stdout).streams;
    assert.deepEqual(info,[{codec_name:'png',codec_type:'video',time_base:'1/30000',start_pts:0,duration_ts:15015},
      {codec_name:'pcm_s16le',codec_type:'audio',sample_rate:'48000',channels:2,time_base:'1/48000',start_pts:0,duration_ts:24024}]);
    const v=movie(p,'v'),pcm=movie(p,'a');
    assert.deepEqual(v,Buffer.concat(expectPicture(good.x)));assert.deepEqual(pcm,expectSound(good.x,7809));
    assert.deepEqual(movie(join(out,'split-stereo.wav'),'a'),pcm);
    assert.equal(report.review.pcmDecodeSha256,sha(pcm));
    for(const [k,stride] of [['Video',120*80*3],['Audio',4]]){
      const samples=[];
      for(const row of a.tracks.children.find(t=>t.kind===k).children){
        const f=movie(join(out,row.media_references.DEFAULT_MEDIA.target_url),k==='Video'?'v':'a'),
          start=row.source_range.start_time.value,count=row.source_range.duration.value;
        samples.push(f.subarray(start*stride,(start+count)*stride));
      }
      assert.deepEqual(Buffer.concat(samples),k==='Video'?v:pcm);
    }
    assert.equal(invoke(good.spec,out).status,2);
    const bad=disk(home,'room'),bin=join(home,'diagnostic'),n=invoke(bad.spec,bin);
    assert.equal(n.status,1,n.stderr);
    assert.equal(JSON.parse(readFileSync(join(bin,'report.json'),'utf8')).plan.independent.firstFailure,'withheld_room_level_delta');
    assert.equal(existsSync(join(bin,'split-review.mov')),false);
    assert.equal(existsSync(join(bin,'split-timeline.otio')),false);
  }finally{rmSync(home,{force:true,recursive:true});}
});
