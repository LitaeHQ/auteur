import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { crc32,inflateSync } from 'node:zlib';
import { install as rigInstall } from '../../mcp/lang/modules/rig.mjs';
import { install } from '../../mcp/lang/modules/playblast.mjs';

const cfg={GtaError:Error};
const fixture=()=>{const s={images:[]};return {s,render:install({...cfg,s,globals:rigInstall(cfg).globals}).globals.playblast.sheet};};
const box=(pos,colour,min=[-.55,-.15,-.55],max=[.55,.15,.55])=>({pos,min,max,colour});
const view={pos:[0,-6,1],target:[0,0,1],fov:48};
const spec={view,width:96,height:64,frames:[{atS:0}],background:'#192438'};
function decoded(im) {
  const b=Buffer.from(im.data,'base64');
  assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const chunks={};
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i), type=b.toString('ascii',i+4,i+8), end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    chunks[type]=b.subarray(i+8,end);
    i=end+4;
  }
  assert.ok(chunks.IEND);
  const W=chunks.IHDR.readUInt32BE(0),H=chunks.IHDR.readUInt32BE(4);
  assert.deepEqual([...chunks.IHDR.subarray(8,10)],[8,2]);
  const raw=inflateSync(chunks.IDAT);
  assert.equal(raw.length,(3*W+1)*H);
  for(let y=0;y<H;y++) assert.equal(raw[y*(3*W+1)],0);
  return {W,H,pixel:(x,y)=>[...raw.subarray(y*(3*W+1)+x*3+1,y*(3*W+1)+x*3+4)],marker:chunks.tEXt.toString()};
}
const centre=(png,tile)=>png.pixel(tile[0]+48,tile[1]+32);

test('nearest box hides the farther one; moving only the first prop exposes the original',()=>{
  const {s,render}=fixture();
  const r=render({...spec,columns:2,focus:['main','screen'],boxes:{
    main:box([0,1,1],'#ff7200'),screen:box([0,-1,1],'#00a4ff'),
  },frames:[{atS:0},{atS:1,poses:{screen:{pos:[2,-1,1]}}}]});
  assert.equal(r.source,'supplied-proxy');assert.equal(r.visualConfirmed,null);assert.equal(r.executed,false);
  assert.deepEqual(r.counts,['projected','visible','behind','depthTied']);
  assert.deepEqual(r.palette,[['main','#ff7200'],['screen','#00a4ff']]);
  const [before,after]=r.frames;
  assert.ok(before.stats[0][0]>20);
  assert.deepEqual(before.stats[0],[before.stats[0][0],0,before.stats[0][0],0]);
  assert.deepEqual(after.stats[0],[before.stats[0][0],before.stats[0][0],0,0]);
  assert.equal(before.focusRects[0],null);
  assert.ok(after.focusRects[0][0]<.5&&after.focusRects[0][2]>.5);
  assert.equal(r.image,1);
  const p=decoded(s.images[0]);
  assert.equal(s.images[0].via,'supplied-proxy');
  assert.match(p.marker,/OFFLINE PROXY ONLY/);
  assert.equal(p.W,r.sheet.width);assert.equal(p.H,r.sheet.height);
  assert.deepEqual(centre(p,before.tile),[0,164,255]);
  assert.deepEqual(centre(p,after.tile),[255,114,0]);
  // The permanent pixel banner is outside the viewport.
  assert.deepEqual(p.pixel(before.tile[0]+2,before.tile[1]-11),[238,235,208]);
});

test('same-depth ambiguity never reports either box as visible or behind, even after reorder',()=>{
  const {s,render}=fixture(), boxes={z:box([0,0,1],'#40ffff'),a:box([0,0,1],'#ffaaff')};
  const r=render({...spec,boxes});
  const q=render({...spec,boxes:{a:boxes.a,z:boxes.z}});
  assert.deepEqual(q.frames,r.frames);
  const [A,B]=r.frames[0].stats;
  assert.ok(r.frames[0].depthTies>0);
  assert.deepEqual(A,[A[0],0,0,A[0]]);
  assert.deepEqual(B,A);
  assert.deepEqual(centre(decoded(s.images[0]),r.frames[0].tile),[245,90,220]);
  assert.equal(s.images[0].data,s.images[1].data);
});

test('different viewpoints reverse real nearest-surface order, not declaration order',()=>{
  const {render,s}=fixture();
  const boxes={a:box([0,-1,1],'#00ff00'),b:box([0,1,1],'#0000ff')};
  const r=render({...spec,boxes,frames:[{atS:0},
    {atS:0,view:{pos:[0,6,1],target:[0,0,1],fov:48}}]});
  assert.equal(r.frames[0].stats[1][1],0);
  assert.equal(r.frames[1].stats[0][1],0);
  const p=decoded(s.images[0]);
  assert.deepEqual(centre(p,r.frames[0].tile),[0,255,0]);
  // Viewing the opposite face deliberately uses a darker proxy tone.
  assert.deepEqual(centre(p,r.frames[1].tile),[0,0,194]);
});

test('rig frames use the real joint arc and oriented proxy; a cluttered shot can be inspected',()=>{
  const {render}=fixture();
  const rig={
    anchor:{origin:[0,0,0]},
    parts:{gate:{model:'gate_fake',offset:[0,0,1],box:{min:[-1.6,-.1,-.8],max:[1.6,.1,.8]},
      joint:{kind:'hinge',axis:[0,0,1],pivot:[0,0,0]}}},
    keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}],
    keepOut:{hint:{space:'world',pos:[0,1,1],box:{min:[-.2,-.2,-.2],max:[.2,.2,.2]}}},
  };
  const r=render({...spec,rig,rigColours:{gate:'#9010ad'},attach:false,
    boxes:{parcel:box([0,2,1],'#ff7300')},focus:['parcel'],frames:[{atS:0},{atS:.5},{atS:1.75},{atS:2}]});
  assert.equal(r.rig.state,'blocked');
  assert.ok(r.frames.at(-1).rigConflictCount>0);
  assert.deepEqual(r.palette,[['parcel','#ff7300'],['gate','#9010ad']]);
  assert.equal(r.frames[0].stats[0][1],0);
  assert.ok(r.frames[2].stats[0][1]>0);
  assert.ok(r.frames[3].stats[0][1]>r.frames[2].stats[0][1]);
  assert.equal(r.image,null);
});

test('near clipping distinguishes an interior camera from missing geometry, without painting a fake cap',()=>{
  const {render,s}=fixture();
  const r=render({...spec,view:{pos:[0,0,1],rotDeg:[0,0,0],fov:48},boxes:{
    shell:box([0,0,1],'#9c865f',[-2,-2,-2],[2,2,2]),
    back:box([0,-4,1],'#ffffff'),thin:box([0,.02,1],'#ff0000',[-.5,-.001,-.5],[.5,.001,.5]),
  }});
  assert.deepEqual(r.frames[0].cameraInside,['shell']);
  assert.deepEqual(r.frames[0].stats[0],[0,0,0,0]); // fully behind the camera
  assert.deepEqual(r.frames[0].stats[2],[0,0,0,0]); // entirely before the near plane
  assert.deepEqual(centre(decoded(s.images[0]),r.frames[0].tile),[119,102,72]); // shell's actual exit face
});

test('the largest sheet stays within the picture and report budgets',()=>{
  const {s,render}=fixture();
  const boxes=Object.fromEntries(Array.from({length:12},(_,i)=>
    ['v'+i,box([(i%4-1.5)*.8,Math.floor(i/4)*1.5,1.3],'#b0e2ab')]));
  const r=render({...spec,boxes,width:320,height:180,
    frames:Array.from({length:6},(_,i)=>({atS:i,poses:{v0:{pos:[i*.25,0,1.3]}}}))});
  assert.equal(r.frames.length,6);
  assert.equal(r.sheet.columns,3);
  assert.equal(r.image,1);
  assert.ok(s.images[0].data.length<1024*1024);
  assert.ok(JSON.stringify(r,null,1).length<12000);
  for(const _ of Array.from({length:11})) s.images.push({data:''});
  const full=render({...spec,boxes});
  assert.equal(full.image,null);
  assert.equal(full.issue,'attachment_count_budget');
  assert.equal(full.frames.length,1);
});

test('refuse forged or unsupported inputs before attaching an image',()=>{
  const {s,render}=fixture(), boxes={door:box([0,0,1],'#c0f1b3')};
  assert.throws(()=>render({...spec,boxes,rig:null}),/authored rig/);
  assert.throws(()=>render({...spec,boxes,view:{pos:[0,0,1],target:[0,0,0],fov:48}}),/explicit rotDeg/);
  assert.throws(()=>render({...spec,boxes,frames:[{atS:0,clockMs:30}]}),/unexpected frame/);
  assert.throws(()=>render({...spec,boxes,frames:[{atS:2},{atS:1}]}),/nondecreasing/);
  assert.throws(()=>render({...spec,boxes,frames:[{atS:0,poses:{other:{pos:[0,0,1]}}}]}),/static boxes/);
  assert.equal(s.images.length,0);
});

test('real disconnected MCP sends one labelled PNG with zero game requests',{timeout:300000},async()=>{
  const n='playblast-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'playblast.sheet'})).content[0].text,/wholly offline|Offline|Depth-order/);
    const input={...spec,focus:['door'],boxes:{door:box([0,0,1],'#c0f1b3')}};
    const q=await client.call('run',{code:`
      const p=playblast.sheet(${JSON.stringify(input)});
      let refused=false;
      try {capture.colourChange({before:p,after:p,target:[0,0,.4,1],control:[.6,0,1,1],colour:"pink"});}
      catch(e) {refused=e.message.includes("original capture.observe");}
      return [p.state,p.source,p.image,p.visualConfirmed,p.frames[0].stats[0][1]>0,refused];
    `});
    const message=q.content.find(c=>c.type==='text').text;
    assert.equal(!!q.isError,false,message);
    assert.equal(q._meta.requests,0);
    assert.match(message,/=> \["proxy_rendered","supplied-proxy",1,null,true,true\]/);
    const pictures=q.content.filter(c=>c.type==='image');
    assert.equal(pictures.length,1);
    assert.equal(pictures[0].mimeType,'image/png');
    assert.match(decoded(pictures[0]).marker,/NOT GAME CAPTURE/);
    const rig={anchor:{origin:[0,0,0]},parts:{gate:{model:'gate_fake',offset:[3,0,0],
      box:{min:[-.75,-.1,0],max:[.75,.1,1.5]},joint:{kind:'hinge',axis:[0,0,1],pivot:[0,0,0]}}},
      keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}]};
    const multi=await client.call('run',{code:`
      const rig=${JSON.stringify(rig)};
      const shot=rigShot.plan({rig,lead:"gate",stations:[0,2],
        camera:{offsets:[[0,-4,1]],lenses:[40],minHeight:0,maxSpeedMps:30,maxTurnDegSec:350}});
      const frames=[0,1,2].map(atS=>({atS,view:rigShot.frame(shot,atS).view}));
      const p=playblast.sheet({rig,width:128,height:72,frames,focus:["gate"]});
      return [shot.state,shot.blocked.stage,p.source,p.image,
        p.frames.map(f=>f.stats[0][1]>0),p.visualConfirmed];
    `});
    const meta=multi.content.find(c=>c.type==='text').text;
    assert.equal(!!multi.isError,false,meta);
    assert.equal(multi._meta.requests,0);
    assert.match(meta,/=> \["blocked","true-rig-screening","supplied-proxy",1,\[true,true,true\],null\]/);
    assert.equal(multi.content.filter(c=>c.type==='image').length,1);
  } finally {client.close();}
});
