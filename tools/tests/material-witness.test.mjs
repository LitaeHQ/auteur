import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {crc32,deflateSync} from 'node:zlib';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/material_witness.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';
import {writeCoveragePng} from '../../mcp/lang/modules/matte_ledger.mjs';
import {exportTexturePack} from '../export/export-texture-pack.mjs';

const w=24,h=18,sha=b=>createHash('sha256').update(b).digest('hex');
const lin=a=>{const x=a/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const enc=a=>Math.min(255,Math.round((a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055)*255));
const norm=a=>{const m=Math.hypot(...a);return a.map(v=>v/m);};
const dot=(a,b)=>a.reduce((s,d,j)=>s+d*b[j],0);
const lower=['baseColor','roughness','metallic','occlusion','normal'];
const coords=[[4,4],[17,6],[9,14],[18,11]];
const material=(x,y)=>{
 const surface=[34+(x*7+y*4)%114,62+(x*3+y*7)%89,93+(x*5+y)%102];
 const orm=[41+(x*8+y*5)%193,113+(x*5+y*3)%113,17+(x*9+y*7)%174];
 const nx=.19*Math.sin(x*.31+y*.15),ny=.40+.13*Math.cos(y*.25+x*.13),nz=Math.sqrt(1-nx*nx-ny*ny);
 const normalDown=[nx,-ny,nz].map(v=>Math.round(127.5*(1+v)));
 return {surface,orm,normalDown};
};
const bump=(src,greenDown)=>norm(src.map((x,j)=>(x/127.5-1)*(j===1&&greenDown?-1:1)));
const bumped=(src,down)=>bump(src,down).map(v=>Math.round(127.5*(1+v)));
function untaggedRgb(buf){
 const init=Buffer.alloc(13),scan=Buffer.alloc(h*(3*w+1));
 init.writeUInt32BE(w);init.writeUInt32BE(h,4);init[8]=8;init[9]=2;
 for(let y=0;y<h;y++)buf.copy(scan,y*(3*w+1)+1,y*w*3,(y+1)*w*3);
 const chunk=(name,d)=>{const a=Buffer.alloc(d.length+12);a.writeUInt32BE(d.length);a.write(name,4,4,'ascii');d.copy(a,8);a.writeUInt32BE(crc32(a.subarray(4,-4)),a.length-4);return a;};
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',init),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function pbrAsset(normalDown){
 const c=Buffer.alloc(w*h*3),rm=Buffer.alloc(w*h),m=Buffer.alloc(w*h),a=Buffer.alloc(w*h),r=Buffer.alloc(w*h*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,d=material(x,y);
  c.set(d.surface,i*3);r.set(d.normalDown,i*3);[a[i],rm[i],m[i]]=d.orm;
 }
 const buf={baseColor:encodeSdrProofRgb(w,h,c),roughness:writeCoveragePng(w,h,rm),occlusion:writeCoveragePng(w,h,a),metallic:writeCoveragePng(w,h,m),normal:untaggedRgb(r)};
 const maps=Object.fromEntries(lower.map(k=>[k,{sha256:sha(buf[k])}]));
 maps.baseColor.transfer='srgb';maps.roughness.packing='roughness';maps.normal.green=normalDown?'down':'up';
 const witnesses=coords.map(at=>{const d=material(...at);return {at,baseColor:d.surface,orm:d.orm,normal:bump(d.normalDown,normalDown)};});
 const out=exportTexturePack({format:'auteur.texture-pack/1',name:'Brass station bezel',width:w,height:h,maps,witnesses},buf);
 assert.equal(out.report.state,'encoded');
 return {glb:out.data.toString('base64'),sha256:sha(out.data)};
}
const presets=[
 {id:'plusTangent',light:norm([.13,.77,.71]),view:norm([.08,.24,.93]),irradiance:[1.2,.95,.8],ambient:[0,0,0],exposure:.84},
 {id:'minusTangent',light:norm([.16,-.76,.69]),view:norm([.02,.16,.95]),irradiance:[.8,1.05,1.3],ambient:[0,0,0],exposure:.84},
 {id:'ambientProof',light:[0,0,1],view:[0,0,1],irradiance:[0,0,0],ambient:[.76,.52,.62],exposure:.84},
 {id:'glancingProof',light:norm([.22,.31,.89]),view:norm([-.2,.48,.84]),irradiance:[.55,.59,.65],ambient:[0,0,0],exposure:.44},
];
function physical(x,y,rig){
 const d=material(x,y),[ao,rough,metal]=d.orm.map(x=>x/255),N=norm(bumped(d.normalDown,true).map(x=>x/127.5-1));
 const L=norm(rig.light),V=norm(rig.view),H=norm(L.map((x,i)=>x+V[i]));
 const nL=dot(N,L),nV=dot(N,V),nH=Math.max(0,dot(N,H)),vH=Math.max(0,dot(V,H)),k=(1-vH)**5;
 const a2=rough*rough*rough*rough;
 const D=a2/(Math.PI*(nH*nH*(a2-1)+1)**2);
 const M=nL>0&&nV>0&&nH>0?D*.5/(nL*Math.hypot(nV*Math.sqrt(1-a2),Math.sqrt(a2))+nV*Math.hypot(nL*Math.sqrt(1-a2),Math.sqrt(a2))):0;
 return d.surface.map((byte,i)=>{
   const C=lin(byte),F=.04+.96*k,metalReflection=C+k*(1-C);
   const fixedAO=(1-metal)*ao*C;
   const val=(nL>0&&nV>0?nL*rig.irradiance[i]*((1-metal)*(C*(1-F)/Math.PI+M*F)+metal*M*metalReflection):0)+rig.ambient[i]*fixedAO;
   return Math.fround(val);
 });
}
function fixture(mode=null){
 const source=pbrAsset(mode!=='inverted');
 const rig=preset=>{
  const out=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)out.set(physical(x,y,preset).map(v=>enc(v*preset.exposure)),(y*w+x)*3);
  if(mode==='referenceFault'&&preset.id==='minusTangent')out[(4*w+4)*3]+=16;
  const png=encodeSdrProofRgb(w,h,out),marks=coords.slice(0,3).map((at,i)=>({id:'c'+i,at,expected:physical(...at,preset).map(v=>enc(v*preset.exposure))}));
  return {...preset,reference:{png:png.toString('base64'),sha256:sha(png)},marks};
 };
 return {format:'auteur.material-witness/1',kernel:'ggx-height-correlated-ao-reference-v1',title:'Quay lacquer swatch',source,size:[w,h],
   mapWitnesses:coords.map((at,i)=>{const m=material(...at);return {id:'m'+i,at,base:m.surface,orm:m.orm,normal:bumped(m.normalDown,true)};}),
   rigs:presets.map(rig),limits:{tol8:0,withinPermille:1000,maxClippedPermille:0}};
}
function mutateGlb(source,change){
 const src=Buffer.from(source.glb,'base64'),oldEnd=20+src.readUInt32LE(12),doc=JSON.parse(src.subarray(20,oldEnd));
 change(doc);
 const json=Buffer.from(JSON.stringify(doc)),padding=Buffer.alloc((4-json.length%4)%4,32),payload=src.subarray(oldEnd);
 const head=Buffer.from(src.subarray(0,20));head.writeUInt32LE(json.length+padding.length,12);
 head.writeUInt32LE(head.length+json.length+padding.length+payload.length,8);
 const b=Buffer.concat([head,json,padding,payload]);
 return {glb:b.toString('base64'),sha256:sha(b)};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.materialWitness};};
function wire(T,p,name='wirePage',key){
 let at=0,q;const parts=[];
 do{q=key?T[name](p,key,{offset:at,length:1024}):T[name](p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return bytes;
}
const decode=png=>decodeSdrProofPicture({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
test('independent forward witness against actual packed maps, exact previews and native linear EXR identity',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'material_swatch_proof_ready',JSON.stringify(p));
 assert.equal(p.rigCoverage.passed,4);assert.ok(p.mapEvidence.every(x=>x.state==='checked'));
 for(const [i,t] of x.rigs.entries()){
  const a=T.render(p,t.id),report=T.inspect(p,t.id);
  assert.equal(sha(Buffer.from(s.images[i].data,'base64')),a.sha256);
  assert.deepEqual(decode(s.images[i].data),decode(t.reference.png));
  assert.equal(report.metrics.within,w*h);
 }
 const pack=JSON.parse(wire(T,p)),r=wire(T,p,'linearPage','plusTangent');
 assert.equal(r.readUInt32LE(0),20000630);assert.equal(r.readUInt32LE(4),2);
 assert.equal(sha(r),pack.outputs.find(z=>z.id==='plusTangent'&&z.kind==='linear').sha256);
 assert.equal(pack.engineInstalled,null);assert.equal(T.check(x,pack).state,'checked');
});
test('opposite signed normal manifest is a real packaging fault, counterfactual diagnosis does not enable output',()=>{
 const {T}=make(),base=T.plan(fixture()),x=fixture('inverted'),p=T.plan(x);
 assert.equal(p.state,'material_witness_refused');assert.notEqual(p.asset.sha256,base.asset.sha256);
 assert.ok(p.mapEvidence.every(m=>m.mismatch.includes('normal')));
 assert.equal(T.inspect(p,'ambientProof').state,'rig_checked');
 for(const k of ['plusTangent','minusTangent']){
   const i=T.inspect(p,k);assert.equal(i.state,'rig_refused');
   assert.ok(i.diagnoses.some(d=>d.hypothesis==='normal-green-inverted'&&d.within===w*h&&!d.applied));
 }
 assert.equal(T.handoff(p).state,'blocked');assert.equal(T.linearPage(p,'plusTangent').state,'blocked');
 assert.equal(T.render(p,'plusTangent').diagnosticOnly,true);
});
test('held-out single pixel/reference tampering, duplicate witnesses and unbound bytes never yield verified outputs',()=>{
 const {T}=make(),x=fixture('referenceFault'),p=T.plan(x);
 assert.equal(p.state,'material_witness_refused');assert.equal(T.inspect(p,'minusTangent').metrics.outside,1);
 assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
 const s=fixture();s.source.sha256='f'.repeat(64);assert.throws(()=>T.plan(s),/SHA-256 differs/);
 const tex=fixture();tex.source=mutateGlb(tex.source,m=>delete m.meshes[0].primitives[0].attributes.TEXCOORD_0);
 assert.throws(()=>T.plan(tex),/canonical swatch attributes/);
 const uri=fixture();uri.source=mutateGlb(uri.source,m=>{m.images[0].uri='file.example';});
 assert.throws(()=>T.plan(uri),/embedded texture image/);
 const y=fixture();y.rigs[1].reference=y.rigs[0].reference;assert.throws(()=>T.plan(y),/decoded reference pixels were reused/);
 const X=fixture(),P=T.plan(X),proof=JSON.parse(wire(T,P));proof.original.asset.binding.base=2;
 assert.throws(()=>T.inspect({...P},'minusTangent'),/original materialWitness.plan/);
 assert.equal(T.check(X,proof).state,'blocked');
});
test('public disconnected material query retrieves genuine preview, linear EXR and unsigned held-out refusal',{timeout:300000},async ()=>{
 const look='offline-material-witness-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('inverted'),prefix='const X='+JSON.stringify(X)+';const p=materialWitness.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 async function collect(name,key=''){
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return materialWitness.'+name+'(p,'+(key?JSON.stringify(key)+',':'')+'{offset:'+o+',length:2200});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),r.sha256);return bytes;
 }
 try{
  const lead=await call('help',{goal:'Can you verify the supplied packed GLB material and check the normal map and roughness lighting response against these witnesses?'});
  assert.match(lead.content.find(x=>x.type==='text').text,/materialWitness\.schema.*materialWitness\.plan/);
  const a=await send(prefix+'return {state:p.state,mask:materialWitness.render(p,"plusTangent")};');
  assert.equal(a.value.state,'material_swatch_proof_ready');assert.equal(a.images.length,1);
  assert.equal(sha(Buffer.from(a.images[0].data,'base64')),a.value.mask.sha256);
  const f=await send('const n=materialWitness.plan('+JSON.stringify(N)+');const im=materialWitness.render(n,"plusTangent");return {state:n.state,out:im.state,file:materialWitness.linearPage(n,"plusTangent").state};');
  assert.deepEqual(f.value,{state:'material_witness_refused',out:'diagnostic_only',file:'blocked'});
  const bytes=await collect('wirePage'),doc=JSON.parse(bytes),exr=await collect('linearPage','plusTangent');
  assert.equal(doc.outputs.find(r=>r.id==='plusTangent'&&r.kind==='linear').sha256,sha(exr));assert.equal(exr.readUInt32LE(0),20000630);
  assert.equal((await send(prefix+'return materialWitness.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
