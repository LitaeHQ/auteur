import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {crc32,deflateSync} from 'node:zlib';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install,generateMatteLedger,idHash32} from '../../mcp/lang/modules/matte_ledger.mjs';

const w=48,h=32,sha=b=>createHash('sha256').update(b).digest('hex');
const names=['Ferry/Hook','Rail.Guard','Café/Sign'];
function encode(buf,tagged=false){
 const init=Buffer.alloc(13),scan=Buffer.alloc(h*(w+1));
 init.writeUInt32BE(w);init.writeUInt32BE(h,4);init[8]=8;
 for(let y=0;y<h;y++){const p=y*(w+1);scan[p]=1;
  for(let x=0;x<w;x++)scan[p+1+x]=buf[y*w+x]-(x?buf[y*w+x-1]:0);
 }
 function chunk(name,data){
  const n=Buffer.alloc(data.length+12);n.writeUInt32BE(data.length);n.write(name,4,4,'ascii');data.copy(n,8);
  n.writeUInt32BE(crc32(n.subarray(4,-4)),n.length-4);return n;
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',init),
  ...(tagged?[chunk('sRGB',Buffer.of(0))]:[]),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function pixel(frame,x,y,mode){
 const dx=frame===13?2:0;
 if(x===15+dx&&y===12&&mode==='overmass')return [200,85,12];
 if(x>=12+dx&&x<28+dx&&y>=9&&y<24)return frame===13?[44,120,54]:[123,63,38];
 if(x>=6+dx&&x<12+dx&&y>=7&&y<20)return [0,0,255];
 if(x>=28+dx&&x<33+dx&&y>=8&&y<17)return [96,0,0];
 return [0,0,0];
}
function assemble(mode=null){
 const ids=[10,13],frames=ids.map(frame=>{
  const mattes=Object.fromEntries(names.map((n,j)=>{
   const a=Buffer.alloc(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)a[y*w+x]=pixel(frame,x,y,mode)[j];
   const png=encode(a,mode==='tagged'&&j===0);return [n,{png:png.toString('base64'),sha256:sha(png)}];
  }));
  return {frame,mattes};
 });
 const witnesses=ids.flatMap(frame=>{
  const dx=frame===13?2:0;
  return [[0,0],[16+dx,13],[29+dx,10],[9+dx,8]].map(([x,y],j)=>{
   const p=pixel(frame,x,y);
   if(mode==='wrong'&&frame===13&&j===1){p[1]--;p[2]++;}
   return {id:'f'+frame+'w'+j,frame,at:[x,y],expected:Object.fromEntries(names.map((n,j)=>[n,p[j]])),background:255-p.reduce((a,b)=>a+b,0)};
  });
 });
 return {format:'auteur.matte-ledger/1',title:'Quay handoff',viewport:[w,h],layer:'CryptoObject',maxRanks:mode==='lowRank'?2:4,
  clock:{source:'quayNative',num:24000,den:1001},names,frames,witnesses};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.matteLedger};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
test('hash basis, named coverage and checked background residual survive multi-frame wire replay',()=>{
 assert.equal(idHash32('foo'),0xf6a5c420);assert.equal(idHash32('hello'),0x248bfa47);
 const {T,s}=make(),x=assemble(),p=T.plan(x);
 assert.equal(p.state,'cryptomatte_ready',JSON.stringify(p));assert.equal(p.coverage.verifiedWitnesses,8);
 const A=T.pick(p,10,[16,13]),B=T.pick(p,13,[18,13]);
 assert.deepEqual(A.ranked.map(z=>z.name),[names[0],names[1],names[2],null]);
 assert.deepEqual(B.ranked.map(z=>z.name),[names[1],names[2],names[0],null]);
 assert.equal(A.remainder,31);assert.equal(B.remainder,37);
 for(const k of names)assert.equal(A.ranked.find(q=>q.name===k).bits,B.ranked.find(q=>q.name===k).bits);
 const m=T.mask(p,13,[names[1],names[2]]);
 assert.equal(m.rawCoverageSha256,sha(Buffer.from(Array.from({length:w*h},(_,i)=>{const a=pixel(13,i%w,Math.floor(i/w));return a[1]+a[2];}))));
 assert.equal(sha(Buffer.from(s.images[0].data,'base64')),m.sha256);
 const pack=wire(T,p);assert.equal(pack.assets.length,2);assert.equal(pack.assets[1].frame,13);
 assert.equal(pack.proofs[1].byteReadback.bad,0);assert.equal(pack.metadata.layer,'CryptoObject');
 assert.equal(T.check(x,pack).state,'checked');
 const changed=structuredClone(pack);changed.assets[1].frame=11;assert.equal(T.check(x,changed).state,'blocked');
});
test('refuse excess named coverage, insufficient ranks, or a separately held-out wrong ID at its exact pixel',()=>{
 const {T,s}=make();
 for(const [kind,id] of [['overmass','named_coverage_exceeds_255'],['lowRank','declared_rank_budget_loses_coverage'],['wrong','named_witness_disagrees']]){
  const p=T.plan(assemble(kind));assert.equal(p.state,'matte_ledger_refused');
  assert.ok(p.failed.flatMap(x=>x.issues).some(x=>x.id===id),JSON.stringify(p));
  assert.equal(T.mask(p,10,[names[0]]).state,'blocked');assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
 }
 assert.equal(s.images.length,0);
});
test('coverage PNG is data, never tagged color, and byte identities and required absent sources are explicit',()=>{
 const {T}=make(),q=assemble();
 assert.throws(()=>T.plan(assemble('tagged')),/untinted coverage PNG/);
 q.frames[1].mattes[names[0]].sha256='f'.repeat(64);assert.throws(()=>T.plan(q),/identity differs/);
 const n=assemble();delete n.frames[0].mattes[names[1]];assert.throws(()=>T.plan(n),/complete original mattes/);
 const p=T.plan(assemble());assert.throws(()=>T.inspect({...p},10),/original matteLedger.plan/);
});
test('public local CLI emits real v2 float32 EXR bytes once, refuses stale proof and bad original data before file creation',()=>{
 const dir=mkdtempSync(join(tmpdir(),'auteur-matte-ledger-'));
 try{
  const path=join(dir,'brief.json'),dest=join(dir,'good'),badpath=join(dir,'wrong.json');
  writeFileSync(path,JSON.stringify(assemble()));writeFileSync(badpath,JSON.stringify(assemble('wrong')));
  const art=generateMatteLedger(assemble()).artifact;
  const cli=(p,d,sha)=>spawnSync(process.execPath,['tools/export/export-matte-ledger.mjs','--spec',p,'--out',d,...(sha?['--expect',sha]:[])],{encoding:'utf8'});
  const ok=cli(path,dest,art.sha256);
  assert.equal(ok.status,0,ok.stderr);assert.equal(JSON.parse(ok.stdout).sha256,art.sha256);
  assert.equal(sha(readFileSync(join(dest,art.assets[0].filename))),art.assets[0].sha256);
  for(const a of art.assets){
   const b=readFileSync(join(dest,a.filename));
   assert.equal(b.readUInt32LE(0),20000630);assert.equal(b.readUInt32LE(4),2);
   assert.ok(b.includes(Buffer.from('CryptoObject00.R\0')));
   assert.ok(b.includes(Buffer.from('/manifest\0')));
  }
  assert.equal(cli(path,dest,art.sha256).status,1);
  assert.equal(cli(path,join(dir,'stale'),'f'.repeat(64)).status,2);assert.equal(existsSync(join(dir,'stale')),false);
  assert.equal(cli(badpath,join(dir,'bad')).status,2);assert.equal(existsSync(join(dir,'bad')),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('public disconnected discovery, live bytes out as selected grayscale and portable proof',{timeout:300000},async ()=>{
 const look='offline-matte-ledger-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=assemble(),N=assemble('wrong'),prefix='const X='+JSON.stringify(X)+';const p=matteLedger.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Pack these supplied named object ID coverage masks into a Cryptomatte EXR without dropping overlapping ranks.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/matteLedger\.schema.*matteLedger\.plan/);
  const a=await send(prefix+'return {state:p.state,mask:matteLedger.mask(p,13,["Café/Sign"])};');
  assert.equal(a.value.state,'cryptomatte_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.mask.sha256);
  const row=(await send(prefix+'return matteLedger.inspect(p,13);')).value,bad=(await send('return matteLedger.inspect(matteLedger.plan('+JSON.stringify(N)+'),13);')).value;
  assert.equal(row.frame,13);assert.equal(row.stats.pixels,X.viewport[0]*X.viewport[1]);assert.equal(row.stats.rankPixelOverflow,0);
  assert.notDeepEqual(row.witnesses,bad.witnesses);
  const f=await send('const n=matteLedger.plan('+JSON.stringify(N)+');const im=matteLedger.mask(n,13,["Café/Sign"]);return {state:n.state,out:im.state,file:matteLedger.handoff(n).state};');
  assert.deepEqual(f.value,{state:'matte_ledger_refused',out:'blocked',file:'blocked'});assert.equal(f.images.length,0);
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return matteLedger.wirePage(p,{offset:'+o+',length:1400});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts),doc=JSON.parse(bytes);assert.equal(sha(bytes),r.sha256);
  assert.equal(doc.assets[1].sha256,a.value.mask.sourceExrSha256);
  assert.equal((await send(prefix+'return matteLedger.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
