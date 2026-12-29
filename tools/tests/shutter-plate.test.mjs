import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/shutter_plate.mjs';

const w=12,h=8;
const make=opts=>{
  const s={images:[]};
  return {s,tool:install({GtaError:Error,s,...opts}).globals.shutterPlate};
};
const p=(xy,atS)=>({atS,xy});
const fixture=extra=>({width:w,height:h,spriteWidth:1,spriteHeight:1,openS:0,shutterS:1,
  keys:[p([2,4],0),p([6,4],1)],...extra});
const raw=(b,c=4)=>({[c===4?'rgba8':'rgb8']:Buffer.from(b).toString('base64')});
const white=raw([255,255,255,255]);
const u16=a=>Math.round(a*65535);
const u8=a=>Math.round(a*255);
const code=a=>Math.round(255*Math.max(0,Math.min(1,a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055)));
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function encode(buf,extra=[]){
  const hd=Buffer.alloc(13),row=Buffer.alloc(h*(w*3+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=8;hd[9]=2;
  for(let y=0;y<h;y++)buf.copy(row,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hd),...extra,
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function decode(s){
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),bits=b[24],c=b[25]===6?4:b[25]===0?1:3,d=[],tags=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),e=i+8+n;
    assert.equal(crc32(b.subarray(i+4,e)),b.readUInt32BE(e));
    if(t==='IDAT')d.push(b.subarray(i+8,e));
    tags.push(t);i=e+4;
  }
  const bytes=bits/8,stride=w*c*bytes+1,rows=inflateSync(Buffer.concat(d));
  assert.equal(rows.length,h*stride);
  return {w,h,c,bits,tags,pixel:(x,y)=>Array.from({length:c},(_,i)=>{
    const at=y*stride+1+(x*c+i)*bytes;
    return bits===16?rows.readUInt16BE(at):rows[at];
  })};
}
const img=(s,i)=>decode(s.images[i-1].data);

test('one-pixel translation integrates a known tent function and preserves static background outside the smear',()=>{
  const {s,tool}=make(),fit=tool.plan(fixture()),r=tool.render(fit,{sprite:white,background:raw(Buffer.alloc(w*h*3),3)});
  assert.equal(fit.state,'planned');assert.equal(fit.firstRow.intervals,4);assert.equal(fit.firstRow.samples,8);
  assert.equal(r.state,'rendered');assert.equal(r.integratedAlphaPixels,1);
  assert.deepEqual(r.counts,{unexposed:91,partlyCovered:5,fullyCovered:0});
  assert.equal(r.visualConfirmed,null);assert.equal(r.executed,false);
  const c=img(s,r.coverageImage),out=img(s,r.image);
  assert.deepEqual([c.w,c.h,c.c,c.bits],[w,h,1,16]);assert.ok(!c.tags.includes('sRGB'));
  for(const [x,a] of [[1,0],[2,.125],[3,.25],[4,.25],[5,.25],[6,.125],[7,0]]) {
    assert.deepEqual(c.pixel(x,4),[u16(a)]);
    const v=code(a);assert.deepEqual(out.pixel(x,4),[v,v,v,255]);
  }
});

test('diagonal fractional filtering integrates quadratic bilinear weights, not just endpoint ghost images',()=>{
  const {s,tool}=make(),q=fixture({keys:[p([3,3],0),p([4,4],1)]}),fit=tool.plan(q);
  const r=tool.render(fit,{sprite:white}),m=img(s,r.coverageImage);
  assert.equal(r.integratedAlphaPixels,1);assert.equal(fit.firstRow.intervals,1);
  assert.deepEqual(m.pixel(3,3),[u16(1/3)]);assert.deepEqual(m.pixel(4,4),[u16(1/3)]);
  assert.deepEqual(m.pixel(4,3),[u16(1/6)]);assert.deepEqual(m.pixel(3,4),[u16(1/6)]);
  assert.deepEqual(img(s,r.image).pixel(4,3),[255,255,255,u8(1/6)]);
});

test('explicit holds accumulate by actual duration and a clipped canvas does not renormalize brightness',()=>{
  const {s,tool}=make(),keys=[p([2,2],0),p([4,2],.5),p([4,2],1)],
    r=tool.render(tool.plan(fixture({keys})),{sprite:white}),m=img(s,r.coverageImage);
  assert.deepEqual([m.pixel(2,2)[0],m.pixel(3,2)[0],m.pixel(4,2)[0]],[u16(.125),u16(.25),u16(.625)]);
  const q=tool.render(tool.plan(fixture({keys:[p([-1,2],0),p([1,2],1)]})),{sprite:white}),v=img(s,q.coverageImage);
  assert.equal(q.integratedAlphaPixels,.75);
  assert.deepEqual(v.pixel(0,2),[u16(.5)]);assert.deepEqual(v.pixel(1,2),[u16(.25)]);
});

test('global and rolling shutters differ by row and readout direction reverses the skew',()=>{
  const {s,tool}=make(),keys=[p([2,0],0),p([7,0],1.25)],src=raw(Array(h).fill([220,200,120,255]).flat());
  const spec={keys,shutterS:.25,spriteHeight:h},down=tool.plan(fixture({...spec,readoutS:1})),
    up=tool.plan(fixture({...spec,readoutS:1,direction:'up'}));
  const f=img(s,tool.render(down,{sprite:src}).coverageImage),g=img(s,tool.render(up,{sprite:src}).coverageImage);
  assert.equal(down.firstRow.openS,.0625);assert.equal(down.lastRow.openS,.9375);
  assert.equal(up.firstRow.openS,.9375);assert.equal(up.lastRow.openS,.0625);
  for(let x=0;x<w;x++){
    assert.deepEqual(f.pixel(x,0),g.pixel(x,7));assert.deepEqual(f.pixel(x,7),g.pixel(x,0));
  }
  assert.ok(f.pixel(2,0)[0]>0);assert.deepEqual(f.pixel(2,7),[0]);
  const m=img(s,tool.render(tool.plan(fixture(spec)),{sprite:src}).coverageImage);
  for(let x=0;x<w;x++)assert.deepEqual(m.pixel(x,0),m.pixel(x,7));
});

test('RGBA compositing is premultiplied and linear; current opaque PNG can be the background',()=>{
  const {s,tool}=make(),fit=tool.plan(fixture({spriteWidth:2,keys:[p([3.5,2],0),p([3.5,2],1)]})),
    sprite=raw([255,0,0,128,0,255,0,0]),bg=Buffer.alloc(w*h*3);
  for(let i=0;i<bg.length;i+=3)bg[i+2]=255;
  s.images.push({data:encode(bg,[chunk('sRGB',Buffer.from([0]))]),mimeType:'image/png'});
  const a=tool.render(fit,{sprite,background:{image:1}}),d=img(s,a.image);
  const amount=128/(2*255);
  assert.deepEqual(d.pixel(4,2),[code(amount),0,code(1-amount),255]);
  assert.deepEqual(d.pixel(5,2),[0,0,255,255]);
  assert.equal(img(s,a.coverageImage).pixel(4,2)[0],u16(amount));
});

test('multi-key rolling integration agrees with an independent dense temporal reference',()=>{
  const {s,tool}=make(),keys=[p([1.37,2.1],0),p([5.15,.84],.33),p([2.62,3.8],.68),p([7.03,4.22],1)],
    alpha=[.17,.82,.22,1],src=raw(alpha.flatMap(a=>[0,128,255,Math.round(a*255)]));
  const settings={spriteWidth:2,spriteHeight:2,keys,openS:.1,readoutS:.27,shutterS:.55},
    fitted=tool.plan(fixture(settings)),m=img(s,tool.render(fitted,{sprite:src}).coverageImage);
  for(const [x,y] of [[3,1],[4,2],[5,3],[6,4],[7,4],[8,5]]){
    let ref=0;
    for(let i=0;i<20000;i++){
      const t=settings.openS+settings.readoutS*(y+.5)/h+settings.shutterS*(i+.5)/20000;
      const k=keys.findIndex(q=>q.atS>t),a=keys[k-1],b=keys[k],f=(t-a.atS)/(b.atS-a.atS);
      const [sx,sy]=a.xy.map((v,j)=>v+(b.xy[j]-v)*f);
      for(let j=0;j<4;j++)ref+=Math.round(alpha[j]*255)/255*Math.max(0,1-Math.abs(x-sx-j%2))*
        Math.max(0,1-Math.abs(y-sy-Math.floor(j/2)))/20000;
    }
    assert.ok(Math.abs(m.pixel(x,y)[0]/65535-ref)<.00001);
  }
});

test('missing time data, excessive work, forged plans and partial attachment budget fail closed',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}});
  const no=tool.plan(fixture({readoutS:1,shutterS:.5}));
  assert.equal(no.state,'blocked');assert.equal(no.issues[0].kind,'uncovered_shutter_time');
  const cropped=tool.plan(fixture({readoutS:1,shutterS:.5,crop:[0,0,w,4]}));
  assert.equal(cropped.state,'planned');assert.equal(cropped.lastRow.closeS,.9375);
  const row=tool.plan(fixture({keys:[p([0,2],0),p([1000,2],1)]}));
  assert.equal(row.issues[0].kind,'row_sample_budget');
  const work=tool.plan(fixture({width:420,height:180,keys:[p([0,2],0),p([200,2],1)]}));
  assert.equal(work.issues[0].kind,'render_sample_budget');
  assert.throws(()=>tool.render({...cropped},{sprite:white}),/original usable/);
  let u=tool.render(cropped,{sprite:white});
  assert.equal(u.state,'rendered');
  s.images.push(...Array(9).fill({data:'small',mimeType:'image/png'}));
  u=tool.render(cropped,{sprite:white});
  assert.deepEqual(u.issues,['attachment_budget']);assert.equal(s.images.length,11);
  session={};
  assert.throws(()=>tool.render(cropped,{sprite:white}),/this script/);
});

test('public disconnected MCP produces a 16-bit exact exposure mask and RGBA preview with zero game traffic',{timeout:300000},async()=>{
  const token='offline-shutter-plate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'shutterPlate.plan'});
    assert.match(help.content[0].text,/shutterPlate\.plan/);
    const r=await call('run',{code:'const p=shutterPlate.plan('+JSON.stringify(fixture())+');'
      +' const b=shutterPlate.render(p,'+JSON.stringify({sprite:white})+');'
      +' return {ready:p.state,result:b.state,counts:b.counts,alpha:b.integratedAlphaPixels,visualConfirmed:b.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'planned');assert.equal(v.result,'rendered');assert.equal(v.counts.partlyCovered,5);
    assert.equal(v.alpha,1);assert.equal(v.visualConfirmed,null);
    const pics=r.content.filter(q=>q.type==='image').map(q=>decode(q.data));
    assert.equal(pics.length,2);assert.deepEqual(pics[0].pixel(4,4),[255,255,255,64]);
    assert.deepEqual(pics[1].pixel(4,4),[16384]);assert.deepEqual(pics[1].pixel(4,3),[0]);
  }finally{close();}
});
