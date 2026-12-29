import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/light_paint.mjs';

const make=(opts={})=>{const s={images:[]};return {s,tool:install({GtaError:Error,s,...opts}).globals.lightPaint};};
const view={pos:[0,0,1.5],target:[0,1,1.5],fov:48,aspect:16/9};
const spec={view,tracks:{stroke:{colour:'#f6a750',radiusPx:2.5,keys:[
  {atS:0,pos:[-2,6,1.5]},{atS:2,pos:[2,6,1.5]},
]}},blockers:{post:{min:[-.18,3,.8],max:[.18,3.3,2.1]}}};
const states=windows=>windows.map(w=>[w.fromS,w.toS,w.type,w.blockers]);
function image(s) {
  const b=Buffer.from(s,'base64'),w=b.readUInt32BE(16),h=b.readUInt32BE(20), id=[];
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(b[25],2);
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    if(type==='IDAT') id.push(b.subarray(i+8,end));
    i=end+4;
  }
  const raw=inflateSync(Buffer.concat(id)),stride=w*3+1;
  assert.equal(raw.length,h*stride);
  return {w,h,pixel:(x,y)=>[...raw.subarray(y*stride+1+x*3,y*stride+1+(x+1)*3)]};
}

test('clip a mathematically short shadow between keyframes with exact exposed time',()=>{
  const {tool}=make(), p=tool.plan(spec);
  assert.deepEqual(p.tracks[0].seconds,{visible:1.64,occluded:.36,outside:0});
  assert.deepEqual(states(tool.inspect(p,{track:'stroke'}).windows),[
    [0,.82,'visible',[]],[.82,1.18,'occluded',['post']],[1.18,2,'visible',[]],
  ]);
  const q=tool.plan({...spec,blockers:{pin:{min:[-.005,3,.8],max:[.005,3.2,2.1]}}});
  const short=tool.inspect(q,{track:'stroke'}).windows[1];
  assert.equal(short.type,'occluded');
  assert.ok(Math.abs((short.toS-short.fromS)-.01)<.000001);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
});

test('reject projected shadows of boxes behind the emitter, and respect the camera near plane',()=>{
  const {tool}=make();
  const a=tool.plan({...spec,tracks:{stroke:{colour:'#f6a750',keys:[
    {atS:0,pos:[-1,2,1.5]},{atS:2,pos:[1,2,1.5]},
  ]}}});
  assert.equal(a.tracks[0].seconds.occluded,0);
  assert.equal(a.tracks[0].seconds.visible,2);
  const b=tool.plan({...spec,blockers:{},tracks:{stroke:{colour:'#f6a750',keys:[
    {atS:0,pos:[0,-1,1.5]},{atS:2,pos:[0,4,1.5]},
  ]}}});
  assert.deepEqual(states(tool.inspect(b,{track:'stroke'}).windows),[
    [0,.432,'outside',[]],[.432,2,'visible',[]],
  ]);
});

test('independent ray-box segment intersection agrees across off-axis views, emitters and overlapping blockers',()=>{
  function intersects(eye,p,box) {
    let a=0,b=1;
    for(let i=0;i<3;i++) {
      const dir=p[i]-eye[i], x=box.min[i]-eye[i], y=box.max[i]-eye[i];
      if(Math.abs(dir)<1e-10) {if(x>0||y<0)return false;continue;}
      a=Math.max(a,Math.min(x/dir,y/dir));b=Math.min(b,Math.max(x/dir,y/dir));
      if(a>b)return false;
    }
    return true;
  }
  const {tool}=make(),v={...view,pos:[-.3,.5,1.8],target:[-.3,1.5,1.8],fov:60,aspect:1.5};
  const b={
    a:{min:[-.32,3.9,.9],max:[.72,5.1,2.4]},
    b:{min:[.32,2.1,.65],max:[.8,5.3,1.65]},
    c:{min:[-2.8,4,1.2],max:[-1.6,6,2.4]},
    behind:{min:[-2,-3,1],max:[1,-1,2.9]},
  };
  let n=0,tested=0;
  for(let i=0;i<12;i++){
    const a=[-3.1,4,1.15+.09*i],z=[2.5,5.2+.22*i,1.8+.06*i],from=0,to=2;
    const p=tool.plan({view:v,blockers:b,tracks:{x:{colour:'#f8aa0f',keys:[
      {atS:from,pos:a},{atS:to,pos:z},
    ]}}});
    const windows=[];
    for(let i=0;i!==null;){
      const q=tool.inspect(p,{track:'x',from:i});
      windows.push(...q.windows);i=q.next;
    }
    for(let j=1;j<=123;j++){
      const time=to*(j+.153)/125, q=windows.find(w=>w.fromS+1e-6<time&&time<w.toS-1e-6);
      if(!q||q.type==='outside') continue;
      const p=a.map((x,k)=>x+(z[k]-x)*(time/to));
      const ids=Object.keys(b).filter(id=>intersects(v.pos,p,b[id]));
      assert.deepEqual(q.blockers,ids);
      n+=ids.length;tested++;
    }
  }
  assert.ok(tested>1000);
  assert.ok(n>200);
});

test('a dark exposure interval produces no false strokes; overlap cases page cleanly',()=>{
  const {s,tool}=make();
  const p=tool.plan(spec);
  const dark=tool.render(p,{fromS:.95,toS:1.05,width:96,height:54});
  assert.equal(dark.samples,0);
  assert.deepEqual(image(s.images[dark.image-1].data).pixel(48,27),[13,16,23]);
  const q=tool.plan({...spec,blockers:{...spec.blockers,b:{min:[0,3,.8],max:[.35,3.3,2.1]}}});
  const r=tool.inspect(q,{track:'stroke',limit:2});
  assert.equal(r.next,2);
  const v=tool.inspect(q,{track:'stroke',from:2,limit:8});
  assert.equal(v.next,null);
  assert.deepEqual(v.windows[0].blockers,['post','b']);
});

test('actual PNG contains the planned dark gap and brighter eligible traces',()=>{
  const {s,tool}=make(),p=tool.plan(spec),r=tool.render(p,{width:192,height:108,stepMs:12});
  assert.equal(r.state,'rendered');
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.byTrack.stroke.visibleS,1.64);
  const im=image(s.images[r.image-1].data);
  assert.deepEqual([im.w,im.h],[192,108]);
  assert.deepEqual(im.pixel(96,54),[13,16,23]);
  assert.ok(im.pixel(72,54)[0]>60 && im.pixel(118,54)[0]>60);
  assert.equal(im.pixel(96,17)[0],13);
});

test('sample and attachment limits refuse cleanly; malformed inputs cannot execute behavior',()=>{
  const {s,tool}=make(), p=tool.plan(spec);
  const long=tool.plan({...spec,blockers:{},tracks:{stretch:{colour:'#f6a750',keys:[
    {atS:0,pos:[-2,6,1.5]},{atS:60,pos:[2,6,1.5]},
  ]}}});
  assert.equal(tool.render(long,{stepMs:2}).reason,'sample_budget');
  s.images.push(...Array(12).fill({data:'small',mimeType:'image/jpeg'}));
  const over=tool.render(p);
  assert.equal(over.state,'not_attached');
  assert.equal(over.image,null);
  let ran=0;
  assert.throws(()=>tool.plan({...spec,get tracks(){ran++;return spec.tracks;}}),/computed/);
  assert.equal(ran,0);
  assert.throws(()=>tool.plan({...spec,blockers:{inside:{min:[-1,-1,1],max:[1,1,2]}}}),/inside/);
  assert.throws(()=>tool.render({...p}),/original/);
});

test('public disconnected MCP attaches an actual exposure preview after precise interval review',{timeout:300000},async()=>{
  const token='offline-light-paint-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'lightPaint.plan'});
    assert.match(help.content[0].text,/lightPaint\.plan/);
    const r=await call('run',{code:`
const s=${JSON.stringify(spec)},p=lightPaint.plan(s);
return {check:lightPaint.inspect(p,{track:"stroke"}), render:lightPaint.render(p,{width:192,height:108})};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v.check.windows.map(q=>q.type),['visible','occluded','visible']);
    assert.equal(v.render.byTrack.stroke.visibleS,1.64);
    assert.equal(v.render.visualConfirmed,null);
    const imgs=r.content.filter(v=>v.type==='image');
    assert.equal(imgs.length,1);
    const photo=image(imgs[0].data);
    assert.deepEqual(photo.pixel(96,54),[13,16,23]);
    assert.ok(photo.pixel(72,54)[0]>60);
  } finally { close(); }
});
