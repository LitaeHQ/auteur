import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/frame_pulse.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';
import {readCoveragePng} from '../../mcp/lang/modules/matte_ledger.mjs';

const w=36,h=24,sha=b=>createHash('sha256').update(b).digest('hex');
const left=[3,4,15,20],right=[20,4,32,20],ignore=[15,4,20,20];
const at=(r,x,y)=>x>=r[0]&&y>=r[1]&&x<r[2]&&y<r[3];
function fixture(mode=null,n=16){
 return {format:'auteur.frame-pulse/1',title:'Quay display dailies',transfer:'srgb',viewport:[w,h],clock:{source:'nativeDock',num:8,den:1},
  span:{first:90,last:90+n-1},regions:[{id:'full',rect:[0,0,w,h]},{id:'leftPane',rect:left},{id:'rightPane',rect:right},{id:'stillGap',rect:ignore}],
  frames:Array.from({length:n},(_,j)=>{
   if(mode==='missingMid'&&j===7||mode==='missingStart'&&j===0)return null;
   const pixels=Buffer.alloc(w*h*3),phase=mode==='stable'?0:mode==='oneCut'?+(j>=6):j%2;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let L=at(left,x,y),R=at(right,x,y),a=L?(phase?211:34):R?(phase?34:211):62+(x*2+y*7)%21;
    pixels.fill(a,(y*w+x)*3,(y*w+x)*3+3);
   }
   const p=encodeSdrProofRgb(w,h,pixels);
   return {frame:90+j,image:{png:p.toString('base64'),sha256:sha(p)}};
  }).filter(Boolean)};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.framePulse};};
function collect(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const pbytes=(png,w,h)=>readCoveragePng({png,sha256:sha(Buffer.from(png,'base64'))},w,h,[],(x,m)=>{if(!x)throw Error(m);}).bytes;
test('constant global mean cannot hide opposite-phase local oscillation or cause a false static-region match',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'local_oscillation_detected',JSON.stringify(p));
 assert.equal(p.coverage.wholeEligibleWindows,8);
 assert.deepEqual(p.regions.map(r=>r.peak.supportPixels),[384,192,192,0]);
 assert.deepEqual(p.regions.map(r=>r.triggeredWindows),[8,8,8,0]);
 const u=T.trace(p,{region:'leftPane',endFrame:98,at:[4,7]});
 assert.deepEqual(u.transitions.map(r=>r.sign),['rise','fall','rise','fall','rise','fall','rise','fall']);
 assert.equal(u.cycles,4);assert.deepEqual([u.baselineFrame,u.endFrame],[90,98]);
 assert.equal(T.inspect(p,{region:'leftPane',endFrame:97}).state,'unobserved_requested_window');
 const pixel=T.render(p,{region:'full',kind:'mask'}),strip=T.render(p,{region:'leftPane',kind:'strip'});
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),pixel.sha256);
 assert.equal(sha(Buffer.from(s.images[1].data,'base64')),strip.sha256);
 const a=pbytes(s.images[0].data,w,h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)assert.equal(a[y*w+x],at(left,x,y)||at(right,x,y)?255:0);
 const proof=collect(T,p);
 assert.equal(new Set(proof.meanLumaSamples.map(a=>a.meanRelativeLuma)).size,1);
 assert.equal(proof.safetyCertified,null);assert.equal(proof.complianceCertified,null);
 assert.equal(T.check(x,proof).state,'checked');
});
test('a single opposing cut or repeated actual decoded frames are not repeated cycles',()=>{
 const {T}=make();
 const p=T.plan(fixture('oneCut')),s=T.plan(fixture('stable'));
 assert.equal(p.state,'no_trigger_in_complete_authored_windows');
 assert.equal(s.state,'no_trigger_in_complete_authored_windows');assert.equal(s.coverage.repeatAdjacentDecodedFrames,15);
 assert.ok(p.regions.every(r=>r.triggeredWindows===0));
 assert.equal(collect(T,p).safetyCertified,null);
});
test('gaps block below-threshold conclusions but do not suppress a definite measured positive outside the gap',()=>{
 const {T,s}=make(),x=fixture('missingMid'),p=T.plan(x);
 assert.equal(p.state,'incomplete_native_source');assert.deepEqual(p.missing,[97]);
 assert.equal(p.coverage.unobservedBecauseOfMissingFrames,8);
 assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
 assert.equal(T.render(p,{region:'full',kind:'mask'}).state,'unobserved_requested_window');assert.equal(s.images.length,0);
 const q=T.plan(fixture('missingStart',20));
 assert.equal(q.state,'local_oscillation_detected_with_unobserved_gaps');
 assert.deepEqual(collect(T,q).missing,[90]);
 assert.ok(q.regions[0].peak.baselineFrame>90);assert.equal(T.inspect(q,{region:'full',endFrame:98}).state,'unobserved_requested_window');
});
test('same-end integer window boundary and stable local offsets; no stale/relabelled frame proof',()=>{
 const {T}=make(),x=fixture();x.aperture={canvas:[1920,1080],offset:[40,88]};
 const p=T.plan(x),t=T.trace(p,{region:'leftPane',endFrame:98,at:[4,6]});
 assert.deepEqual(t.sourceAt,[44,94]);assert.equal(t.transitions[0].arrivalFrame,91);
 const proof=collect(T,p);assert.throws(()=>T.trace({...p},{region:'leftPane',at:[4,6]}),/original framePulse.plan/);
 proof.original.frames[0].frame++;assert.equal(T.check(x,proof).state,'blocked');
 const s=fixture();s.frames[1].image.sha256='f'.repeat(64);assert.throws(()=>T.plan(s),/digest differs/);
 const n=fixture(null,6);assert.equal(T.plan(n).state,'incomplete_native_source');
});
test('public disconnected workflow discovers native oscillation, seals static evidence and refuses missing frames',{timeout:75000},async ()=>{
 const look='offline-frame-pulse-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('missingMid'),prefix='const X='+JSON.stringify(X)+';const p=framePulse.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Check the supplied consecutive native SDR source frames for a local luminance oscillation on the same pixels.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/framePulse\.schema.*framePulse\.plan/);
  const a=await send(prefix+'return {state:p.state,mask:framePulse.render(p,{region:"leftPane",kind:"mask"})};');
  assert.equal(a.value.state,'local_oscillation_detected');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.mask.sha256);
  const f=await send('const n=framePulse.plan('+JSON.stringify(N)+');const im=framePulse.render(n,{region:"leftPane",kind:"mask"});return {state:n.state,out:im.state,file:framePulse.handoff(n).state};');
  assert.deepEqual(f.value,{state:'incomplete_native_source',out:'unobserved_requested_window',file:'blocked'});
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return framePulse.wirePage(p,{offset:'+o+',length:2200});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts),doc=JSON.parse(bytes);assert.equal(sha(bytes),r.sha256);
  assert.equal(doc.peakEvidence.find(x=>x.region==='leftPane'&&x.kind==='mask').sha256,a.value.mask.sha256);
  assert.equal((await send(prefix+'return framePulse.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
