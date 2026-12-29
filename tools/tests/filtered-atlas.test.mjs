import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/filtered_atlas.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const lin=a=>{const x=a/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const srgb=a=>Math.min(255,Math.round((a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055)*255));
const dims=[[20,12],[12,20]],ids=['brick','lattice'];
const original=(j,x,y)=>j?[37+x*13,210-y*8,55+(x*2+y*7)%180]:[18+(x*13+y*3)%227,45+x*7,197-(y*5+x*2)%116];
function makeTile(j){
 const [w,h]=dims[j],buf=Buffer.alloc(w*h*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*3,z=original(j,x,y);
  buf[i]=z[0];buf[i+1]=z[1];buf[i+2]=z[2];
 }
 const png=encodeSdrProofRgb(w,h,buf);
 return {id:ids[j],size:dims[j],address:j?'repeat':'clamp',quarterTurn:j===1,image:{png:png.toString('base64'),sha256:sha(png)}};
}
function texel(j,lev,x,y){
 const [w,h]=dims[j],f=2**lev,address=(p,d)=>j?((p%d)+d)%d:Math.max(0,Math.min(d-1,p));
 x=address(x,w/f);y=address(y,h/f);
 const colors=[];
 for(let q=0;q<f;q++)for(let t=0;t<f;t++)colors.push(original(j,f*x+t,f*y+q).map(lin));
 return [0,1,2].map(c=>srgb(colors.reduce((n,v)=>n+v[c],0)/(f*f)));
}
function sampler(j,[u,v],lod){
 function sample(lev){
  const [w,h]=dims[j],f=2**lev,xx=w*u/f-.5,yy=h*v/f-.5,x=Math.floor(xx),y=Math.floor(yy),fx=xx-x,fy=yy-y;
  const samples=[[x,y,(1-fx)*(1-fy)],[x+1,y,fx*(1-fy)],[x,y+1,(1-fx)*fy],[x+1,y+1,fx*fy]];
  return [0,1,2].map(c=>samples.reduce((n,[x,y,m])=>n+lin(texel(j,lev,x,y)[c])*m,0));
 }
 const L=Math.floor(lod),mix=lod-L,z=sample(L),s=sample(Math.ceil(lod));return z.map((n,i)=>srgb((1-mix)*n+mix*s[i]));
}
function fixture(mode=null){
 const probes=ids.flatMap((id,j)=>[[[.25,.34],0],[[0,.61],.75],[[.71,1],2]].map(([uv,lod],k)=>{
  const rgb=sampler(j,uv,lod);if(mode==='wrongWitness'&&j===1&&k===1)rgb[0]+=20;
  return {id:id+k,tile:id,uv,lod,expected:rgb};
 }));
 return {format:'auteur.filtered-atlas/1',title:'Threshold panels',transfer:'srgb',throughLevel:2,gutter:1,tiles:[0,1].map(makeTile),
   layouts:[{id:'undersized',size:[32,32]},{id:'canvasA',size:[64,32],pins:{brick:{guardOrigin:[0,0],turn:0},lattice:{guardOrigin:[28,0],turn:90}}}],probes};
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.filteredAtlas};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const pic=(png,w,h)=>decodeSdrProofPicture({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
test('exact explicit mip PNGs preserve unscaled base, rotated UVs, level edges and real sampler references',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'explicit_mip_atlas_ready',JSON.stringify(p));
 assert.equal(p.tried[0].state,'total_padded_area_exceeds_atlas');assert.equal(p.coverage.checkedProbes,6);
 assert.ok(p.automaticMipGuardDifferences>0);
 const ins=T.inspect(p,{tile:'lattice'});
 assert.equal(ins.placement.turn,90);assert.equal(ins.levels.length,3);
 assert.deepEqual(ins.placement.interior,[32,4,52,16]);
 const q=T.sample(p,{tile:'lattice',uv:[.92,0],lod:1.41});
 assert.deepEqual(q.rgb,sampler(1,[.92,0],1.41));assert.equal(q.independentWitness,false);
 const packet=wire(T,p);assert.equal(packet.hardwareSamplingVerified,null);
 for(let lev=0;lev<=2;lev++){
   const a=T.render(p,lev),buf=pic(s.images[lev].data,...a.viewport);
   assert.equal(a.sha256,sha(Buffer.from(s.images[lev].data,'base64')));assert.equal(packet.levels[lev].sha256,a.sha256);
   for(const [j,tile] of packet.tiles.entries()){
    const [l,t,r,d]=packet.levels[lev].tiles[tile.id].guard,[X,Y]=packet.levels[lev].tiles[tile.id].interior,f=2**lev;
    for(let y=t;y<d;y++)for(let x=l;x<r;x++){
     const [a,b]=j?[y-Y,dims[1][1]/f-1-(x-X)]:[x-X,y-Y];
     const k=(y*aReportWidth(lev)+x)*3;
     assert.deepEqual([...buf.subarray(k,k+3)],texel(j,lev,a,b));
    }
   }
 }
 assert.equal(T.check(x,packet).state,'checked');
});
const aReportWidth=lev=>64/(2**lev);
test('wrong withheld edge probe refuses every mip without retrying a different choice',()=>{
 const {T,s}=make(),x=fixture('wrongWitness'),p=T.plan(x);
 assert.equal(p.state,'atlas_sampler_refused');assert.equal(p.layout.id,'canvasA');assert.equal(p.failed[0].id,'lattice1');
 assert.equal(T.render(p,1).state,'blocked');assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');assert.equal(s.images.length,0);
 assert.equal(T.inspect(p,{tile:'lattice',level:2}).levels[0].tiles.lattice.checkedTexels,35);
});
test('pinned collision, impossible size and unauthentic proof do not acquire a layout',()=>{
 const {T}=make(),x=fixture();
 x.layouts[1].pins.lattice.guardOrigin=[20,0];
 const p=T.plan(x);assert.equal(p.state,'atlas_layout_refused');assert.ok(p.tried.some(y=>y.state==='pinned_guards_overlap'));
 assert.equal(T.inspect(p).state,'atlas_layout_refused');
 const X=fixture(),P=T.plan(X),proof=wire(T,P);
 assert.throws(()=>T.inspect({...P}),/original filteredAtlas.plan/);
 proof.tiles[1].turn=0;assert.equal(T.check(X,proof).state,'blocked');
 const src=fixture();src.tiles[1].image.sha256='f'.repeat(64);assert.throws(()=>T.plan(src),/PNG digest differs/);
 const nonDiv=fixture();nonDiv.throughLevel=3;assert.throws(()=>T.plan(nonDiv),/divide cleanly/);
});
test('an unpinned deterministic packing remains tied to the same source witnesses',()=>{
 const {T}=make(),x=fixture();
 x.layouts[1].pins={};
 const p=T.plan(x);assert.equal(p.state,'explicit_mip_atlas_ready',JSON.stringify(p));assert.equal(p.coverage.checkedProbes,6);
 assert.deepEqual(T.plan(x).layout,p.layout);
});
test('public disconnected discovery, actual mip textures and tampered held-out route',{timeout:300000},async ()=>{
 const look='offline-filtered-atlas-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('wrongWitness'),prefix='const X='+JSON.stringify(X)+';const p=filteredAtlas.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Pack the supplied PNG texture tiles into a texture atlas with explicit mipmaps and no tile bleed.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/filteredAtlas\.schema.*filteredAtlas\.plan/);
  const a=await send(prefix+'return {state:p.state,assets:[0,1,2].map(i=>filteredAtlas.render(p,i))};');
  assert.equal(a.value.state,'explicit_mip_atlas_ready');assert.equal(a.images.length,3);
  assert.deepEqual(a.images.map(z=>sha(Buffer.from(z.data,'base64'))),a.value.assets.map(z=>z.sha256));
  const f=await send('const n=filteredAtlas.plan('+JSON.stringify(N)+');const im=filteredAtlas.render(n,1);return {state:n.state,out:im.state,file:filteredAtlas.handoff(n).state};');
  assert.deepEqual(f.value,{state:'atlas_sampler_refused',out:'blocked',file:'blocked'});assert.equal(f.images.length,0);
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return filteredAtlas.wirePage(p,{offset:'+o+',length:1400});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts),doc=JSON.parse(bytes);assert.equal(sha(bytes),r.sha256);
  assert.deepEqual(doc.levels.map(q=>q.sha256),a.value.assets.map(q=>q.sha256));
  assert.equal((await send(prefix+'return filteredAtlas.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
