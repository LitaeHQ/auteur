import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/key_art.mjs';
import {encodeSdrProofRgb,decodeSdrProofPicture} from '../../mcp/lang/modules/caption_desk.mjs';

const w=180,h=120,sha=b=>createHash('sha256').update(b).digest('hex');
const sizes=[[120,68],[84,84],[55,100]], names=['wide','square','portrait'];
const role={hero:'badge',keep:['badge','line'],exclude:['boom']};
const track=(l,t,ww,hh,kind=0)=>{
 const a=Buffer.alloc(ww*hh);
 for(let y=0;y<hh;y++)for(let x=0;x<ww;x++){
   const u=(x-(ww-1)/2)/(ww/2),v=(y-(hh-1)/2)/(hh/2),r=u*u+v*v;
   a[y*ww+x]=kind===1?(r<=1.05?(x+y)%4===0?105:241:0):kind===2?(x===y%ww?1:0):r<=1.03&&r>.18?255:0;
 }
 return {rect:[l,t,l+ww,t+hh],alpha8:a.toString('base64'),sha256:sha(a)};
};
function plate(id,j,mode){
 const b=Buffer.alloc(w*h*3),dx=[0,1,-1][j];
 const masks={badge:track(92+dx,44,16,16),line:track(107+dx,61,11,11,1),
   boom:mode==='withheldIntrusion'&&j===2?track(46,45,2,2,2):track(13,50,5,5,2)};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*3;
  b[i]=40+(x*2+y*7+j*3)%140;b[i+1]=65+(x*7+y*2+j*11)%140;b[i+2]=45+(x*5+y*3+j*13)%155;
  for(const [k,v] of Object.entries(masks)){
    const [l,t,r,d]=v.rect;
    if(x>=l&&x<r&&y>=t&&y<d){
      const a=Buffer.from(v.alpha8,'base64')[(y-t)*(r-l)+x-l];if(a){b[i]=k==='badge'?230:46;b[i+1]=k==='line'?255:95;b[i+2]=k==='boom'?210:69;}
    }
  }
 }
 const bytes=encodeSdrProofRgb(w,h,b);
 return {id,use:j?'withheld':'fit',png:bytes.toString('base64'),sha256:sha(bytes),masks};
}
const format='auteur.key-art/1';
function fixture(mode=null){
 const profiles=names.map((id,j)=>({id,size:sizes[j],safe:{badge:[8,7,sizes[j][0]-8,sizes[j][1]-7],line:[7,7,sizes[j][0]-7,sizes[j][1]-7]}}));
 return {format,transfer:'srgb',title:'Stills at the counter',viewport:[w,h],roles:role,profiles,
   families:[
    {id:'tooLeft',cells:[[.5,.45,.055,.05]],origins:{wide:{bounds:[18,19,20,23]},square:{bounds:[57,12,60,15]},portrait:{bounds:[70,5,75,8]}}},
    {id:'familyA',cells:[[.5,.45,.055,.05]],origins:{wide:{bounds:[39,19,45,23]},square:{bounds:[55,11,61,19]},portrait:{bounds:[70,5,75,8]}}},
    {id:'familyB',cells:[[.43,.45,.055,.05]],origins:{wide:{bounds:[50,18,53,24]},square:{bounds:[62,12,65,16]},portrait:{bounds:[75,5,79,8]}}},
   ],
   cover:'brightTake',plates:[plate('framingFit',0,mode),plate('brightTake',1,mode),plate('afterHold',2,mode)],
 };
}
const make=()=>{const s={images:[]};return {s,T:install({GtaError:Error,E:{als:new AsyncLocalStorage()},s}).globals.keyArt};};
function wire(T,p){
 let at=0,q;const parts=[];
 do{q=T.wirePage(p,{offset:at,length:1024});parts.push(Buffer.from(q.base64,'base64'));at=q.next;}while(at!==null);
 const bytes=Buffer.concat(parts);assert.equal(sha(bytes),q.sha256);return JSON.parse(bytes);
}
const pic=(png,w,h)=>decodeSdrProofPicture({png},w,h,[],(x,m)=>{if(!x)throw Error(m);}).rgb;
test('choose the first joint feasible shared anchor across profiles, and render exact PNG crops only from the withheld cover',()=>{
 const {T,s}=make(),x=fixture(),p=T.plan(x);
 assert.equal(p.state,'native_key_art_ready',JSON.stringify(p));
 assert.equal(p.choice.family,'familyA');assert.equal(p.tried.length,2);
 assert.equal(p.tried[0].profiles.wide.admitted,0);assert.ok(p.tried[0].profiles.square.admitted>0);
 assert.equal(p.coverage.checkedPairs,9);
 const proof=wire(T,p);assert.equal(proof.assets.length,3);assert.equal(proof.rightsCleared,null);
 const original=pic(x.plates[1].png,w,h);
 for(const [id,asset] of proof.assets.entries()){
  const res=T.render(p,asset.profile),bytes=Buffer.from(s.images[id].data,'base64'),[ww,hh]=res.viewport,[l,t,r,b]=res.crop;
  assert.equal(sha(bytes),asset.sha256);assert.deepEqual([r-l,b-t],[ww,hh]);
  const m=pic(s.images[id].data,ww,hh);
  for(let y=0;y<hh;y++)assert.deepEqual(m.subarray(y*ww*3,(y+1)*ww*3),original.subarray(((t+y)*w+l)*3,((t+y)*w+r)*3));
  assert.equal(res.sourceId,'brightTake');
  const metrics=T.inspect(p,asset.profile,'afterHold');
  assert.equal(metrics.exclude.boom.insideAlpha,0);assert.equal(metrics.keep.badge.actualPermille,1000);
 }
 assert.equal(T.check(x,proof).state,'checked');
});
test('nonzero translucent withheld exclusion quarantines all assets, even when later family can pass',()=>{
 const {T,s}=make(),x=fixture('withheldIntrusion'),p=T.plan(x);
 assert.equal(p.choice.family,'familyA');assert.equal(p.tried.length,2);
 assert.equal(p.state,'heldout_family_refused');
 assert.deepEqual(p.failed.map(v=>[v.profile,v.plate]),[['wide','afterHold']]);
 const m=T.inspect(p,'wide','afterHold');
 assert.equal(m.exclude.boom.insideAlpha,2);assert.equal(m.keep.badge.actualPermille,1000);
 for(const k of names)assert.equal(T.render(p,k).state,'blocked');
 assert.equal(s.images.length,0);assert.equal(T.handoff(p).state,'blocked');assert.equal(T.wirePage(p).state,'blocked');
 const eligible=structuredClone(x);eligible.families=[eligible.families[2]];
 assert.equal(T.plan(eligible).state,'native_key_art_ready');
});
test('different successful individual cells cannot be falsely combined across an incompatible joint family',()=>{
 const {T}=make(),x=fixture();
 x.families=[{id:'separate',cells:[[.5,.45,.025,.05],[.6,.45,.025,.05]],origins:{wide:{bounds:[40,21,40,21]},square:{bounds:[50,14,50,14]},portrait:{bounds:[72,7,72,7]}}}];
 const p=T.plan(x);assert.equal(p.state,'no_shared_fitting_cell',JSON.stringify(p));
 assert.ok(p.tried[0].profiles.wide.admitted);assert.equal(p.tried[0].profiles.square.admitted,0);
 assert.ok(p.tried[1].profiles.square.admitted);assert.equal(p.tried[1].profiles.wide.admitted,0);
 assert.equal(T.inspect(p,'wide','brightTake').reason,'no_joint_fitting_choice_available');
});
test('hashed masks, separate real source pictures, required complete identities and exact artifacts',()=>{
 const {T}=make(),x=fixture(),p=T.plan(x),r=wire(T,p);
 assert.throws(()=>T.inspect({...p},'square','brightTake'),/original keyArt.plan/);
 const forged=structuredClone(r);forged.assets[0].crop[0]++;
 assert.equal(T.check(x,forged).state,'blocked');
 const dup=fixture();dup.plates[2]={...dup.plates[1],id:'afterHold'};
 assert.throws(()=>T.plan(dup),/distinct decoded source/);
 const shown=fixture();shown.plates[2].masks.boom.sha256='f'.repeat(64);
 assert.throws(()=>T.plan(shown),/alpha mask byte identity/);
 const missing=fixture();delete missing.plates[0].masks.boom;
 assert.throws(()=>T.plan(missing),/original role masks/);
});
test('public disconnected public query yields exact positive images and refusal with no rendered output',{timeout:300000},async ()=>{
 const look='offline-key-art-'+randomUUID();
 process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+look:join(tmpdir(),look);
 process.env.AUTEUR_DATA=join(tmpdir(),look+'-missing');
 process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');
 const X=fixture(),N=fixture('withheldIntrusion'),prefix='const X='+JSON.stringify(X)+';const p=keyArt.plan(X);';
 async function send(code){
  const r=await call('run',{code}),t=r.content.find(v=>v.type==='text').text;
  assert.ok(!r.isError,t);assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
  return {value:JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images:r.content.filter(v=>v.type==='image')};
 }
 try{
  const lead=await call('help',{goal:'Make portrait and landscape key art from the provided PNG stills with protected masks and exclude the boom.'});
  assert.match(lead.content.find(x=>x.type==='text').text,/keyArt\.schema.*keyArt\.plan/);
  const a=await send(prefix+'return {state:p.state,assets:X.profiles.map(q=>keyArt.render(p,q.id))};');
  assert.equal(a.value.state,'native_key_art_ready');assert.equal(a.images.length,3);
  assert.deepEqual(a.images.map(z=>sha(Buffer.from(z.data,'base64'))),a.value.assets.map(z=>z.sha256));
  const f=await send('const n=keyArt.plan('+JSON.stringify(N)+');const im=keyArt.render(n,"square");return {state:n.state,out:im.state,file:keyArt.handoff(n).state};');
  assert.deepEqual(f.value,{state:'heldout_family_refused',out:'blocked',file:'blocked'});assert.equal(f.images.length,0);
  const parts=[];let o=0,r;
  do{r=(await send(prefix+'return keyArt.wirePage(p,{offset:'+o+',length:1700});')).value;parts.push(Buffer.from(r.base64,'base64'));o=r.next;}
  while(o!==null);
  const bytes=Buffer.concat(parts);assert.equal(sha(bytes),r.sha256);assert.deepEqual(JSON.parse(bytes).assets.map(q=>q.sha256),a.value.assets.map(q=>q.sha256));
  assert.equal((await send(prefix+'return keyArt.check(X,'+bytes.toString()+');')).value.state,'checked');
 }finally{close();}
});
