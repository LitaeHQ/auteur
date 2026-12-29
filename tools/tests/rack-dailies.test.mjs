import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/rack_dailies.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';

const w=188,h=96,sha=b=>createHash('sha256').update(b).digest('hex');
const name=['Dial','Sign','Static'];
const fids=[14,16,19,21,24,28,30];
const ratios=[[.34,1.10],[.39,1.04],[.52,.83],[.67,.67],[.91,.54],[1.08,.38],[1.14,.36]];
const rect=(i,f)=>[6+i*60+(f%2),14,58+i*60+(f%2),82];
function shape(i,f){
 const r=rect(i,f),c=(r[0]+r[2])/2;
 return {rect:r,edge:[[c+5,73],[c-5,23]]};
}
function encode(p){return Math.round(255*(p<=.0031308?12.92*p:1.055*p**(1/2.4)-.055));}
function row(f,mode=null){
 const j=fids.indexOf(f),b=Buffer.alloc(w*h*3),marks=Object.fromEntries(name.map((n,i)=>[n,shape(i,f)]));
 let [near,far]=ratios[j],control=.42;
 if(mode==='reverse'&&f===24)[near,far]=[.46,.96];
 if(mode==='blurControl'&&f===28)control=.68;
 if(mode==='badLine'&&f===30){const z=marks.Sign.edge;z[0][0]+=1.3;z[1][0]+=1.3;}
 if(mode==='wrongPolarity'&&f===16)marks.Dial.edge.reverse();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=name.findIndex((_,i)=>{const a=rect(i,f);return x>=a[0]&&x<a[2]&&y>=a[1]&&y<a[3];});
  let v;
  if(i<0){v=[62+(x+y+f*7)%29,78+(x*2+y*7+f)%31,68+(3*x+y+f*2)%27];}
  else{
   const [[ax,ay],[bx,by]]=shape(i,f).edge,dx=bx-ax,dy=by-ay,d=((x+.5-ax)*(-dy)+(y+.5-ay)*dx)/Math.hypot(dx,dy);
   const p=1/(1+Math.exp(-d/[near,far,control][i]));
   v=[.105+.60*p,.148+.58*p,.145+.55*p].map(encode);
  }
  const k=(y*w+x)*3;b[k]=v[0];b[k+1]=v[1];b[k+2]=v[2];
 }
 const bytes=encodeSdrProofRgb(w,h,b);
 return {frame:f,png:bytes.toString('base64'),sha256:sha(bytes),marks};
}
const fixture=(mode)=>({format:'auteur.rack-dailies/1',transfer:'srgb',title:'Clock and gate',
 viewport:[w,h],clock:{source:'laneA',num:24000,den:1001},
 roles:{near:name[0],far:name[1],control:name[2]},
 windows:{near:[14,16],transfer:[19,21,24],far:[28,30]},
 frames:fids.map(f=>row(f,mode))});
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.rackDailies};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const pic=(png,w,h)=>decodeSdrProofPicture({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
test('encoded pixels witness a two-detail focus pull under an independent static control and exact native time',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'sampled_rack_proof_ready',JSON.stringify(p));
 assert.deepEqual(p.coverage,{declared:7,present:7,checked:7});
 assert.deepEqual([p.transition.lastNearDominant,p.transition.firstFarDominant],[19,24]);
 const a=T.inspect(p,14),b=T.inspect(p,30);
 assert.ok(a.roles.Dial.mtf50>.26 && a.roles.Sign.mtf50<.13 && b.roles.Dial.mtf50<.13 && b.roles.Sign.mtf50>.26);
 assert.ok(a.roles.Dial.widthPx<2 && a.roles.Sign.widthPx>4);
 assert.ok(Math.abs(a.roles.Static.mtf50-b.roles.Static.mtf50)<.006);
 const image=T.render(p),wireProof=wire(T,p);
 assert.equal(image.sha256,sha(Buffer.from(s.images[0].data,'base64')));
 assert.equal(image.sha256,wireProof.proofStrip.sha256);
 assert.equal(T.check(x,wireProof).state,'checked');
 assert.equal(wireProof.cutNote.earliestMeasuredFarDominant,24);
 assert.equal(wireProof.clock.den,1001);assert.equal(wireProof.runtimeFocus,null);assert.equal(wireProof.betweenFrames,null);
 const [iw,ih]=image.viewport,data=pic(s.images[0].data,iw,ih);
 for(const tile of image.tiles){
   const b=pic(x.frames.find(y=>y.frame===tile.frame).png,w,h),[x0,y0,x1,y1]=tile.source,[l,t,r,d]=tile.strip;
   assert.deepEqual([r-l,d-t],[x1-x0,y1-y0]);
   for(let c=0;c<d-t;c++)assert.deepEqual(data.subarray(((t+c)*iw+l)*3,((t+c)*iw+r)*3),b.subarray(((y0+c)*w+x0)*3,((y0+c)*w+x1)*3));
 }
});
test('strong end holds cannot override a focus reversal in the transfer',()=>{
 const {T}=make(),p=T.plan(fixture('reverse')),q=T.inspect(p,24);
 assert.equal(p.state,'blocked');assert.deepEqual(p.failed,[24]);
 assert.ok(q.issues.some(r=>r.id==='transfer_reverses_at_sample'));
 assert.deepEqual([T.inspect(p,14).state,T.inspect(p,30).state],['checked','checked']);
 assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');assert.equal(T.render(p).diagnosticOnly,true);
});
test('control drift, incorrect edge registration and reversed polarity are explicit refusals',()=>{
 const {T}=make();
 for(const [x,f,id] of [['blurControl',28,'stationary_control_drift'],['badLine',30,'edge_off_declared_line'],
     ['wrongPolarity',16,'edge_bright_side_reversed']]){
   const p=T.plan(fixture(x));assert.equal(p.state,'blocked');
   assert.ok(T.inspect(p,f).issues.some(v=>v.id===id),JSON.stringify(T.inspect(p,f)));
 }
});
test('a missing sample, a reenvelope of identical decoded pixels, or a stale hash cannot stand in for proof',()=>{
 const {T}=make(),x=fixture();
 x.frames.splice(3,1);
 let p=T.plan(x);assert.equal(T.inspect(p,21).issues[0].id,'missing_declared_frame');assert.equal(T.handoff(p).state,'blocked');
 const d=fixture();d.frames[1]={...d.frames[0],frame:16};
 p=T.plan(d);assert.ok(T.inspect(p,16).issues.some(y=>y.id==='decoded_frame_reused'));
 const stale=fixture();stale.frames[0].sha256='0'.repeat(64);assert.throws(()=>T.plan(stale),/digest differs/);
 const overlapping=fixture();overlapping.frames[0].marks.Sign=overlapping.frames[0].marks.Dial;assert.throws(()=>T.plan(overlapping),/must not overlap/);
});
test('portable proof is exact re-evaluation, not copied state, and geometry cannot be smuggled through a receipt',()=>{
 const {T}=make(),x=fixture(),p=T.plan(x),obj=wire(T,p);
 assert.throws(()=>T.inspect({...p},14),/original rackDailies.plan/);
 const altered=structuredClone(obj);altered.cutNote.earliestMeasuredFarDominant=21;
 assert.equal(T.check(x,altered).state,'blocked');
 const f=fixture();f.clock.source='laneB';assert.equal(T.check(f,obj).state,'blocked');
});
test('public disconnected discovery, replayable wire proof and actual negative image strip',{timeout:300000},async ()=>{
 const look='offline-rack-dailies-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('reverse'),prefix='const X='+JSON.stringify(X)+';const p=rackDailies.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Check the supplied rack focus dailies for a sharp-to-soft switch and an unchanged stationary control.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/rackDailies\.schema.*rackDailies\.plan/);
  const a=await send(prefix+'const r=rackDailies.render(p); return {state:p.state,sha:r.sha256};');
  assert.equal(a.value.state,'sampled_rack_proof_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.sha);
  const f=await send('const n=rackDailies.plan('+JSON.stringify(N)+');const im=rackDailies.render(n);return {state:n.state,diagnostic:im.diagnosticOnly,file:rackDailies.handoff(n).state};');
  assert.deepEqual(f.value,{state:'blocked',diagnostic:true,file:'blocked'});assert.equal(f.images.length,1);
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return rackDailies.wirePage(p,{offset:'+o+',length:1400});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),r.sha256);assert.equal(JSON.parse(bytes).proofStrip.sha256,a.value.sha);
  assert.equal((await send(prefix+'return rackDailies.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
