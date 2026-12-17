import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createCoverageDesk} from '../../mcp/lang/modules/coverage_desk.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {cameraFixture} from './coverage-desk-fixture.mjs';

const make=()=>{const s={images:[]};return {s,...createCoverageDesk({GtaError:Error,s})};};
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
const wanted=(x)=>Array.from({length:12},(_,i)=>x.originals[i>=4&&i<8?'reaction':'wide'][i+2].rgb);
function sample(raw,rgb,w,h){
  let x=0,y=0,count=0;
  for(let i=0;i<w*h;i++)if(raw[i*3]===rgb[0]&&raw[i*3+1]===rgb[1]&&raw[i*3+2]===rgb[2]){
    x+=(i%w)+.5;y+=Math.floor(i/w)+.5;count++;
  }
  return count?{xy:[x/count,y/count],count}:null;
}
test('real native angle cut selection obeys held beats and rejects the cheap 180° reverse direction',()=>{
  const {s,api,media}=make(),x=cameraFixture(),p=api.plan(x.spec);
  assert.equal(p.state,'checked');assert.deepEqual(p.clock,{num:24000,den:1001,startFrame:900,exclusiveEnd:912});
  assert.deepEqual(p.schedule.map(q=>[q.angle,q.outputStart,q.outputEnd,q.sourceStart,q.sourceEnd]),
    [['wide',900,904,102,106],['reaction',904,908,216,220],['wide',908,912,110,114]]);
  assert.deepEqual(p.cutProof.map(k=>[k.atFrame,k.signals[0].degrees]),[[904,0],[908,0]]);
  const rejected=p.rejectedCuts.find(a=>a.atFrame===904&&a.from==='wide'&&a.to==='reverse');
  assert.equal(rejected.reason,'actual_screen_direction_flips');assert.equal(rejected.signal.degrees,180);
  assert.deepEqual(rejected.signal.fromStepsPx,[2,0]);assert.deepEqual(rejected.signal.toStepsPx,[-2,0]);
  assert.equal(p.checks.total,3);assert.equal(p.checks.failed,0);
  const a=api.frame(p,905),h=api.handoff(p),m=media(p);
  assert.equal(h.state,'verified');assert.equal(h.frameBindings[5].sourceFrame,217);
  assert.equal(a.witnesses[0].centerDriftPx,0);assert.equal(a.witnesses[0].source.pixels,49);
  assert.equal(s.images.length,2);
  assert.deepEqual(rgbPng(Buffer.from(s.images[0].data,'base64')),wanted(x)[5]);
  assert.deepEqual(rgbPng(Buffer.from(s.images[1].data,'base64')),x.witnesses.independent_905.reaction.rgb);
  assert.deepEqual(m.picture,wanted(x));
  assert.deepEqual(m.otio.tracks.children[0].markers.map(m=>[m.name,m.marked_range.start_time.value]),
    [['wide_entry',0],['hold_exchange',4],['show_slate',8]]);
  assert.deepEqual(m.otio.tracks.children[0].children.map(k=>[k.media_references.DEFAULT_MEDIA.target_url,
    k.source_range.start_time.value,k.source_range.duration.value]),
    [['angle-wide.mov',2,4],['angle-reaction.mov',6,4],['angle-wide.mov',10,4]]);
});
test('a separate exhaustive native schedule evaluator agrees with the global minimum and exact hold window',()=>{
  const {api}=make(),x=cameraFixture(),p=api.plan(x.spec),q=x.spec,r=q.rules;
  const from=q.output.startFrame,last=q.output.exclusiveEnd,lead=[244,80,40],
    raw=(a,t)=>x.originals[a][t-q.angles.find(x=>x.id===a).atFrame].rgb,
    center=(a,t)=>sample(raw(a,t),lead,x.w,x.h).xy,
    motion=(a,b)=>a.map((v,k)=>v-b[k]),valid=[];
  function walk(path,cost,run){
    const t=from+path.length;
    if(t===last){if(run>=r.minShot)valid.push({path,cost});return;}
    const beat=q.beats.find(z=>z.from<=t&&t<z.exclusiveEnd),prev=path.at(-1);
    for(const a of beat.allow){
      let price=beat.costs[a]??0,ok=true;
      for(const role of beat.requirements){
        const color=q.angles.find(x=>x.id===a).signals.find(k=>k.role===role.role).rgb,found=sample(raw(a,t),color,x.w,x.h);
        if(!found||found.count<role.minPixels){ok=false;break;}
        if(role.goal)price+=Math.round(role.weight*Math.hypot(...motion(found.xy,role.goal)));
      }
      if(!ok)continue;
      if(prev&&prev!==a){
        if(!q.cutFrames.includes(t)||beat.hold&&t>beat.from||run<r.minShot)continue;
        const u=motion(center(prev,t-1),center(prev,t-2)),v=motion(center(a,t+1),center(a,t));
        // Fixture has exact one-dimensional motion; opposite sign fails the
        // independently declared <90° screen-direction gate.
        if(u[0]*v[0]<=0)continue;
        price+=r.cutCost;
      }
      walk([...path,a],cost+price,prev===a?run+1:1);
    }
  }
  walk([],0,0);
  valid.sort((a,b)=>a.cost-b.cost);
  assert.ok(valid.length>=1);
  assert.equal(p.cost,valid[0].cost);
  const selected=p.schedule.flatMap(c=>Array(c.outputEnd-c.outputStart).fill(c.angle));
  assert.deepEqual(selected,valid[0].path);
  assert.deepEqual(selected.slice(4,8),Array(4).fill('reaction'));
});


test('a separate actual witness moves independently and vetoes the same source pixels, cost and frozen schedule',()=>{
  const {api,media}=make(),a=cameraFixture(),b=cameraFixture('shift'),p=api.plan(a.spec),q=api.plan(b.spec);
  assert.equal(q.state,'blocked');assert.deepEqual(q.schedule,p.schedule);assert.deepEqual(q.cutProof,p.cutProof);assert.equal(q.cost,p.cost);
  assert.equal(q.checks.firstFailure,'independent_actual_cue_disagrees');
  const ok=api.frame(p,905,{attach:false}),bad=api.frame(q,905,{attach:false});
  assert.equal(ok.rgbSha256,bad.rgbSha256);assert.deepEqual(ok.fit,bad.fit);
  assert.equal(bad.witnesses[0].centerDriftPx,4);assert.notEqual(ok.witnesses[0].witnessSourceSha256,bad.witnesses[0].witnessSourceSha256);
  const c=[245,207,43],im=sample(b.witnesses.independent_905.reaction.rgb,c,b.w,b.h);
  assert.deepEqual(im.xy,bad.witnesses[0].heldout.center);
  assert.deepEqual(api.handoff(q).reason,'no_complete_checked_coverage_edit');assert.throws(()=>media(q),/fully checked/);
});
test('actual missing source cue, missing independent shot and missing fitting coverage each fail distinctly',()=>{
  const {api}=make(),m=api.plan(cameraFixture('missing').spec);
  assert.equal(m.checks.firstFailure,'actual_selected_source_cue_missing');
  const ast=api.frame(m,905,{attach:false});assert.equal(ast.witnesses[0].heldout.pixels,49);assert.equal(ast.witnesses[0].source.pixels,0);
  const {spec}=cameraFixture(),b=structuredClone(spec);b.witnesses.pop();
  const loose=api.plan(b);assert.equal(loose.checks.firstFailure,'selected_shot_has_no_independent_witness');
  assert.equal(loose.checks.failedAt,908);
  const g=api.plan(cameraFixture('gap').spec);
  assert.equal(g.state,'blocked');assert.equal(g.reason,'no_complete_native_schedule');
  assert.ok(g.rejections.required_role_not_observed>0&&g.rejections.actual_screen_direction_flips>0);
});
test('timing, independent view shape and public copies cannot invent source continuity',()=>{
  const {api}=make(),{spec}=cameraFixture(),p=api.plan(spec),first=p.editKey;
  p.clock.startFrame=1;p.schedule[0].sourceStart=999;
  const f=api.frame(p,905,{attach:false});f.fit.observed[0].bounds[0]=0;f.witnesses[0].source.pixels=0;
  assert.equal(api.handoff(p).clock.startFrame,900);assert.equal(api.handoff(p).shots[0].sourceStart,102);
  assert.equal(api.frame(p,905,{attach:false}).witnesses[0].source.pixels,49);
  assert.equal(api.plan({...spec,expectedKey:first}).state,'checked');
  assert.equal(api.plan({...cameraFixture('shift').spec,expectedKey:first}).reason,'edit_key_mismatch');
  const b=structuredClone(spec);b.angles[0].rate=[24,1];
  assert.throws(()=>api.plan(b),/anchor or native rate differs/);
  const copy=structuredClone(spec);copy.witnesses[0].angles.wide.png=copy.angles[0].frames[3].png;
  assert.throws(()=>api.plan(copy),/not independent withheld evidence/);
  assert.throws(()=>api.handoff({...p}),/same-script/);
});
test('routing chooses the offline native multi-angle workflow without guessing live cinematography',()=>{
  const q='Use the supplied native multi-camera coverage with exact angle cuts and an independent held-out picture witness.';
  assert.deepEqual(productionClauses(q).flatMap(x=>x.specs.map(r=>r.use)),['coverageDesk.plan']);
  assert.equal(productionClauses(q.replace('witness.','witness and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP emits selected native pictures and genuine independent shots without live calls',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-witnessed-angle-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'shift']){
      const x=cameraFixture(mode);
      const code='const p=coverageDesk.plan('+JSON.stringify(x.spec)+');const f=coverageDesk.frame(p,905);const h=coverageDesk.handoff(p);return [p.state,f.witnesses[0].reason,h.state,f.sourceFrame];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*independent_actual_cue_disagrees[\s\S]*blocked[\s\S]*217/:/checked[\s\S]*verified[\s\S]*217/);
      const imgs=r.content.filter(c=>c.type==='image');
      assert.equal(imgs.length,2);
      assert.deepEqual(rgbPng(Buffer.from(imgs[0].data,'base64')),wanted(x)[5]);
      assert.deepEqual(rgbPng(Buffer.from(imgs[1].data,'base64')),x.witnesses.independent_905.reaction.rgb);
    }
  }finally{close();}
});
function disk(root,mode=null){
  const f=cameraFixture(mode),a=join(root,mode??'pass');mkdirSync(a);
  for(const z of f.spec.angles)for(const [i,x] of z.frames.entries()){
    const n=z.id+'-'+x.sourceFrame+'.png';
    writeFileSync(join(a,n),f.originals[z.id][i].png);x.pngFile=n;delete x.png;
  }
  for(const z of f.spec.witnesses)for(const [key,x] of Object.entries(z.angles)){
    const n='witness-'+key+'-'+z.outputFrame+'.png';
    writeFileSync(join(a,n),f.witnesses[z.id][key].png);x.pngFile=n;delete x.png;
  }
  const path=join(a,'inputs.json');writeFileSync(path,JSON.stringify(f.spec));
  return {path,a,f};
}
function movie(f,traces=false){
  const a=spawnSync('ffmpeg',['-v','error','-i',f,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'],{maxBuffer:2**21});
  assert.equal(a.status,0,a.stderr.toString());
  if(traces){
    const b=spawnSync('ffprobe',['-v','error','-select_streams','v','-show_entries','stream=time_base,r_frame_rate,nb_frames,codec_name,pix_fmt:frame=pts',
      '-of','json',f],{encoding:'utf8'});
    assert.equal(b.status,0,b.stderr);
    const info=JSON.parse(b.stdout);assert.equal(info.streams[0].time_base,'1/24000');assert.equal(info.streams[0].r_frame_rate,'24000/1001');
    assert.equal(info.streams[0].codec_name,'png');assert.deepEqual(info.frames.map(x=>x.pts),info.frames.map((_,i)=>1001*i));
  }
  const n=128*88*3;return Array.from({length:a.stdout.length/n},(_,i)=>a.stdout.subarray(i*n,(i+1)*n));
}
test('real lossless native multi-angle file exactly reassembles from the editable linked source pictures',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-witnessed-angle-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/export-coverage-desk.mjs','--spec',spec,'--out',out,'--frame','905'],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.path,out);
    assert.equal(r.status,0,r.stderr);
    const a=JSON.parse(readFileSync(join(out,'coverage-timeline.otio'),'utf8')),p=movie(join(out,'native-coverage.mov'),true);
    assert.deepEqual(p,wanted(good.f));assert.equal(p.length,12);
    const assembly=[];
    for(const clip of a.tracks.children[0].children){
      const f=movie(join(out,clip.media_references.DEFAULT_MEDIA.target_url)),s=clip.source_range.start_time.value;
      assembly.push(...f.slice(s,s+clip.source_range.duration.value));
    }
    assert.deepEqual(assembly,p);
    assert.equal(invoke(good.path,out).status,2);
    const bad=disk(home,'shift'),bin=join(home,'diagnostic'),n=invoke(bad.path,bin);
    assert.equal(n.status,1,n.stderr);
    assert.equal(JSON.parse(readFileSync(join(bin,'report.json'),'utf8')).plan.checks.firstFailure,'independent_actual_cue_disagrees');
    assert.equal(existsSync(join(bin,'native-coverage.mov')),false);
    assert.equal(existsSync(join(bin,'coverage-timeline.otio')),false);
    assert.ok(existsSync(join(bin,'independent-0-review.png')));
  }finally{rmSync(home,{force:true,recursive:true});}
});
