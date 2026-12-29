import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/dual_matte.mjs';

const w=16,h=12,area=[5,4,9,8],color=[178,138,84],control=[0,0,4,4],crop=[4,3,12,10];
const linSrgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const toSrgb=c=>Math.round(255*linSrgb(c/255));
const idx=(x,y)=>(y*w+x)*3;
const capture=b=>({rgb8:b.toString('base64')});
const make=(opts={})=>{const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.dualMatte};};
const plates=[[24,125,225],[210,60,35],[85,220,125]];
function fixture({encoding='linear8',alpha=.5}={}) {
  const b=Buffer.alloc(w*h*3),f=Buffer.alloc(w*h*3);
  const pa=plates.map((col,i)=>{
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const n=idx(x,y), checker=(x+y)%2?40:190, guard=x<4&&y<4;
      for(let j=0;j<3;j++) {
        const c=guard?checker:col[j];
        const shown=x>=area[0]&&x<area[2]&&y>=area[1]&&y<area[3]?color[j]*alpha+c*(1-alpha):c;
        b[n+j]=encoding==='srgb8'?toSrgb(c):c;
        f[n+j]=encoding==='srgb8'?toSrgb(shown):Math.round(shown);
      }
    }
    return {id:'p'+i,role:i===2?'check':'build',background:capture(b),subject:capture(f)};
  });
  return {width:w,height:h,encoding,pairs:pa,controls:[control],region:crop};
}
function rgbAt(f,x,y) {
  return [...Buffer.from(f.rgb8,'base64').subarray(idx(x,y),idx(x,y)+3)];
}
function alter(p,name,x,y,rgb) {
  const b=Buffer.from(p[name].rgb8,'base64');
  b.set(rgb,idx(x,y));
  return {...p,[name]:capture(b)};
}
function decode(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=b[25]===6?4:3, id=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(t==='IDAT') id.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(id)),stride=w*c+1;
  assert.equal(raw.length,h*stride);
  return {w,h,c,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*c,y*stride+1+(x+1)*c)]};
}
const cropPixel=(im,x,y)=>im.pixel(x-crop[0],y-crop[1]);

test('recover a partially transparent foreground, not one of the source backdrops',()=>{
  const {s,tool}=make(), p=tool.solve(fixture());
  assert.equal(p.state,'complete');
  assert.equal(p.counts.matte,16);
  assert.equal(p.counts.clear,40);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
  const image=decode(s.images[p.image-1].data);
  assert.deepEqual([image.w,image.h,image.c],[8,7,4]);
  const m=cropPixel(image,6,6), q=color.map(toSrgb);
  assert.ok(m.slice(0,3).every((v,i)=>Math.abs(v-q[i])<=2));
  assert.ok(Math.abs(m[3]-128)<=2);
  assert.deepEqual(cropPixel(image,4,3),[0,0,0,0]);
});

test('sRGB input is linearized before fitting alpha and quantized output recomposition',()=>{
  const {s,tool}=make(),p=tool.solve(fixture({encoding:'srgb8'}));
  assert.equal(p.state,'complete');
  const C=cropPixel(decode(s.images[p.image-1].data),6,6);
  assert.ok(Math.abs(C[3]-128)<=2);
  assert.ok(C.slice(0,3).every((v,i)=>Math.abs(v-toSrgb(color[i]))<=2));
  const pWrong=tool.solve({...fixture({encoding:'srgb8'}),encoding:'linear8'});
  assert.ok(pWrong.counts.build_mismatch+pWrong.counts.unphysical+pWrong.counts.check_mismatch>0);
});

test('withheld disagreements and low backdrop leverage are distinguishable unknowns',()=>{
  const f=fixture(),{s,tool}=make();
  let [a,b,c]=f.pairs;
  c=alter(c,'subject',6,6,[250,40,200]);
  c=alter(c,'background',7,6,rgbAt(a.background,7,6));
  c=alter(c,'subject',7,6,rgbAt(a.subject,7,6));
  b=alter(b,'background',8,6,rgbAt(a.background,8,6));
  b=alter(b,'subject',8,6,rgbAt(a.subject,8,6));
  const r=tool.solve({...f,pairs:[a,b,c]});
  assert.equal(r.state,'partial');
  assert.equal(r.counts.check_mismatch,1);
  assert.equal(r.counts.weak_check,1);
  assert.equal(r.counts.weak_build,1);
  const im=decode(s.images[r.image-1].data),e=decode(s.images[r.maskImage-1].data);
  for(const [x,k] of [[6,'check_mismatch'],[7,'weak_check'],[8,'weak_build']]) {
    assert.equal(cropPixel(im,x,6)[3],0);
    assert.equal('#'+Buffer.from(cropPixel(e,x,6)).toString('hex'),r.legend[k]);
  }
});

test('impossible physical estimates and unstable weak alpha do not pass through',()=>{
  const f=fixture(),{tool}=make();
  const [a,b,c]=f.pairs;
  const r=tool.solve({...f,pairs:[alter(a,'subject',6,6,rgbAt(b.background,6,6)),
    alter(b,'subject',6,6,rgbAt(a.background,6,6)),c]});
  assert.equal(r.counts.unphysical,1);
  const weak=tool.solve(fixture({alpha:.02}));
  assert.equal(weak.counts.weak_alpha,16);
  assert.equal(weak.counts.clear,40);
});

test('replacement renders measured alpha over a different plate and leaves uncertainty transparent',()=>{
  const f=fixture(),{s,tool}=make();
  const [a,b,c]=f.pairs;
  const r=tool.solve({...f,pairs:[a,b,alter(c,'subject',6,6,[250,40,200])]});
  const result=tool.composite(r,capture(Buffer.alloc(w*h*3,40)));
  const im=decode(s.images[result.image-1].data);
  assert.equal(result.unknown,1);
  assert.deepEqual(cropPixel(im,4,3),[toSrgb(40),toSrgb(40),toSrgb(40),255]);
  assert.deepEqual(cropPixel(im,6,6),[0,0,0,0]);
  const sample=cropPixel(im,7,6);
  assert.ok(sample.slice(0,3).every((x,i)=>Math.abs(x-toSrgb((40+color[i])*.5))<=2));
  assert.equal(sample[3],255);
});

test('control drift, duplicate settings and bad dimensions never silently export a matte',()=>{
  const f=fixture(),{s,tool}=make(),[a,b,c]=f.pairs;
  const drift=tool.solve({...f,pairs:[a,b,alter(c,'subject',1,1,[3,3,3])]});
  assert.equal(drift.state,'blocked');
  assert.deepEqual(drift.issues,['control_drift']);
  const repeat=tool.solve({...f,pairs:[a,b,{...c,background:a.background}]});
  assert.deepEqual(repeat.issues,['repeated_backdrop']);
  assert.throws(()=>tool.solve({...f,width:12}),/declared raster/);
  assert.throws(()=>tool.solve({...f,pairs:[a,b]}),/length/);
  assert.equal(s.images.length,0);
});

test('no attachment budget means no half-delivered evidence; report copies are not receipts',()=>{
  let session={};
  const f=fixture(),{s,tool}=make({E:{als:{getStore:()=>session}}});
  s.images.push(...Array(11).fill({data:'small',mimeType:'image/jpeg'}));
  const r=tool.solve(f);
  assert.equal(r.state,'complete');
  assert.equal(r.image,null);
  assert.equal(r.maskImage,null);
  assert.deepEqual(r.issues,['attachment_budget']);
  s.images.length=0;
  assert.throws(()=>tool.composite({...r},capture(Buffer.alloc(w*h*3,40))),/original/);
  assert.equal(tool.composite(r,capture(Buffer.alloc(w*h*3,40))).state,'rendered');
  session={};
  assert.throws(()=>tool.composite(r,capture(Buffer.alloc(w*h*3,40))),/this script/);
});

test('disconnected MCP produces a numerical straight-alpha sample, the mask and a re-composite',{timeout:300000},async()=>{
  const token='offline-dual-matte-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'dualMatte.solve'});
    assert.match(help.content[0].text,/dualMatte\.solve/);
    const r=await call('run',{code:`
const s=${JSON.stringify(fixture({encoding:'srgb8'}))};const m=dualMatte.solve(s);
return {matte:m,composite:dualMatte.composite(m,${JSON.stringify(capture(Buffer.alloc(w*h*3,85)))})};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(v.matte.state,'complete');
    assert.equal(v.matte.visualConfirmed,null);
    assert.equal(v.composite.visualConfirmed,null);
    const images=r.content.filter(x=>x.type==='image');
    assert.equal(images.length,3);
    const a=decode(images[0].data), b=decode(images[2].data);
    assert.ok(Math.abs(cropPixel(a,6,6)[3]-128)<=2);
    assert.deepEqual(cropPixel(b,4,3),[85,85,85,255]);
  } finally { close(); }
});
