import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,copyFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inflateSync,crc32} from 'node:zlib';
import {plateMatchPlan} from '../../mcp/lang/modules/plate_match.mjs';
import {exportEditorialOtio} from '../../mcp/lang/modules/turnover.mjs';
import {makePlates,sourcePoints} from './plate-match-fixture.mjs';
import { sameData } from '../lib/same-data.mjs';

const root=resolve(fileURLToPath(new URL('../..',import.meta.url))),cli=join(root,'tools/post/match-action-plates.mjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=(d,name)=>JSON.parse(readFileSync(join(d,name),'utf8'));
const temp=fn=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-plate-match-test-'));
  try{return fn(d);}finally{rmSync(d,{recursive:true,force:true});}
};
const invoke=(d,prefix)=>spawnSync(process.execPath,[cli,'--spec',join(d,'plates.json'),'--name',prefix],
  {cwd:root,encoding:'utf8',timeout:300000,windowsHide:true});
function rectangle(){
  const corners=['nw','ne','se','sw'],checks={off1:[.25,.25],off2:[.75,.76]},make=(phase,trim,window)=>({size:[160,100],rate:[30,1],
    trim,window,anchorFrame:0,frames:Array.from({length:34},(_,frame)=>({frame,points:{nw:[15,14],ne:[135,14],se:[135,86],
      sw:[15,86],off1:[45,32],off2:[105,68.72],body:[60+(frame-phase)*2,49],tip:[74+(frame-phase)*2,49]}}))});
  return {name:'Linear witness',planeM:[4,2],corners,checks,moving:{pivot:'body',tip:'tip',extentM:[.4,.55]},outputRate:[24,1],
    outgoing:make(10,0,[10,10]),incoming:make(12,32,[12,12])};
}
function decodePNG(bytes){
  const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20),blocks=[];
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<bytes.length;){
    const len=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
    assert.equal(crc32(bytes.subarray(i+4,i+8+len)),bytes.readUInt32BE(i+8+len));
    if(type==='IDAT')blocks.push(bytes.subarray(i+8,i+8+len));i+=12+len;
  }
  return {w,h,bytes:inflateSync(Buffer.concat(blocks))};
}
function tile(p,x,y,w,h){
  const b=Buffer.alloc(w*h*3);
  for(let i=0;i<h;i++){
    const start=(y+i)*(p.w*3+1)+1+x*3;
    p.bytes.copy(b,i*w*3,start,start+w*3);
  }
  return b;
}
function decoded(path,w,h){
  const r=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-noautorotate','-i',path,'-map','0:v:0','-an',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],{timeout:300000,maxBuffer:160*w*h*3});
  assert.equal(r.status,0,String(r.stderr));return i=>r.stdout.subarray(i*w*h*3,(i+1)*w*h*3);
}
test('surface registration selects independently sampled coplanar phase, with no manufactured decoder/identity claim',()=>{
  const x=sourcePoints(),p=plateMatchPlan(x);
  assert.equal(p.state,'matched');assert.equal(p.mediaVerified,null);assert.equal(p.visualConfirmed,null);assert.equal(p.identityVerified,null);
  assert.equal(p.selected.outgoingBoundary,18);assert.equal(p.selected.incomingBoundary,23);assert.equal(p.selected.outgoingDisplay,17);
  assert.equal(p.selected.outputFrames,34);assert.equal(p.selected.outputCutFrame,18);
  assert.ok(p.takes.outgoing.fit.witnesses.every(k=>k.errorPx<=1e-5));
  assert.equal(p.selected.metrics.positionUm,0);
  assert.ok(p.selected.metrics.worldAngleMicroDeg<2000000);assert.ok(p.selected.metrics.screenAngleMicroDeg>100000);
  assert.equal(p.rejections['trim-not-on-output-grid'].count,8);
  assert.match(p.matchKey,/^[a-f0-9]{64}$/);
});
test('native faster outgoing frame rate keeps exact source trims but distinguishes exclusive phase and last emitted output sample',()=>{
  const x=rectangle(),p=plateMatchPlan(x);
  assert.equal(p.state,'matched');
  assert.deepEqual(p.selected.outgoingTrim,[0,10]);assert.deepEqual(p.selected.incomingTrim,[12,32]);
  assert.equal(p.selected.outgoingBoundary,10);assert.equal(p.selected.outgoingDisplay,8);assert.equal(p.selected.outputCutFrame,8);
  const ot=exportEditorialOtio({format:'auteur.editorial-turnover/1',name:x.name,edit:p.edit,placeholders:true});
  assert.ok(ot.report.manifest.every(k=>k.mode==='native'));
  assert.deepEqual(ot.report.manifest.map(x=>[x.outputFrames,x.sourceRange]),[[8,[0,10]],[16,[12,32]]]);
});
test('indistinguishable repeated action phases do not pick a trim just because its file index is first',()=>{
  const x=rectangle();
  x.outgoing.rate=[24,1];x.incoming.rate=[24,1];x.outgoing.window=[8,18];x.incoming.window=[8,21];
  x.gates={ambiguityGap:.025};const p=plateMatchPlan(x);
  assert.equal(p.state,'ambiguous');assert.equal(p.reason,'distinct-action-phases-can-match');
  assert.equal(p.selected,null);assert.equal(p.edit,undefined);assert.ok(p.qualifiedPairs>=7);
});
test('fixed source controls and exact native movement steps block a cut rather than hiding drift or a missing phase',()=>{
  const x=sourcePoints();x.outgoing.frames[2].points.nw[0]+=6;
  let p=plateMatchPlan(x);assert.equal(p.state,'blocked');
  assert.equal(p.rejections['control-drift-or-missing'].witness.frame,2);
  const y=sourcePoints();y.incoming.frames[23].points.runner=null;
  p=plateMatchPlan(y);assert.equal(p.state,'blocked');
  assert.ok(p.rejections['missing-or-outside-plane-mark']);
  const z=rectangle();z.outgoing.frames[9].points.body[0]-=5;z.outgoing.frames[9].points.tip[0]-=5;
  p=plateMatchPlan(z);assert.equal(p.state,'blocked');assert.equal(p.rejections['native-motion-reversal'].witness.at,9);
});
test('tampered held-out marker or mirrored plane cannot yield a projected match from the fit corners',()=>{
  const p=plateMatchPlan(sourcePoints('bad-check'));
  assert.equal(p.state,'blocked');assert.equal(p.reason,'plate-calibration-withheld');
  assert.equal(p.takes.incoming.fit.reason,'witness_mismatch');
  assert.equal(p.takes.incoming.fit.witnesses.find(k=>k.id==='cyan').ok,false);
  const mirror=sourcePoints(),w=mirror.incoming.size[0];
  for(const s of mirror.incoming.frames)for(const v of Object.values(s.points))v[0]=w-v[0];
  const q=plateMatchPlan(mirror);
  assert.equal(q.takes.incoming.fit.reason,'folded_or_degenerate_quad');
});
test('use the actual decoded local plates to produce exact rational native trims with independently recoverable pixels and source hashes',()=>temp(d=>{
  const spec=makePlates(d),before=spec.outgoing.file,after=spec.incoming.file;
  const r=invoke(d,'take');assert.equal(r.status,0,r.stderr);
  const p=read(d,'take-report.json'),x=p.selected;
  assert.equal(p.state,'matched');assert.equal(p.source,'decoded-local-rehearsal-plates');assert.equal(p.mediaVerified.sourceClockAndBytes,true);
  assert.equal(p.mediaVerified.editorPlayback,null);assert.equal(p.identityVerified,null);
  assert.equal(x.outgoingBoundary,18);assert.equal(x.incomingBoundary,23);assert.ok(x.metrics.positionUm<10000);
  assert.deepEqual(p.sourceFiles.outgoing.rate,[24000,1001]);assert.deepEqual(p.sourceFiles.incoming.rate,[30000,1001]);
  assert.equal(p.sourceFiles.outgoing.mediaHash,sha(readFileSync(join(d,before))));
  assert.equal(p.sourceFiles.incoming.mediaHash,sha(readFileSync(join(d,after))));
  assert.notEqual(p.sourceFiles.outgoing.mediaHash,p.sourceFiles.incoming.mediaHash);
  assert.ok(p.takes.outgoing.fit.witnesses.every(k=>k.ok&&k.errorPx<.5));
  assert.ok(p.takes.incoming.fit.witnesses.every(k=>k.ok&&k.errorPx<.5));
  assert.deepEqual(x.verifiedControlRanges,{outgoing:[0,21],incoming:[21,43]});
  assert.match(p.sourceEvidenceKey,/^[a-f0-9]{64}$/);assert.notEqual(p.sourceEvidenceKey,p.matchKey);
  const ot=read(d,'take.otio'),clips=ot.tracks.children[0].children,t=ot.metadata.auteur.plateMatch;
  assert.equal(t.sourceEvidenceKey,p.sourceEvidenceKey);assert.equal(t.mediaApproval,null);
  assert.deepEqual(t.sourceClocks.map(k=>[k.rate,k.timeBase,k.firstTimestamp]),[
    [[24000,1001],[1,24000],'0'],[[30000,1001],[1,30000],'0']]);
  assert.deepEqual(clips.map(k=>[k.media_references.DEFAULT_MEDIA.target_url,k.source_range.start_time.value,k.source_range.duration.value]),
    [['wide.mov',0,18],['detail.mov',23,20]]);
  assert.deepEqual(clips.map(k=>k.source_range.start_time.rate),[24000/1001,30000/1001]);
  assert.equal(ot.tracks.children[0].markers[0].marked_range.start_time.value,18);
  const dec=[decoded(join(d,before),160,100),decoded(join(d,after),160,100)];
  for(const [which,indices] of [['displayed',[17,23]],['boundary',[18,23]]]){
    const f=p.evidence[which],bytes=readFileSync(join(d,f.file)),png=decodePNG(bytes);
    assert.deepEqual(f.sourceIndices,indices);
    assert.equal(sha(bytes),f.sha256);
    for(const [i,[ox,oy]] of f.tiles.entries()){
      const native=dec[i](indices[i]),inPair=tile(png,ox,oy,160,100);
      assert.equal(sha(native),f.rawFrameSha256[i]);
      sameData(inPair,native);
    }
  }
  const redo=invoke(d,'take');assert.notEqual(redo.status,0);assert.match(redo.stderr,/overwrite/);
  const M=read(d,'take-measured-points.json');assert.equal(plateMatchPlan(M).matchKey,p.matchKey);
}));
test('independently decoded opposite screen action with valid holdouts and same physical phase is refused; withheld mismatch and duplicate marks also block',()=>{
  for(const kind of ['reverse','bad-check','double','drift'])temp(d=>{
    makePlates(d,kind);
    const r=invoke(d,'bad');assert.equal(r.status,2,r.stderr);
    const p=read(d,'bad-report.json');assert.equal(p.state,'blocked');
    assert.equal(p.selected,null);assert.equal(p.evidence,null);assert.equal(existsSync(join(d,'bad.otio')),false);
    assert.equal(existsSync(join(d,'bad-display.png')),false);
    if(kind==='reverse'){
      assert.ok(p.takes.incoming.fit.witnesses.every(k=>k.ok));
      assert.ok(p.nearestRejected.metrics.positionUm<10000);
      assert.ok(p.nearestRejected.metrics.screenAngleMicroDeg>160000000);
      assert.deepEqual(p.nearestRejected.errors,['screen-direction']);
    }
    if(kind==='bad-check')assert.equal(p.takes.incoming.fit.reason,'witness_mismatch');
    if(kind==='double')assert.ok(p.measurementNotes[1].issues.some(x=>x.frame===23&&x.id==='runner'&&x.reason==='multiple-or-fragmented-markers'));
    if(kind==='drift')assert.equal(p.rejections['control-drift-or-missing'].witness.frame,2);
  });
});
test('same-byte duplicate and a mismatched declared native rate cannot create a linked draft',()=>temp(d=>{
  const q=makePlates(d);copyFileSync(join(d,'wide.mov'),join(d,'copy.mov'));
  q.incoming.file='copy.mov';q.incoming.rate=[24000,1001];q.incoming.trim=34;
  writeFileSync(join(d,'plates.json'),JSON.stringify(q));
  const dupe=invoke(d,'same');assert.equal(dupe.status,1);assert.match(dupe.stderr,/byte-identical/);
  q.incoming.file='detail.mov';q.incoming.trim=43;q.incoming.rate=[2997,100];
  writeFileSync(join(d,'plates.json'),JSON.stringify(q));
  const rate=invoke(d,'rate');assert.equal(rate.status,1);assert.match(rate.stderr,/rate does not match/);
  assert.equal(existsSync(join(d,'same.otio')),false);assert.equal(existsSync(join(d,'rate.otio')),false);
}));
test('fresh disconnected public MCP discovers the supplied-media workflow and runs the same exact planar native-trim solver',{timeout:300000},async()=>{
  const id='auteur-plate-match-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\\\\\.\\\\pipe\\\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const goal='Match on action across two independent supplied camera plates using colored stage markers and native cuts.';
    const help=await call('help',{goal});
    assert.match(help.content[0].text,/plateMatch\.plan/);assert.match(help.content[0].text,/Offline production leads/);
    const input=sourcePoints(),r=await call('run',{code:'const p=plateMatch.plan('+JSON.stringify(input)+');'+
      'return {state:p.state,source:p.source,verified:p.mediaVerified,key:p.matchKey,cut:[p.selected.outgoingBoundary,p.selected.incomingBoundary],'+
      'edit:JSON.stringify(p.edit)};'}),text=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,text);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(text);
    assert.ok(m,text);const v=JSON.parse(m[1]);
    assert.deepEqual(v.cut,[18,23]);assert.equal(v.state,'matched');assert.equal(v.verified,null);
    assert.equal(v.key,plateMatchPlan(input).matchKey);
    const ot=exportEditorialOtio({format:'auteur.editorial-turnover/1',name:input.name,edit:JSON.parse(v.edit),placeholders:true});
    assert.deepEqual(ot.report.manifest.map(k=>[k.mode,k.sourceRange]),[['native',[0,18]],['native',[23,43]]]);
  }finally{close();}
});
