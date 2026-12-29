import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/contour_proof.mjs';
import {readCoveragePng,writeCoveragePng} from '../../mcp/lang/modules/matte_ledger.mjs';
import { sameData } from '../lib/same-data.mjs';

const w=52,h=36,sha=b=>createHash('sha256').update(b).digest('hex');
const shape=(x,y,mode=null)=>{
 const major=x>=4&&y>=4&&x<34&&y<28&&!(x>=12&&x<18&&y>=10&&y<16)&&!(x>=24&&x<26&&y>=20&&y<22);
 const join=x>=34&&x<40&&y>=16&&y<18&&mode!=='removedBridge';
 const side=x>=40&&x<46&&y>=10&&y<24;
 const other=x>=40&&x<44&&y>=28&&y<32;
 return major||join||side||other||mode==='diagonal'&&(x>=2&&x<4&&y>=2&&y<4);
};
function source(W,H,mode){
 const g=Buffer.alloc(W*H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let n=0;
  for(let i=0;i<4;i++)for(let j=0;j<4;j++)if(shape((x+(j+.5)/4)*w/W,(y+(i+.5)/4)*h/H,mode))n++;
  g[y*W+x]=Math.round(255*n/16);
 }
 const p=writeCoveragePng(W,H,g);return {png:p.toString('base64'),sha256:sha(p)};
}
function fixture(mode=null){
 const negative=mode==='removedBridge';
 return {format:'auteur.contour-proof/1',title:'Quay enamel panel',source:{size:[w,h],image:source(w,h,mode==='diagonal'?mode:null)},threshold:128,
  candidates:[3,0],limits:{nativeXorPermille:0,holdoutXorPermille:0,holdoutEdgeMeanMax8:0},
  protected:[{id:'pen',kind:'foreground',rect:[7,7,9,10]},{id:'protectedHole',kind:'background',rect:[12,10,14,12]}],
  heldout:[
    {id:'twice',size:[104,72],image:source(104,72,negative?mode:null),marks:[{id:'station',at:[18,12],range:[255,255]},
     {id:'hole',at:[25,21],range:[0,0]},{id:'bridge',at:[74,33],range:negative?[0,0]:[255,255]}]},
    {id:'half',size:[26,18],image:source(26,18),marks:[{id:'station',at:[5,4],range:[255,255]},
     {id:'hole',at:[7,6],range:[0,0]}]}
  ]};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.contourProof};};
function wire(T,p,name='wirePage'){
 let at=0,q;const parts=[];
 do{q=T[name](p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return bytes;
}
const decode=(png,w,h)=>readCoveragePng({png,sha256:sha(Buffer.from(png,'base64'))},w,h,[],(x,m)=>{if(!x)throw Error(m);}).bytes;
test('preserve both signed holes and a thin bridge with actual grayscale byte and editable SVG output',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'editable_svg_ready',JSON.stringify(p));
 assert.equal(p.choice.tolerancePx,0);assert.equal(p.topology.holes,2);assert.equal(p.topology.components,2);
 assert.equal(p.attempts[0].issues[0].state,'collapsed_ring');
 const p2=T.inspect(p,'twice');
 assert.equal(p2.quality.xor,0);assert.equal(p2.quality.edgeMean8,0);
 const proof=JSON.parse(wire(T,p)),svg=wire(T,p,'svgPage');
 assert.equal(sha(svg),proof.svg.sha256);
 assert.equal(proof.rings.filter(p=>p.winding==='counterclockwise').length,2);
 assert.match(svg.toString(),/fill-rule="evenodd"/);assert.equal((svg.toString().match(/M/g)||[]).length,4);
 const a=T.render(p,'twice');
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),a.sha256);
 sameData(decode(s.images[0].data,104,72),decode(x.heldout[0].image.png,104,72));
 assert.equal(T.check(x,proof).state,'checked');
});
test('withheld missing thin bridge keeps the original frozen choice but cannot issue an editable SVG',()=>{
 const {T,s}=make(),x=fixture('removedBridge'),p=T.plan(x);
 assert.equal(p.state,'withheld_contour_refused',JSON.stringify(p));
 assert.equal(p.choice.tolerancePx,0);
 assert.equal(p.failed[0].reference,'twice');assert.ok(p.failed[0].issues.some(x=>x.id==='heldout_topology_differs'));
 const z=T.inspect(p,'twice');
 assert.equal(z.quality.referenceTopology.components,3);assert.equal(z.quality.actualTopology.components,2);
 assert.equal(z.marks.find(m=>m.id==='bridge').actual8,255);
 assert.equal(T.svgPage(p).state,'blocked');assert.equal(T.handoff(p).state,'blocked');
 const r=T.render(p,'twice');assert.equal(r.diagnosticOnly,true);assert.equal(s.images.length,1);
});
test('touching corner contours never infer foreground connectivity, and native protected labels cannot contradict the source',()=>{
 const {T}=make(),p=T.plan(fixture('diagonal'));
 assert.equal(p.state,'native_contour_refused');assert.equal(p.issue.state,'ambiguous_diagonal_contact');assert.deepEqual(p.issue.at,[4,4]);
 assert.equal(T.svgPage(p).state,'blocked');
 const x=fixture();x.protected[0].kind='background';x.protected.push({id:'protectedBody',kind:'foreground',rect:[6,6,8,8]});
 const q=T.plan(x);assert.equal(q.state,'native_contour_refused');assert.equal(q.issue.id,'protected_region_disagrees_with_original');
});
test('actual chosen simplification removes traced stair vertices without changing a topology or native protected pixels',()=>{
 const {T}=make(),x=fixture();
 // A new simple large diagonal is exact in actual independent supersampled references.
 // Mild raster losses are bounded and covered by the held-out marks.
 const mk=(W,H)=>{
   const a=Buffer.alloc(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    let n=0; for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const X=(x+(i+.5)/4)*w/W,Y=(y+(j+.5)/4)*h/H;
      if(X>=4&&Y>=4&&Y<28&&X<32+(Y-4)/3&&!(X>=12&&X<18&&Y>=10&&Y<16))n++;
    }
    a[y*W+x]=Math.round(n*255/16);
   }
   const b=writeCoveragePng(W,H,a); return {png:b.toString('base64'),sha256:sha(b)};
 };
 x.source.image=mk(w,h);for(const q of x.heldout)q.image=mk(...q.size);
 x.heldout[0].marks=x.heldout[0].marks.filter(m=>m.id!=='bridge');
 x.candidates=[.8,0];x.limits={nativeXorPermille:25,holdoutXorPermille:35,holdoutEdgeMeanMax8:80};
 const p=T.plan(x);
 assert.equal(p.state,'editable_svg_ready',JSON.stringify(p));
 assert.equal(p.choice.tolerancePx,.8);assert.ok(p.choice.vertices<p.choice.nativeVertices);
});
test('proof roundtrip rejects mutated ring metadata, missing source and profile or scale substitution',()=>{
 const {T}=make(),x=fixture(),p=T.plan(x),q=JSON.parse(wire(T,p));
 assert.throws(()=>T.inspect({...p},'half'),/original contourProof.plan/);
 q.rings[1].parent=99;assert.equal(T.check(x,q).state,'blocked');
 const n=fixture();n.heldout[0].image.sha256='f'.repeat(64);assert.throws(()=>T.plan(n),/identity differs/);
 const m=fixture();m.heldout[0].size[0]++;assert.throws(()=>T.plan(m),/same facing, aspect/);
});
test('public disconnected workflow discovers supplied contours and transfers exact SVG plus proof',{timeout:300000},async ()=>{
 const look='offline-contour-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('removedBridge'),prefix='const X='+JSON.stringify(X)+';const p=contourProof.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 async function collect(name){
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return contourProof.'+name+'(p,{offset:'+o+',length:1400});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),r.sha256);return bytes;
 }
 try{
  const lead=await call('help',{goal:'Vectorize the supplied PNG matte into editable SVG contours and keep the holes and fine bridges.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/contourProof\.schema.*contourProof\.plan/);
  const a=await send(prefix+'return {state:p.state,mask:contourProof.render(p,"twice")};');
  assert.equal(a.value.state,'editable_svg_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.mask.sha256);
  const f=await send('const n=contourProof.plan('+JSON.stringify(N)+');const im=contourProof.render(n,"twice");return {state:n.state,out:im.state,file:contourProof.svgPage(n).state};');
  assert.deepEqual(f.value,{state:'withheld_contour_refused',out:'diagnostic_only',file:'blocked'});
  const bytes=await collect('wirePage'),doc=JSON.parse(bytes),svg=await collect('svgPage');
  assert.equal(doc.svg.sha256,sha(svg));assert.ok(svg.toString().startsWith('<svg'));
  assert.equal((await send(prefix+'return contourProof.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
