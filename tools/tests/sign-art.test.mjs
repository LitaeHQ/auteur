import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/sign_art.mjs';
import {decodeStill} from '../../mcp/lang/modules/capture.mjs';

const make=(opts={})=>{const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.signArt};};
const spec={
  text:'NORTH HALL',texture:[144,80],minStrokePx:2,minCapPx:12,
  views:[
    {id:'front',frame:[320,200],quad:[[68,58],[250,58],[250,138],[68,138]]},
    {id:'side',frame:[320,200],quad:[[110,54],[240,72],[240,140],[110,160]]},
  ],
};
function unpack(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(b[25],2);
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),t=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(t==='IDAT') parts.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(parts)),stride=w*3+1;
  assert.equal(raw.length,h*stride);
  return {w,h,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*3,y*stride+1+(x+1)*3)]};
}

test('reflow unchanged authored words for one large readable geometry candidate across both model views',()=>{
  const {tool}=make(), p=tool.plan(spec);
  assert.equal(p.state,'laid_out');
  assert.deepEqual(p.lines,['NORTH','HALL']);
  assert.equal(p.scale,4);
  assert.deepEqual(p.lineLengthsPx,[116,92]);
  assert.equal(p.checkedCells,136);
  assert.equal(p.views[0].minStrokePx,4);
  assert.equal(p.views[0].minCapPx,28);
  assert.ok(p.views[1].minStrokePx>=2&&p.views[1].minStrokePx<p.views[0].minStrokePx);
  assert.equal(p.legibilityConfirmed,null);
  assert.equal(p.executed,false);
  const cramped=tool.plan({...spec,maxLines:1});
  assert.equal(cramped.state,'blocked');
  assert.equal(cramped.failure.view,'side');
});

test('a sign fits a front shot but not an oblique shot with a stricter independent stroke or cap floor',()=>{
  const {tool}=make(),p=tool.plan({...spec,views:[spec.views[0],{...spec.views[1],minStrokePx:3}]});
  assert.equal(p.state,'blocked');
  assert.equal(p.reason,'no_feasible_layout');
  assert.equal(p.failure.kind,'thin_stroke');
  assert.equal(p.failure.view,'side');
  const r=tool.plan({...spec,views:[spec.views[0],{...spec.views[1],minCapPx:30}]});
  assert.equal(r.failure.kind,'cap_height');
  const f=tool.plan({...spec,views:[spec.views[0]]});
  assert.equal(f.state,'laid_out');
});

test('enforce frame and protected areas rather than assume the whole sign is available',()=>{
  const {tool}=make(), a=tool.plan({...spec,views:[{...spec.views[0],safe:[260,0,310,200]}]});
  assert.equal(a.failure.kind,'outside_safe_area');
  const b=tool.plan({...spec,views:[{...spec.views[0],avoid:[[0,0,320,200]]}]});
  assert.equal(b.state,'blocked');
  assert.equal(b.failure.kind,'protected_area');
  assert.equal(b.failure.index,0);
  const c=tool.plan({...spec,views:[{...spec.views[0],avoid:[[0,0,18,18]]}]});
  assert.equal(c.state,'laid_out');
});

test('invalid quad, no room for a word, weak contrast and unsupported font inputs are distinct',()=>{
  const {tool}=make(),v=spec.views[0],q=v.quad;
  const g=tool.plan({...spec,views:[{...v,quad:[q[0],q[2],q[1],q[3]]}]});
  assert.equal(g.reason,'invalid_or_grazing_quad');
  const narrow=tool.plan({...spec,workRect:[3,3,7,70]});
  assert.equal(narrow.reason,'cannot_fit_words');
  const colors=tool.plan({...spec,foreground:'#808080',background:'#868686'});
  assert.equal(colors.reason,'low_texture_contrast');
  assert.throws(()=>tool.plan({...spec,text:'Nær'}),/uppercase/);
  let ran=0;
  assert.throws(()=>tool.plan({...spec,get text(){ran++;return 'HELLO';}}),/computed/);
  assert.equal(ran,0);
});

test('actual texture is opaque, exact glyph count in pixels, and compatible with shared planar PNG decoder',()=>{
  const {s,tool}=make(), p=tool.plan(spec),r=tool.render(p);
  assert.equal(r.state,'rendered');
  assert.equal(r.legibilityConfirmed,null);
  const image=s.images[r.image-1],raw=Buffer.from(image.data,'base64');
  assert.equal(r.sha256,createHash('sha256').update(raw).digest('hex'));
  const im=unpack(image.data);
  assert.deepEqual([im.w,im.h],[144,80]);
  const fg=[242,232,196], bg=[24,49,66];
  let ink=0;
  for(let y=0;y<im.h;y++)for(let x=0;x<im.w;x++) {
    const c=im.pixel(x,y);
    if(c[0]===fg[0]) {assert.deepEqual(c,fg);ink++;}
    else assert.deepEqual(c,bg);
  }
  assert.equal(ink,136*4*4);
  const decoded=decodeStill({data:image.data,mimeType:'image/png',width:144,height:80,bytes:raw.length},480);
  assert.equal(decoded.channels,3);
  assert.equal(decoded.px.length,144*80*3);
});

test('render receipts cannot be changed through summaries, copied, or reused in another script',()=>{
  let session={};
  const {s,tool}=make({E:{als:{getStore:()=>session}}}),p=tool.plan(spec),first=tool.render(p);
  p.lines[0]='FORGED';p.scale=200;p.texture[0]=10;
  assert.equal(tool.render(p).sha256,first.sha256);
  assert.throws(()=>tool.render({...p}),/original/);
  s.images.length=0;s.images.push(...Array(12).fill({data:'small',mimeType:'image/jpeg'}));
  const capped=tool.render(p);
  assert.equal(capped.state,'not_attached');
  assert.equal(capped.reason,'attachment_budget');
  session={};
  assert.throws(()=>tool.render(p),/this script/);
});

test('public disconnected MCP plans the same design and emits the same RGB bytes',{timeout:300000},async()=>{
  const token='offline-sign-art-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'signArt.plan'});
    assert.match(help.content[0].text,/signArt\.plan/);
    const r=await call('run',{code:`const p=signArt.plan(${JSON.stringify(spec)});return {p,texture:signArt.render(p)};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v.p.lines,['NORTH','HALL']);
    assert.equal(v.p.legibilityConfirmed,null);
    assert.equal(v.texture.legibilityConfirmed,null);
    const pics=r.content.filter(x=>x.type==='image');
    assert.equal(pics.length,1);
    const im=unpack(pics[0].data);
    assert.deepEqual([im.w,im.h],[144,80]);
    assert.equal(v.texture.sha256,createHash('sha256').update(Buffer.from(pics[0].data,'base64')).digest('hex'));
  } finally { close(); }
});
