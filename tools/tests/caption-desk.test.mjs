import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/caption_desk.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/subtitle_layout.mjs';
import {decodeStill} from '../../mcp/lang/modules/capture.mjs';

const w=192,h=120,sha=b=>createHash('sha256').update(b).digest('hex');
function chunk(kind,b){
  const o=Buffer.alloc(b.length+12);o.writeUInt32BE(b.length);o.write(kind,4,4);b.copy(o,8);
  o.writeUInt32BE(crc32(o.subarray(4,-4)),o.length-4);return o;
}
function picture(darkTop,seed=0,mode='rgb',W=w,H=h){
  const alpha=mode!=='rgb',nc=alpha?4:3,row=W*nc,all=Buffer.alloc((row+1)*H),ih=Buffer.alloc(13);
  ih.writeUInt32BE(W);ih.writeUInt32BE(H,4);ih[8]=8;ih[9]=alpha?6:2;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*(row+1)+1+x*nc,lum=darkTop&&y<H*.46?19:235,dither=(x*y+seed*3+x*2)%7;
    all[i]=lum+dither;all[i+1]=lum+dither;all[i+2]=lum+dither;
    if(alpha)all[i+3]=mode==='badAlpha'&&x===12&&y===12?128:255;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),
    chunk('sRGB',Buffer.from([0])),chunk('IDAT',deflateSync(all)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function ink(){
  // Authored simple raster of WAIT, supplied as a cue asset. The tool is
  // intentionally not expected to OCR or substitute its own typography.
  const glyphs=['101/101/101/111/111','010/101/111/101/101','111/010/010/010/111','111/010/010/010/010'];
  const b=Buffer.alloc(34*12);
  for(const [g,letters] of glyphs.entries())for(const [y,row] of letters.split('/').entries())
    for(const [x,on] of [...row].entries())if(on==='1')for(let a=0;a<2;a++)for(let c=0;c<2;c++)b[(1+y*2+a)*34+1+g*8+x*2+c]=255;
  return {lines:['WAIT'],width:34,height:12,alpha8:b.toString('base64'),lineBands:[[0,12]]};
}
function example(failed=false){
  return {format:'auteur.caption-desk/1',transfer:'srgb',layout:{
    frame:[w,h],style:{maxGlyphPx:8,linePx:18,padPx:6},
    slots:[{id:'lower',center:.5,top:.67,width:.72},{id:'upper',center:.5,top:.15,width:.72,penalty:1}],
    cues:[{id:'opening',fromMs:1000,toMs:1800,text:'WAIT'}],
  },clock:{num:24,den:1,frameZeroMs:0},masks:{opening:[ink()]},
    frames:[{frame:25,role:'fit',png:picture(true),guards:[{id:'instrument',rect:[12,60,35,80]}]},
      {frame:39,role:'withheld',png:picture(!failed,2),guards:[{id:'instrument',rect:[12,60,35,80]}]},
      {frame:50,role:'blank',png:picture(false,3),guards:[]}],
    variants:[{id:'baseline',foreground:'#ffffff'},
      {id:'move',foreground:'#ffffff',slotByCue:{opening:'upper'}},
      {id:'opaqueBack',foreground:'#ffffff',slotByCue:{opening:'upper'},backdrop:{colour:'#000000',alpha8:255,padPx:3}}]};
}
const make=(E)=>{
 const s={images:[]},globals=makeLayout({GtaError:Error,E}).globals;
 return {s,T:install({GtaError:Error,E,s,globals}).globals.captionDesk};
};
function wire(T,p){
  let at=0,q;const parts=[];
  do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
function rgb8(data){
  return decodeStill({data,width:w,height:h,mimeType:'image/png',bytes:Buffer.from(data,'base64').length},480).px;
}
test('actual pixel contrast, authored visibility guards and unchanged cue clock admit only the offered alternate',()=>{
  const {s,T}=make(),x=example(),a=T.plan(x);
  assert.equal(a.state,'sampled_caption_proof_ready',JSON.stringify(a));
  assert.equal(a.chosen,'move');assert.equal(a.blankControls,1);
  assert.equal(a.candidates[0].firstFailure.code,'insufficient_local_ink_contrast');
  const r=T.render(a,39),b=T.render(a,39,{variant:'baseline'}),blank=T.render(a,50);
  assert.ok(r.metrics.lines[0].worstMilli>16000);
  assert.equal(r.metrics.lines[0].passPermille,1000);
  assert.equal(b.metrics.state,'sample_blocked');
  assert.equal(blank.metrics.blankIdentity,true);
  assert.equal(sha(Buffer.from(s.images[0].data,'base64')),r.sha256);
  const pixels=rgb8(s.images[0].data),src=rgb8(x.frames[1].png),raster=r.metrics.box;
  let changed=0;
  for(let y=0;y<h;y++)for(let i=0;i<w;i++){
    const p=(y*w+i)*3,same=pixels.subarray(p,p+3).equals(src.subarray(p,p+3));
    if(i<raster[0]||i>=raster[2]||y<raster[1]||y>=raster[3])assert.ok(same);
    if(!same)changed++;
  }
  assert.equal(changed,r.metrics.changedPixels);
  assert.ok(rgb8(s.images[2].data).equals(rgb8(x.frames[2].png)));
  const out=wire(T,a);
  assert.match(out.webVtt.text,/00:00:01\.000 --> 00:00:01\.800 line:15%,start/);
  assert.equal(out.webVtt.sha256,sha(out.webVtt.text));assert.equal(out.webVtt.rendererProof,false);
  assert.equal(T.check(x,out).state,'checked');
  const tampered=structuredClone(x);tampered.frames[1].png=picture(true,6);
  assert.equal(T.check(tampered,out).state,'blocked');
});
test('withheld contrast cannot select an alternative that was left unused at fitting time',()=>{
 const {T}=make(),a=T.plan(example(true));
 assert.equal(a.chosen,'move');assert.equal(a.state,'blocked_withheld');
 assert.equal(a.candidates.find(x=>x.id==='opaqueBack').state,'fit_supported');
 assert.equal(a.withheld.firstFailure.frame,39);
 assert.equal(a.next.kind,'diagnose_then_retest_on_fresh_withheld_frames');
 assert.equal(T.handoff(a).state,'blocked');
 assert.equal(T.render(a,39).diagnosticOnly,true);
 assert.throws(()=>T.inspect(a,39,{variant:'opaqueBack'}),/single locked selected/);
});
test('withheld protected region causes refusal even on dark high-contrast footage; no missing heldout passes',()=>{
  const {T}=make(),x=example();
  x.frames[1].guards.push({id:'face',rect:[76,23,113,43]});
  const a=T.plan(x);
  assert.equal(a.chosen,'move');
  assert.equal(a.withheld.firstFailure.code,'protected_pixels_would_be_covered');
  assert.equal(T.handoff(a).state,'blocked');
  const y=example();y.frames[1].role='fit';
  assert.equal(T.plan(y).state,'needs_independent_samples');
});
test('exact line masks cannot be guessed and proof decoder refuses nonopaque data',()=>{
 const {T}=make(),x=example();
 x.masks.opening[0].lines=['GO'];
 assert.equal(T.plan(x).state,'no_fit_variant');
 assert.equal(T.plan(x).candidates[0].firstFailure.code,'no_mask_for_exact_wrapped_lines');
 const y=example();y.frames[0].png=picture(true,0,'badAlpha');
 assert.throws(()=>T.plan(y),/opaque/);
 const z=example();z.frames[2].frame=40;
 assert.throws(()=>T.plan(z),/blank controls/);
});
test('a native 720p source remains exact size, rather than inheriting a downscaled layout',()=>{
  const {s,T}=make(),x=example();x.layout.frame=[1280,720];
  for(const [i,f] of x.frames.entries())f.png=picture(i!==2,i,'rgb',1280,720);
  const q=T.plan(x),r=T.render(q,39),b=Buffer.from(s.images[0].data,'base64');
  assert.equal(q.chosen,'move');assert.equal(r.metrics.state,'sample_pass');
  assert.equal(b.readUInt32BE(16),1280);assert.equal(b.readUInt32BE(20),720);
});
test('unassisted disconnected MCP discovery, native VTT, actual PNG and a fallible withheld picture',{timeout:300000},async ()=>{
  const token='offline-caption-desk-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  const X=example(), N=example(true),b='const X='+JSON.stringify(X)+';const p=captionDesk.plan(X);';
  async function send(code){
    const R=await call('run',{code}),t=R.content.find(v=>v.type==='text').text;
    assert.ok(!R.isError,t);assert.equal(R._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    return {parsed:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:R.content.filter(v=>v.type==='image')};
  }
  try{
    const help=await call('help',{goal:'Check how legible the captions are over these supplied SDR frames, including a withheld bright picture and protected pixels.'});
    assert.match(help.content.find(v=>v.type==='text').text,/captionDesk\.schema.*captionDesk\.plan/);
    const v=await send(b+'const a=captionDesk.render(p,39); return {state:p.state,style:p.chosen,sha:a.sha256,visual:a.visualConfirmed};');
    assert.equal(v.parsed.state,'sampled_caption_proof_ready');assert.equal(v.parsed.style,'move');
    assert.equal(v.images.length,1);assert.equal(v.parsed.sha,sha(Buffer.from(v.images[0].data,'base64')));
    const look=(await send(b+'return ["selected","baseline"].map(variant=>captionDesk.inspect(p,39,{variant}));')).parsed;
    assert.equal(look[0].storage.sha256,v.parsed.sha);assert.notEqual(look[1].storage.sha256,v.parsed.sha);
    assert.deepEqual(look.map(z=>z.diagnosticOnly),[false,true]);
    const hold=await send('const n=captionDesk.plan('+JSON.stringify(N)+');return {state:n.state,chosen:n.chosen,first:n.withheld.firstFailure.frame,packet:captionDesk.handoff(n).state};');
    assert.deepEqual(hold.parsed,{state:'blocked_withheld',chosen:'move',first:39,packet:'blocked'});
    let at=0,q;const parts=[];
    do{q=(await send(b+'return captionDesk.wirePage(p,{offset:'+at+',length:1400});')).parsed;
      parts.push(Buffer.from(q.base64,'base64'));at=q.next;
    }while(at!==null);
    const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);
    const input=JSON.parse(bytes);assert.equal(input.verifiedSamples[1].compositeSha256,v.parsed.sha);
    assert.equal((await send(b+'return captionDesk.check(X,'+bytes.toString()+');')).parsed.state,'checked');
  } finally { close(); }
});
