import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/diffuse_rig.mjs';

const make=opts=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.diffuseRig};
};
const w=32,h=16,Q=65535;
const dir=(x,y)=>{
  const a=2*Math.PI*((x+.5)/w-.5),b=Math.PI*(.5-(y+.5)/h);
  return [Math.sin(a)*Math.cos(b),Math.cos(a)*Math.cos(b),Math.sin(b)];
};
const norm=x=>Math.hypot(...x);
const unit=x=>x.map(v=>v/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sun=dir(23,7),flat=[.21,.47,1.25];
const names=[
  {id:'front',normal:[1,0,0],role:'fit'},{id:'ramp',normal:[1,1,1],role:'fit'},
  {id:'top',normal:[0,0,1],role:'fit'},{id:'left',normal:[-1,0,0],role:'fit'},
  {id:'door',normal:[.7,-.6,.1],role:'witness'},{id:'lookDown',normal:[1,0,-1],role:'witness'},
];
function pixels(f,white){
  const b=Buffer.alloc(w*h*8);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const q=f(x,y),i=(y*w+x)*8;
    if(!q)continue;
    for(let k=0;k<3;k++)b.writeUInt16BE(Math.round(Q*q[k]/white),i+k*2);
    b.writeUInt16BE(Q,i+6);
  }
  return b;
}
const env=(f,scale=8)=>({size:[w,h],mapWhite:scale,rgba16:pixels(f,scale).toString('base64')});
const lampEnv=()=>env((x,y)=>x===23&&y===7?[8,4,2]:[0,0,0]);
const base=extra=>({environment:env(()=>flat,2),normals:names,
  candidates:[{id:'softUp',direction:[0,0,1]},{id:'exact',direction:sun},{id:'badSide',direction:[0,-1,0]}],
  ambientCap:2,maxLights:2, ...extra});
const vec=(a,b,tol)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,[a,b,tol]));
function chunk(t,d){
  const b=Buffer.alloc(12+d.length);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[]){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*8+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=16;hd[9]=6;
  for(let y=0;y<h;y++){
    row[y*(w*8+1)]=2;
    for(let i=0;i<w*8;i++)row[y*(w*8+1)+i+1]=buf[y*w*8+i]-(y?buf[(y-1)*w*8+i]:0);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),...extra,
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

test('discrete solid-angle cosine normalization reproduces a uniform sky without inventing fixtures',()=>{
  const {tool}=make(),fit=tool.fit(base());
  assert.equal(fit.state,'planned');assert.deepEqual(fit.rig.lights,[]);
  vec(fit.rig.ambient,flat,.00002);
  assert.equal(fit.search.selectedOnFitOnly,true);assert.equal(fit.search.candidatesChecked,7);
  assert.equal(fit.executed,false);assert.equal(fit.visualConfirmed,null);
  const a=tool.check(fit,[{id:'unusedFace',normal:[-1,.5,-.35]}]);
  assert.equal(a.state,'matched');assert.equal(a.rows[0].coverage,1);
  vec(a.rows[0].predicted,flat,.00002);vec(a.rows[0].lo,a.rows[0].hi,1e-8);
});

test('sparse nonnegative fitted rig selects only the correct candidate for a directional light, respecting color proportions',()=>{
  const {tool}=make(),a=tool.fit(base({environment:lampEnv(),maxLights:1,ambientCap:0,absTol:.004,relativeTol:.05}));
  assert.equal(a.state,'planned',JSON.stringify(a));assert.deepEqual(a.rig.lights.map(q=>q.id),['exact']);
  const l=a.rig.lights[0];assert.ok(l.rgb.every(v=>v>0));
  assert.ok(Math.abs(l.rgb[0]/l.rgb[1]-2)<.0003);assert.ok(Math.abs(l.rgb[1]/l.rgb[2]-2)<.0003);
  assert.ok(a.fit.every(q=>q.state==='matched')&&a.witness.every(q=>q.state==='matched'));
  const check=tool.check(a,[{id:'newFace',normal:[1,.8,0]},{id:'darkBack',normal:[-1,0,0]}]);
  assert.equal(check.state,'matched');assert.equal(check.rows[1].predicted[0],0);
  assert.equal(check.worldClearance,null);
});

test('held-out face exposes a model that fits a family of training normals and is not adopted as a portable rig',()=>{
  const {tool}=make(),e=unit(cross([0,0,1],sun)),T=cross(sun,e);
  const normal=(a)=>sun.map((v,i)=>v*Math.cos(a)+T[i]*Math.sin(a));
  const training=[-.8,-.4,.15,.7].map((x,i)=>({id:'s'+i,normal:normal(x),role:'fit'}));
  training.push({id:'unused',normal:e,role:'witness'});
  const wrong=sun.map((v,i)=>.8*v+.6*e[i]);
  const a=tool.fit(base({environment:lampEnv(),normals:training,ambientCap:0,maxLights:1,
    candidates:[{id:'wrong',direction:wrong}],absTol:.004,relativeTol:.05}));
  assert.equal(a.state,'blocked',JSON.stringify(a));assert.equal(a.rig,null);
  assert.ok(a.fit.every(o=>o.state==='matched'));assert.equal(a.witness[0].state,'contradicted');
  assert.deepEqual(a.search.candidateLights,['wrong']);assert.ok(a.witness[0].predicted[0]>.05);
  const diagnostic=tool.check(a,[{id:'same',normal:e}]);
  assert.equal(diagnostic.originalRigAccepted,false);assert.equal(diagnostic.state,'contradicted');
});

test('unknown radiance cannot silently become black; bounded missing energy stays visible in predicted intervals',()=>{
  const {tool}=make(),a=base({environment:env((x,y)=>x===23&&y===7?null:flat,2)});
  const b=tool.fit(a);
  assert.equal(b.state,'inconclusive');assert.equal(b.reason,'unsupported_fit_directions');
  assert.equal(b.fit[0].reason,'uncapped_missing_directions');assert.equal(b.fit[0].hi,null);
  const c=tool.fit({...a,unknownMaxRadiance:2,maxUnknown:.08});
  assert.equal(c.state,'planned');
  const q=c.fit.find(q=>q.id==='front');assert.ok(q.coverage<1);
  assert.ok(q.hi.every((v,i)=>v>q.lo[i]));assert.ok(q.hi[0]-q.lo[0]>.01);
  const capped=tool.fit({...a,unknownMaxRadiance:64,maxUnknown:.05});
  assert.equal(capped.state,'inconclusive');assert.equal(capped.fit[0].reason,'unknown_interval_too_wide');
});

test('attachment inputs accept linear16 PNG data; duplicate witnesses, invalid filters or forged receipts do not certify',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}});
  s.images.push({data:encode(pixels(()=>flat,2)),mimeType:'image/png'});
  const f=tool.fit(base({environment:{size:[w,h],mapWhite:2,image:1}}));
  assert.equal(f.state,'planned');
  assert.throws(()=>tool.check({...f},[{id:'upper',normal:[0,0,1]}]),/original fitted/);
  const q=base();q.normals=[...names.slice(0,4),{...names[0],id:'copy',role:'witness'}];
  assert.throws(()=>tool.fit(q),/distinct withheld/);
  const bad={size:[w,h],mapWhite:2,png:encode(pixels(()=>flat,2),[chunk('sRGB',Buffer.from([0]))])};
  assert.throws(()=>tool.fit(base({environment:bad})),/must not have color profile/);
  session={};
  assert.throws(()=>tool.check(f,[{id:'upper',normal:[0,0,1]}]),/this script/);
});

test('coefficient ceilings are binding and do not inflate a too-dim candidate for withheld directions',()=>{
  const {tool}=make(),a=tool.fit(base({environment:lampEnv(),maxLights:1,ambientCap:0,intensityCap:.02,absTol:.004}));
  assert.equal(a.state,'blocked');assert.equal(a.rig,null);assert.ok(a.fit.some(q=>q.state==='contradicted'));
  assert.ok(a.fit.every(q=>q.predicted.every(x=>x<=.0200001)));
});

test('public disconnected workflow fits one scene-light proxy, runs an unseen check and makes zero game calls',{timeout:300000},async()=>{
  const token='offline-diffuse-rig-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'diffuseRig.fit'});
    assert.match(help.content[0].text,/diffuseRig\.fit/);
    const input=base({environment:lampEnv(),maxLights:1,ambientCap:0,absTol:.004,relativeTol:.05});
    const r=await call('run',{code:'const m=diffuseRig.fit('+JSON.stringify(input)+');'
      +' const c=diffuseRig.check(m,[{id:"spare",normal:[1,-1,.3]}]);'
      +' return {ready:m.state,lights:m.rig.lights,witness:m.witness.map(x=>x.state),prediction:c.rows[0],proof:c.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'planned');assert.equal(v.lights[0].id,'exact');assert.deepEqual(v.witness,['matched','matched']);
    assert.equal(v.prediction.state,'matched');assert.equal(v.prediction.coverage,1);assert.equal(v.proof,null);
  } finally { close(); }
});
