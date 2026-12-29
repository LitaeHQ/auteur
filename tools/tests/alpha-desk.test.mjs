import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/alpha_desk.mjs';
import {decodeStill} from '../../mcp/lang/modules/capture.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture,encodeSdrProofRgba,decodeSdrProofRgba} from '../../mcp/lang/modules/caption_desk.mjs';

const w=108,h=72,sha=b=>createHash('sha256').update(b).digest('hex');
const lin=a=>{const x=a/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const srgb=a=>Math.min(255,Math.round((a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055)*255));
const aLead='plaqueA',aNew='plaqueB',control=[1,1,18,14];
const modes=['linear-associated-srgb','straight-srgb','code-associated-srgb'];
function image(b){return {png:b.toString('base64'),sha256:sha(b)};}
function makeLayer(shot,mode='linear-associated-srgb',bad){
 const out=Buffer.alloc(w*h*4),auth=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,d=((x-(54+shot*4))/27)**2+((y-39)/22)**2;
  const a=d<1?(d<.22?255:67+(x*2+y*5+shot)%119):0;
  let p=bad==='ambiguous'?[0,0,0]:[186+(x+y)%48,109+(x*2+y)%70,148+(y*2+x)%61];
  if(a===0)p=[20,39,12];
  for(let c=0;c<3;c++){
   auth[i+c]=p[c];
   out[i+c]=a===0?p[c]:mode==='linear-associated-srgb'?srgb(lin(p[c])*a/255):mode==='code-associated-srgb'?Math.round(p[c]*a/255):p[c];
  }
  out[i+3]=auth[i+3]=a;
 }
 return {auth,stored:image(encodeSdrProofRgba(w,h,out))};
}
function pair(j,L,bad){
 const out=Buffer.alloc(w*h*3),obs=Buffer.alloc(w*h*3);
 const palettes=[[23,42,74],[175,158,31],[60,189,193],[202,60,130]];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*3,z=i/3*4,a=L.auth[z+3]/255;
  const inControl=x>=1&&y>=1&&x<18&&y<14;
  let p=inControl?[48+(x*2+y*7)%29,98+(x*2+y*5)%48,89+(x*7+y*2)%21]:palettes[bad==='fakeNovelty'&&j===3?0:j].map((c,k)=>c+((x*3+y*2+k)%17)-8);
  if(bad==='fakeNovelty'&&j===3&&!inControl)p=p.map(c=>c+1);
  for(let k=0;k<3;k++){
   out[i+k]=p[k];obs[i+k]=srgb(a*lin(L.auth[z+k])+(1-a)*lin(p[k]));
   if(bad==='heldoutFault'&&j===3&&a>.3&&a<.7&&x>=56&&x<68&&y>=48&&y<64&&k===1)obs[i+k]+=15;
   if(bad==='controlDrift'&&j===3&&inControl)obs[i+k]+=4;
  }
 }
 return {id:'pair'+j,role:j<2?'fit':'withheld',layer:j===3?aNew:aLead,background:image(encodeSdrProofRgb(w,h,out)),
   observed:image(encodeSdrProofRgb(w,h,obs))};
}
function fixture(bad=null,mode='linear-associated-srgb'){
 const A=makeLayer(0,mode,bad),B=makeLayer(1,bad==='mixed'?modes.find(x=>x!==mode):mode,bad);
 return {format:'auteur.alpha-interchange/1',transfer:'srgb',title:'Glazed label export',viewport:[w,h],hypotheses:modes,
   layers:[{id:aLead,role:'fit',image:A.stored},{id:aNew,role:'withheld',image:B.stored}],
   controls:[control],pairs:[pair(0,A,bad),pair(1,A,bad),pair(2,A,bad),pair(3,B,bad)],
 };
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.alphaDesk};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const rgba=png=>decodeSdrProofRgba({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgba;
const rgb=png=>decodeSdrProofPicture({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
test('linear-associated input yields exact original alpha and independent source-composite evidence',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'straight_rgba_proof_ready',JSON.stringify(p));
 assert.equal(p.locked,'linear-associated-srgb');assert.equal(p.coverage.checkedPairs,4);
 assert.ok(p.differentials.some(k=>k.why==='distinguished_on_fractional_pixels'));
 const l=T.render(p,{kind:'layer',id:aNew}),preview=T.render(p,{kind:'preview',id:'pair3'}),pack=wire(T,p);
 const original=rgba(x.layers[1].image.png),converted=rgba(s.images[0].data),under=rgb(x.pairs[3].background.png),actual=rgb(s.images[1].data);
 for(let i=0;i<w*h;i++){
   const k=i*4,a=original[k+3];
   assert.equal(converted[k+3],a);
   for(let c=0;c<3;c++){
     assert.equal(converted[k+c],a?srgb(lin(original[k+c])*255/a):0);
     assert.equal(actual[i*3+c],srgb(a/255*lin(converted[k+c])+(1-a/255)*lin(under[i*3+c])));
   }
 }
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),l.sha256);
 assert.equal(sha(Buffer.from(s.images[1].data,'base64')),preview.sha256);
 assert.equal(pack.assets[1].sha256,l.sha256);
 assert.equal(pack.mediaVerified,null);assert.equal(pack.realEditorChecked,null);
 assert.equal(T.check(x,pack).state,'checked');
});
test('also correctly distinguish both code-associated and straight inputs without preference ordering',()=>{
 const {T}=make();
 for(const kind of ['code-associated-srgb','straight-srgb']){
  const x=fixture(null,kind),p=T.plan(x);assert.equal(p.state,'straight_rgba_proof_ready',JSON.stringify(p));assert.equal(p.locked,kind);
 }
});
test('ambiguous fitting alpha has no fallback; opaque transport still refuses the transparent source',()=>{
 const {T,s}=make(),x=fixture('ambiguous'),p=T.plan(x);
 assert.equal(p.state,'fit_interpretation_refused');assert.equal(p.locked,null);
 assert.equal(p.reasons[0].id,'storage_interpretation_ambiguous');
 assert.equal(T.render(p,{kind:'layer',id:aNew}).state,'blocked');assert.equal(s.images.length,0);
 const b=Buffer.from(x.layers[0].image.png,'base64');
 assert.throws(()=>decodeStill({width:w,height:h,data:x.layers[0].image.png,bytes:b.length,mimeType:'image/png'},640),/unexpected transparency/);
 assert.throws(()=>rgb(x.layers[0].image.png),/must be opaque/);
 assert.throws(()=>rgba(x.pairs[0].background.png),/real RGBA/);
});
test('held-out mismatch and mixed storage refuse all outputs, while retaining fitting interpretation',()=>{
 const {T,s}=make();
 for(const kind of ['heldoutFault','mixed','fakeNovelty','controlDrift']){
   const p=T.plan(fixture(kind));assert.equal(p.state,'withheld_alpha_proof_refused',JSON.stringify(p));assert.equal(p.locked,'linear-associated-srgb');
   const r=T.inspect(p,'pair3');assert.equal(r.state,'failed');
   assert.ok(r.issues.some(f=>['pixels_disagree','inadmissible_storage_values','same_or_insufficiently_different_backdrop_at_fractional_edges','untouched_control_drift'].includes(f.id)),JSON.stringify(r));
   assert.equal(T.render(p,{kind:'layer',id:aLead}).state,'blocked');assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
   assert.equal(s.images.length,0);
 }
});
test('exact source identities and authored fit/withheld split; receipt copies and proof tampering refused',()=>{
 const {T}=make(),x=fixture(),p=T.plan(x),r=wire(T,p);
 assert.throws(()=>T.inspect({...p},'pair3'),/original alphaDesk.plan/);
 const forged=structuredClone(r);forged.assets[0].alphaUnchanged=false;
 assert.equal(T.check(x,forged).state,'blocked');
 const dup=fixture();dup.layers[1].image=dup.layers[0].image;
 assert.throws(()=>T.plan(dup),/duplicate original layer/);
 const wrong=fixture();wrong.pairs[3].observed.sha256='f'.repeat(64);
 assert.throws(()=>T.plan(wrong),/digest differs/);
 const split=fixture();split.pairs[3].role='fit';
 assert.throws(()=>T.plan(split),/fit may not use a withheld layer/);
});
test('public disconnected tool renders actual images and a blocked held-out calibration',{timeout:300000},async ()=>{
 const look='offline-alpha-desk-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('heldoutFault'),prefix='const X='+JSON.stringify(X)+';const p=alphaDesk.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Check the supplied RGBA PNG for straight versus premultiplied alpha using the provided composites on several backdrops.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/alphaDesk\.schema.*alphaDesk\.plan/);
  const a=await send(prefix+'return {state:p.state,assets:[alphaDesk.render(p,{kind:"layer",id:"plaqueB"}),alphaDesk.render(p,{kind:"preview",id:"pair3"})]};');
  assert.equal(a.value.state,'straight_rgba_proof_ready');assert.equal(a.images.length,2);
  assert.deepEqual(a.images.map(z=>sha(Buffer.from(z.data,'base64'))),a.value.assets.map(z=>z.sha256));
  const f=await send('const n=alphaDesk.plan('+JSON.stringify(N)+');const im=alphaDesk.render(n,{kind:"layer",id:"plaqueB"});return {state:n.state,out:im.state,file:alphaDesk.handoff(n).state};');
  assert.deepEqual(f.value,{state:'withheld_alpha_proof_refused',out:'blocked',file:'blocked'});assert.equal(f.images.length,0);
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return alphaDesk.wirePage(p,{offset:'+o+',length:1700});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts),doc=JSON.parse(bytes);assert.equal(sha(bytes),r.sha256);
  assert.deepEqual([doc.assets[1].sha256,doc.previews[3].sha256],a.value.assets.map(q=>q.sha256));
  assert.equal((await send(prefix+'return alphaDesk.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
