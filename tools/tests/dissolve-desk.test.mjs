import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createDissolveDesk} from '../../mcp/lang/modules/dissolve_desk.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
import {cameraFixture,badgeShape} from './dissolve-desk-fixture.mjs';

const make=()=>{const s={images:[]};return {s,...createDissolveDesk({GtaError:Error,s})};};
const sha=b=>createHash('sha256').update(b).digest('hex');
const lin=x=>x<=10.31475?x/(255*12.92):((x+14.025)/269.025)**2.4;
const comp=x=>Math.round(x<=.0031308?3294.6*x:(269.025*Math.pow(x,1/2.4)-14.025));
const mix=(a,b,t)=>Buffer.from(a.map((x,i)=>comp(lin(x)*(1-t)+lin(b[i])*t)));
const at=(x,y)=>(y*120+x)*3;
const pixel=(f,x,y)=>[...f.subarray(at(x,y),at(x,y)+3)];
function png(b){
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
test('candidate fit selects native aligned action and refuses an early overlap with two actual visible ghost silhouettes',()=>{
  const {api,s}=make(),x=cameraFixture(),p=api.plan(x.spec);
  assert.equal(p.state,'checked');assert.equal(p.selected,'aligned');
  assert.deepEqual(p.clock,{num:24000,den:1001,firstFrame:880,exclusiveEnd:892});
  assert.equal(p.audition[0].failures,4);
  assert.equal(p.audition[0].firstFailure,'both_different_silhouettes_visible');
  assert.equal(p.audition[2].fitPassed,true);
  const a=api.frame(p,886);
  assert.deepEqual([a.outFrame,a.inFrame,a.outputFrame],[108,208,886]);
  assert.equal(a.fit[0].gapPx,0);assert.equal(a.fit[0].maskOverlap,1);
  assert.equal(a.witness[0].first.retention,.6324319);
  assert.equal(s.images.length,3);
  const decoded=png(Buffer.from(s.images[2].data,'base64'));
  assert.equal(sha(decoded),a.pictureSha256);
  assert.deepEqual(decoded,mix(x.originals.out[8].rgb,x.originals.in[8].rgb,4/7));
  const ghost=api.plan({...x.spec,options:x.spec.options.slice(0,1)}),g=api.frame(ghost,886);
  assert.equal(ghost.state,'blocked');assert.equal(ghost.selected,null);assert.equal(ghost.independent.checked,0);
  assert.equal(g.fit[0].gapPx,12);assert.equal(g.fit[0].maskOverlap,0);
  assert.ok(g.fit[0].first.retention>.58&&g.fit[0].second.retention>.70);
  const bad=png(Buffer.from(s.images[5].data,'base64'));
  assert.notDeepEqual(pixel(bad,40,23),pixel(bad,28,23));
  assert.deepEqual(bad,mix(x.originals.out[8].rgb,x.originals.in[4].rgb,4/7));
});
test('withheld badge loss leaves fit metrics unchanged and vetoes the locked candidate without falling back',()=>{
  const {api,frames}=make(),x=cameraFixture(),z=cameraFixture('lost'),p=api.plan(x.spec),q=api.plan(z.spec);
  assert.equal(q.state,'blocked');assert.equal(q.selected,'aligned');assert.deepEqual(p.audition,q.audition);
  assert.equal(q.reason,'frozen_candidate_failed_holdouts');assert.equal(q.independent.refused,1);
  const f=api.frame(q,886,{attach:false});assert.equal(f.witness[0].reason,'protected_cue_lost');
  assert.equal(f.witness[0].first.retention,-.1104105);
  assert.deepEqual(api.frame(p,886,{attach:false}).fit,f.fit);
  assert.equal(api.handoff(q).reason,'no_complete_checked_dissolve');assert.throws(()=>frames(q),/fully checked/);
  const independentNewBrief=api.plan({...z.spec,options:[z.spec.options[2]]});
  assert.equal(independentNewBrief.state,'checked'); // illustrates a real possibility, not post-holdout automatic selection
});
test('exact source/output mapping keeps every native bookend pixel bitwise and each overlap pixel linear-light',()=>{
  const {api,frames}=make(),x=cameraFixture(),p=api.plan(x.spec),o=frames(p),h=api.handoff(p);
  assert.equal(h.state,'verified');assert.equal(h.bindings.length,12);
  for(let i=0;i<12;i++){
    const z=h.bindings[i],j=i-3,a=j<6?x.originals.out[5+j]:null,b=j>=0?x.originals.in[5+j]:null;
    const expect=!a?b.rgb:!b?a.rgb:mix(a.rgb,b.rgb,(j+1)/7);
    assert.deepEqual(o.picture[i],expect);
    assert.deepEqual([z.outputFrame,z.outFrame,z.inFrame],[880+i,a?105+j:null,b?205+j:null]);
    assert.equal(sha(expect),z.pictureSha256);
  }
  assert.deepEqual(o.mix,o.picture.slice(3,9));
  assert.deepEqual(o.otio.tracks.children[0].children.map(k=>[k.media_references.DEFAULT_MEDIA.target_url,
    k.source_range.start_time.value,k.source_range.duration.value]),
    [['outgoing-handles.mov',2,3],['baked-overlap.mov',0,6],['incoming-handles.mov',11,3]]);
  assert.equal(o.otio.global_start_time.value,880);
});
test('held-out binding cannot be changed through public metadata or silently reused on substituted assets',()=>{
  const {api}=make(),x=cameraFixture(),p=api.plan(x.spec),p0=p.renderKey;
  p.clock.firstFrame=0;p.independent.refused=1;p.audition[0].fitPassed=true;
  const h=api.handoff(p);assert.equal(h.clock.firstFrame,880);assert.equal(h.renderKey,p0);
  const f=api.frame(p,886,{attach:false});f.witness[0].first.retention=0;
  assert.equal(api.frame(p,886,{attach:false}).witness[0].first.retention,.6324319);
  assert.equal(api.plan({...x.spec,expectedKey:p0}).state,'checked');
  const z=api.plan({...cameraFixture('lost').spec,expectedKey:p0});
  assert.equal(z.reason,'render_key_mismatch');
  assert.throws(()=>api.handoff({...p}),/same-script/);
});
test('different clocks, missing edit handles and exposed validation masks fail closed',()=>{
  const {api}=make(),{spec}=cameraFixture();
  const a=structuredClone(spec);a.in.rate=[24,1];
  assert.throws(()=>api.plan(a),/different native rational/);
  const b=structuredClone(spec);b.out.frames.splice(6,1);
  assert.throws(()=>api.plan(b),/consecutive frame/);
  const c=structuredClone(spec);c.options[0].inStart=212;
  assert.throws(()=>api.plan(c),/insufficient original handles/);
  const d=structuredClone(spec);d.probes[2].rect=[11,11,101,37];
  assert.throws(()=>api.plan(d),/must not overlap/);
});
test('explicit supplied native dissolve chooses exact offline constraints, not a live action',()=>{
  const t='Check the supplied native dissolve transition for double-image ghosts with withheld picture cues.';
  assert.deepEqual(productionClauses(t).flatMap(x=>x.specs.map(r=>r.use)),['dissolveDesk.plan']);
  assert.equal(productionClauses(t.replace('cues.','cues and move the camera in story mode.')).length,0);
});
test('fresh disconnected public MCP emits real before and composed RGB on positive and negative pictures without native calls',async()=>{
  process.env.AUTEUR_BENCH='1';const uid='auteur-dissolve-desk-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+uid:join(tmpdir(),uid+'.sock');
  process.env.AUTEUR_DATA=join(tmpdir(),uid+'-data');
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const mode of [null,'lost']){
      const x=cameraFixture(mode);
      const code='const p=dissolveDesk.plan('+JSON.stringify(x.spec)+');const f=dissolveDesk.frame(p,886);const h=dissolveDesk.handoff(p);return [p.state,p.reason,h.state,p.selected,p.renderKey];';
      const r=await call('run',{code});
      assert.equal(r._meta.requests,0);
      assert.match(r.content.find(c=>c.type==='text').text,mode?/blocked[\s\S]*frozen_candidate_failed_holdouts[\s\S]*blocked/:/checked[\s\S]*verified/);
      const images=r.content.filter(c=>c.type==='image');
      assert.equal(images.length,3);
      assert.deepEqual(png(Buffer.from(images[2].data,'base64')),mix(x.originals.out[8].rgb,x.originals.in[8].rgb,4/7));
    }
  }finally{close();}
});
function disk(root,mode=null){
  const x=cameraFixture(mode),a=join(root,mode??'pass');mkdirSync(a);
  for(const s of ['out','in'])for(const [i,z] of x.spec[s].frames.entries()){
    const n=s+'-'+z.sourceFrame+'.png';
    writeFileSync(join(a,n),x.originals[s][i].png);z.pngFile=n;delete z.png;
  }
  const spec=join(a,'inputs.json');writeFileSync(spec,JSON.stringify(x.spec));return {spec,a,x};
}
function movie(f){
  const a=spawnSync('ffmpeg',['-v','error','-i',f,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'],{maxBuffer:2**21});
  assert.equal(a.status,0,a.stderr.toString());
  const b=spawnSync('ffprobe',['-v','error','-select_streams','v','-show_entries','stream=time_base,r_frame_rate,nb_frames,codec_name,pix_fmt:frame=pts',
    '-of','json',f],{encoding:'utf8'});
  assert.equal(b.status,0,b.stderr);
  const info=JSON.parse(b.stdout);assert.equal(info.streams[0].time_base,'1/24000');assert.equal(info.streams[0].r_frame_rate,'24000/1001');
  assert.equal(info.streams[0].codec_name,'png');assert.deepEqual(info.frames.map(x=>x.pts),info.frames.map((_,i)=>1001*i));
  return Array.from({length:info.frames.length},(_,i)=>a.stdout.subarray(i*120*80*3,(i+1)*120*80*3));
}
test('independent movie decode and editorial linked clip assembly reproduce every native preview image',()=>{
  const home=mkdtempSync(join(tmpdir(),'auteur-dissolve-test-'));
  const invoke=(spec,out)=>spawnSync(process.execPath,['tools/export/export-dissolve-desk.mjs','--spec',spec,'--out',out,'--frame','886'],{encoding:'utf8'});
  try{
    const good=disk(home),out=join(home,'editable'),r=invoke(good.spec,out);
    assert.equal(r.status,0,r.stderr);
    const a=JSON.parse(readFileSync(join(out,'dissolve.otio'),'utf8')),p=movie(join(out,'checked-dissolve.mov'));
    const assembled=[];
    for(const clip of a.tracks.children[0].children){
      const f=movie(join(out,clip.media_references.DEFAULT_MEDIA.target_url)),s=clip.source_range.start_time.value;
      assembled.push(...f.slice(s,s+clip.source_range.duration.value));
    }
    assert.deepEqual(assembled,p);
    assert.equal(p.length,12);assert.deepEqual(p[6],mix(good.x.originals.out[8].rgb,good.x.originals.in[8].rgb,4/7));
    assert.deepEqual(pixel(p[6],80,52),pixel(p[6],81,52));assert.equal(badgeShape(80,52),true);
    assert.equal(invoke(good.spec,out).status,2);
    const bad=disk(home,'lost'),bin=join(home,'diagnostic'),n=invoke(bad.spec,bin);
    assert.equal(n.status,1,n.stderr);
    assert.equal(JSON.parse(readFileSync(join(bin,'report.json'),'utf8')).selectedFrame.witness[0].reason,'protected_cue_lost');
    assert.equal(existsSync(join(bin,'checked-dissolve.mov')),false);
    assert.equal(existsSync(join(bin,'dissolve.otio')),false);
    assert.equal(existsSync(join(bin,'composite-review.png')),true);
  }finally{rmSync(home,{force:true,recursive:true});}
});
