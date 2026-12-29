import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/picture_matchback.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';
import {readCoveragePng} from '../../mcp/lang/modules/matte_ledger.mjs';

const w=20,h=14,W=48,H=36,crop=[3,4,43,32],sha=b=>createHash('sha256').update(b).digest('hex');
const proxyFrames=[111,114,116,121],coords=[[4,4],[12,7],[16,8]];
const lin=a=>{const x=a/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const enc=a=>Math.min(255,Math.round((a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055)*255));
const inSig=(x,y)=>x>=2&&x<8&&y>=2&&y<11;
const pixel=(f,x,y)=>[29+(x*7+y*11+f*7)%167,47+(x*3+y*17+f*3)%172,44+(x*13+y*7+f)%170];
function source(f,variant){
 const out=Buffer.alloc(W*H*3);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const rgb=pixel(f,x,y),p=[w-1-Math.floor((x-crop[0])/2),Math.floor((y-crop[1])/2)];
  if(variant==='diff'&&inSig(...p))rgb[0]=(rgb[0]+87)%256;
  if(variant==='weak'&&f===proxyFrames[1]&&p[0]===3&&p[1]===4)rgb[0]=255;
  out.set(rgb,(y*W+x)*3);
 }
 const b=encodeSdrProofRgb(W,H,out);return {png:b.toString('base64'),sha256:sha(b)};
}
function proxyPixel(f,x,y){
 const rgb=[];
 for(let a=0;a<2;a++)for(let b=0;b<2;b++)rgb.push(pixel(f,3+2*(w-x-1)+a,4+2*y+b));
 return [0,1,2].map(j=>enc(rgb.reduce((s,v)=>s+lin(v[j]),0)/4));
}
function fixture(mode=null){
 const strs=proxyFrames.map((frame,i)=>{
  const out=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const rgb=proxyPixel(frame,x,y);
   if(mode==='heldoutFault'&&i===2&&x<8&&x>=2&&y>=2&&y<11)rgb[0]=(rgb[0]+87)%256;
   out.set(rgb,(y*w+x)*3);
  }
  const b=encodeSdrProofRgb(w,h,out),marks=coords.map((at,l)=>({id:'m'+l,at,expected:[...out.subarray((at[1]*w+at[0])*3,(at[1]*w+at[0])*3+3)]}));
  return {frame,use:i<2?'fit':'withheld',marks,image:{png:b.toString('base64'),sha256:sha(b)}};
 });
 const X=proxyFrames.map(f=>({frame:f+380,image:source(f,null)}));
 const Y=proxyFrames.map((f,i)=>({frame:f+800,image:source(f,mode==='ambiguous'&&i<2?null:mode==='weak'?'weak':'diff')}));
 if(mode==='missing')Y.splice(0,1);
 return {format:'auteur.picture-matchback/1',title:'Quay press review source',transfer:'srgb',clock:{num:24,den:1},
  review:{id:'proxy',size:[w,h],frames:strs},
  sources:[{id:'DockMaster',size:[W,H],frames:X},{id:'StandbyMaster',size:[W,H],frames:Y}],
  offers:[{id:'distractor',source:'StandbyMaster',offset:800,crop,mirrorX:true},
   {id:'correct',source:'DockMaster',offset:380,crop,mirrorX:true}],
  regions:[{id:'badge',kind:'signature',rect:[2,2,8,11]},{id:'gate',kind:'control',rect:[10,4,18,11]}],
  limits:{tol8:0,texture8:10,withinPermille:1000,regionWithinPermille:1000,margin8:8,distinctivePermille:120}};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.pictureMatchback};};
function collect(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const pbytes=(png,w,h)=>readCoveragePng({png,sha256:sha(Buffer.from(png,'base64'))},w,h,[],(x,m)=>{if(!x)throw Error(m);}).bytes;
test('unique real source match on opaque proxy pixels and exact sparse native addresses, not inferred neighbors',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'witnessed_native_matchback_ready',JSON.stringify(p));
 assert.equal(p.choice.id,'correct');assert.equal(p.coverage.checkedWithheld,2);
 assert.equal(p.tried[0].signatureDisagreementFrames,2);assert.equal(T.resolve(p,114).nativeFrame,494);
 assert.equal(T.resolve(p,115).state,'unwitnessed_proxy_address');
 const a=T.render(p,{frame:116,kind:'difference'}),st=T.render(p,{frame:116,kind:'strip'});
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),a.sha256);
 assert.equal(sha(Buffer.from(s.images[1].data,'base64')),st.sha256);
 assert.equal(pbytes(s.images[0].data,w,h).some(x=>x),false);
 const px=decodeSdrProofPicture({png:s.images[1].data},w*2,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)assert.deepEqual([...px.subarray((y*w*2+x)*3,(y*w*2+x+1)*3)],
   [...px.subarray((y*w*2+w+x)*3,(y*w*2+w+x+1)*3)]);
 const q=collect(T,p);assert.equal(T.check(x,q).state,'checked');assert.equal(q.continuousFramesVerified,false);
 assert.equal(q.mappedFrames.length,4);assert.deepEqual(q.mappedFrames.map(r=>r.nativeFrame),proxyFrames.map(f=>f+380));
});
test('visual ambiguity, weak distinction, and absent alternatives fail before using withheld possible disambiguators',()=>{
 const {T}=make();
 for(const [kind,id] of [['ambiguous','multiple_fitting_sources_are_indistinguishable'],
    ['weak','fitting_distinction_not_repeated_in_independent_signature_frames'],['missing','not_all_offered_fitting_originals_are_available']]){
   const p=T.plan(fixture(kind));assert.equal(p.state,'matchback_fit_unresolved',JSON.stringify(p));
   assert.ok(p.failed.some(x=>x.id===id),JSON.stringify(p));
   assert.equal(p.choice,null);assert.equal(p.coverage.checkedWithheld,0);
   assert.equal(T.resolve(p,111).state,'unwitnessed_proxy_address');assert.equal(T.handoff(p).state,'blocked');
   assert.equal(T.render(p,{frame:111,kind:'strip'}).image,null);
 }
});
test('held-out mismatch freezes rather than revisiting the fit source and blocks the complete handoff',()=>{
 const {T,s}=make(),x=fixture('heldoutFault'),p=T.plan(x);
 assert.equal(p.state,'withheld_matchback_refused',JSON.stringify(p));assert.equal(p.choice.id,'correct');
 assert.equal(p.coverage.checkedWithheld,1);assert.equal(p.failed[0].nativeFrame,496);
 assert.equal(T.inspect(p,116).metrics.within<280,true);
 assert.equal(T.render(p,{frame:116,kind:'strip'}).diagnosticOnly,true);
 assert.equal(s.images.length,1);assert.equal(T.resolve(p,111).state,'unwitnessed_proxy_address');
 assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
});
test('exact source identities and bound proof reject tampering; proof previews never imply source capture',()=>{
 const {T}=make(),x=fixture(),p=T.plan(x),r=collect(T,p);
 r.mappedFrames[0].nativeFrame++;
 assert.equal(T.check(x,r).state,'blocked');assert.throws(()=>T.inspect({...p},111),/original pictureMatchback.plan/);
 x.sources[0].frames[0].image.sha256='f'.repeat(64);assert.throws(()=>T.plan(x),/digest differs/);
 const n=fixture();n.review.frames[2].image=n.review.frames[0].image;assert.throws(()=>T.plan(n),/same decoded review picture/);
 const m=fixture();m.offers[1].crop=[3,4,44,32];assert.throws(()=>T.plan(m),/uniform box factor/);
});
test('public disconnected workflow discovers exact native picture matchback and withholds unsafe handoff',{timeout:300000},async ()=>{
 const look='offline-picture-matchback-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('heldoutFault'),prefix='const X='+JSON.stringify(X)+';const p=pictureMatchback.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Find which supplied original source matches these actual proxy frames and return witnessed native frame addresses.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/pictureMatchback\.schema.*pictureMatchback\.plan/);
  const a=await send(prefix+'return {state:p.state,asset:pictureMatchback.render(p,{frame:116,kind:"strip"})};');
  assert.equal(a.value.state,'witnessed_native_matchback_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.asset.sha256);
  const f=await send('const n=pictureMatchback.plan('+JSON.stringify(N)+');const im=pictureMatchback.render(n,{frame:116,kind:"strip"});return {state:n.state,out:im.state,file:pictureMatchback.handoff(n).state};');
  assert.deepEqual(f.value,{state:'withheld_matchback_refused',out:'diagnostic_only',file:'blocked'});
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return pictureMatchback.wirePage(p,{offset:'+o+',length:2300});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts),doc=JSON.parse(bytes);assert.equal(sha(bytes),r.sha256);
  assert.equal(doc.comparisonArtifacts.find(x=>x.frame===116&&x.kind==='strip').sha256,a.value.asset.sha256);
  assert.equal((await send(prefix+'return pictureMatchback.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
