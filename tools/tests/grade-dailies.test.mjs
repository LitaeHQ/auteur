import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/grade_dailies.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';
import {exportGradeLut} from '../export/export-sdr-lut.mjs';

const w=140,h=108,sha=b=>createHash('sha256').update(b).digest('hex');
const apply=[6,8,134,91],safe=[111,12,126,37],proof=[12,39,100,86];
const rgb=[[106,158,71],[176,78,79],[62,102,171],[130,162,94],[155,126,132],[76,176,158]];
const isAt=(x,y,r)=>x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];
function charts(){
 return rgb.map((_,x)=>({id:'patch'+x,use:x<4?'train':'chartProbe',candidate:[9+x*15,14,20+x*15,27],reference:[9+x*15,14,20+x*15,27]}));
}
const ctrl=[{id:'instrument',candidate:safe,reference:safe}];
const target=x=>[.73,.86,.63].map((k,c)=>{
 const u=x[c]/255,y=k*(u<=.04045?u/12.92:((u+.055)/1.055)**2.4);
 return Math.round(255*(y<=.0031308?12.92*y:1.055*y**(1/2.4)-.055));
});
function png(frame,reference=false,bad=null){
 const out=Buffer.alloc(w*h*3), chart=charts();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*3;
  const texture=[55+(x*7+y*5+frame*11)%140,53+(x*3+y*11+frame*17)%140,47+(x*9+y*7+frame*23)%148];
  const k=frame===1?chart.findIndex(m=>isAt(x,y,m.candidate)):-1;
  let val=k>=0?rgb[k]:texture;
  if(reference&&isAt(x,y,apply)&&!isAt(x,y,safe))val=target(val);
  if(reference&&bad==='textureMismatch'&&isAt(x,y,proof))val=val.map((c,q)=>q===0?Math.min(255,c+25):c);
  if(reference&&bad==='sourceControl'&&isAt(x,y,safe))val=val.map(c=>Math.min(255,c+25));
  out[i]=val[0];out[i+1]=val[1];out[i+2]=val[2];
 }
 return encodeSdrProofRgb(w,h,out).toString('base64');
}
function spec(bad=null){
 return {format:'auteur.grade-dailies/1',transfer:'srgb',title:'Platform dailies',viewport:[w,h],
   grade:{domain:{min:[0,0,0],max:[255,255,255]},sampling:'tetrahedral'},
   pairs:[
     {id:'chart',role:'fit',candidate:{png:png(1)},reference:{png:png(1,true)},apply,charts:charts(),controls:ctrl},
     {id:'farCut',role:'withheld',candidate:{png:png(2)},reference:{png:png(2,true,bad)},apply,
       checks:[{id:'texture',candidate:proof,reference:proof}],controls:ctrl},
   ]};
}
const make=(E)=>{const s={images:[]};return {s,T:install({GtaError:Error,E,s}).globals.gradeDailies};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
function dec(input){return decodeSdrProofPicture(input,w,h,[],(x,m)=>{if(!x)throw Error(m);});}
test('real Grade fits sampled chart, exact cube passes held-out actual pixels and protected/exterior content stays byte exact',()=>{
 const {T,s}=make(),x=spec(),p=T.plan(x);
 assert.equal(p.state,'graded_sample_proof_ready',JSON.stringify(p));
 assert.equal(p.calibrationMode,'balance');
 const audit=T.inspect(p,'farCut').audit;
 assert.ok(audit.checks[0].meanGain8>10);
 assert.ok(audit.checks[0].after.worst8<=2);
 assert.equal(audit.controls[0].unchangedAfterGrade,true);
 const r=T.render(p,'farCut');
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),r.sha256);
 const pixels=dec({png:s.images[0].data}).rgb,orig=dec(x.pairs[1].candidate).rgb;
 let changes=0,expected=0;
 for(let y=0;y<h;y++)for(let i=0;i<w;i++){
   const j=(y*w+i)*3,same=pixels.subarray(j,j+3).equals(orig.subarray(j,j+3));
   if(!isAt(i,y,apply)||isAt(i,y,safe))assert.ok(same);
   else expected++;
   if(!same)changes++;
 }
 assert.equal(changes,r.audit.changedPixels);assert.equal(expected,r.audit.authorizedPixels);
 const hand=wire(T,p),cube=exportGradeLut(hand.cube.recipe);
 assert.equal(cube.report.state,'ready');
 assert.equal(sha(cube.cube),hand.cube.sha256);
 assert.equal(hand.pairs[1].compositeSha256,r.sha256);
 assert.equal(T.check(x,hand).state,'checked');
});
test('withheld mismatched texture refuses the same locked cube, not a secretly refitted fallback',()=>{
 const {T,s}=make(),ok=T.plan(spec()),fail=T.plan(spec('textureMismatch'));
 assert.equal(ok.state,'graded_sample_proof_ready');
 assert.equal(fail.state,'heldout_raster_refused');
 assert.equal(fail.reason,'heldout_raster_pixels_disagree');
 assert.equal(fail.lutSha256,ok.lutSha256);
 assert.equal(fail.next.firstFailure,'texture');
 assert.equal(T.handoff(fail).state,'blocked');
 const r=T.render(fail,'farCut');
 assert.equal(r.diagnosticOnly,true);assert.equal(s.images.length,1);
});
test('changed protected controls and duplicate decoded roles fail despite colour fit',()=>{
 const {T}=make(),x=spec('sourceControl'),p=T.plan(x);
 assert.equal(p.state,'heldout_raster_refused');
 assert.equal(p.reason,'protected_pair_disagrees');
 assert.equal(T.inspect(p,'farCut').audit.controls[0].unchangedAfterGrade,true);
 assert.equal(T.handoff(p).state,'blocked');
 const y=spec();y.pairs[1].candidate=y.pairs[0].candidate;
 assert.throws(()=>T.plan(y),/reuse the same decoded plate pixels/);
});
test('capture rectangles cannot silently overlap chart probes or controls and provenance is exact',()=>{
 const {T}=make(),x=spec(),a=T.plan(x),out=wire(T,a);
 const tampered=structuredClone(out);tampered.pairs[1].checks[0].after.worst8=22;
 assert.equal(T.check(x,tampered).state,'blocked');
 const y=spec();y.pairs[0].charts[4].reference=y.pairs[0].charts[0].reference;
 assert.throws(()=>T.plan(y),/disjoint/);
 const z=spec();z.pairs[1].checks[0].candidate=[112,15,133,30];z.pairs[1].checks[0].reference=[112,15,133,30];
 assert.throws(()=>T.plan(z),/separate from controls/);
 assert.throws(()=>T.inspect({...a},'farCut'),/original dailies/);
});
test('public disconnected prose discovers, grades PNG, refuses wrong holdout, and transfers exact replayable proof',{timeout:300000},async ()=>{
 const look='offline-grade-dailies-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=spec(),N=spec('textureMismatch'),prefix='const X='+JSON.stringify(X)+';const p=gradeDailies.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Grade these supplied SDR reference plates and verify held-out dailies with protected controls.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/gradeDailies\.schema.*gradeDailies\.plan/);
  const a=await send(prefix+'const r=gradeDailies.render(p,"farCut"); return {state:p.state,mode:p.calibrationMode,sha:r.sha256,cube:p.lutSha256};');
  assert.equal(a.value.state,'graded_sample_proof_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.sha);
  const f=await send('const n=gradeDailies.plan('+JSON.stringify(N)+');return {state:n.state,cube:n.lutSha256,file:gradeDailies.handoff(n).state};');
  assert.deepEqual(f.value,{state:'heldout_raster_refused',cube:a.value.cube,file:'blocked'});
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return gradeDailies.wirePage(p,{offset:'+o+',length:1400});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),r.sha256);assert.equal(JSON.parse(bytes).cube.sha256,a.value.cube);
  assert.equal((await send(prefix+'return gradeDailies.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
