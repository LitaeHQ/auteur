import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {api,install} from '../../mcp/lang/modules/flow_proxy.mjs';

const flow=install({GtaError:Error}).globals.flowProxy,z=[0,0,0];
const view=(pos=z,rotDeg=z)=>({pos,rotDeg,fov:90});
const pose=(pos,rot=z)=>({pos,rot});
const box=(from,to,min=[-.7,-.1,-.65],max=[.7,.1,.65])=>({min,max,from,...(to?{to}:{})});
const base={views:[view(),view()],width:128,height:128,attach:false};
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
const centre={uv:[.5,.5]};
const role=(p,id,dir='forward')=>p[dir].roles.find(r=>r.id===id);
const front=pose([0,5,0]),rear=pose([0,8,0]);

test('constant camera tracks a material point laterally, not a destination bounding-box center',()=>{
  const p=flow.compare({...base,boxes:{tag:box(front,pose([.9,5,0]))}});
  const r=flow.pick(p,centre);
  assert.equal(r.state,'matched');assert.equal(r.sourceRole,'tag');
  equalPair(r.localPoint,[0,-.1,0]);
  equalPair(r.beforePoint,[0,4.9,0]);equalPair(r.afterPoint,[.9,4.9,0]);
  near(r.vectorUV[0],.9/9.8);near(r.vectorUV[1],0);
  equalPair(r.cameraUV,[0,0]);equalPair(r.sceneUV,r.vectorUV);
  const back=flow.pick(p,{uv:r.toUV,leg:'reverse'});
  equalPair(back.vectorUV,r.vectorUV.map(v=>-v));equalPair(back.toUV,[.5,.5]);
  assert.equal(p.visualConfirmed,null);assert.equal(r.executed,false);
  assert.equal(Object.values(p.forward.samples).reduce((a,b)=>a+b),128*128);
});

test('motion cancelled by following camera still has separately identifiable components',()=>{
  const p=flow.compare({...base,views:[view(),view([.9,0,0])],boxes:{tag:box(front,pose([.9,5,0]))}});
  const r=flow.pick(p,centre);
  assert.equal(r.state,'matched');
  equalPair(r.vectorUV,[0,0]);
  equalPair(r.cameraUV,[-.9/9.8,0]);equalPair(r.sceneUV,[.9/9.8,0]);
  const s=role(p,'tag');
  near(s.rmsUV,0);assert.ok(s.decomposition.meanCameraUV[0]<-.08);
  near(s.decomposition.meanCameraUV[0]+s.decomposition.meanSceneUV[0],0);
});

test('new foreground occlusion and reverse-only reveals do not become valid flow',()=>{
  const panelA=pose([1.15,4,0]),panelB=pose([0,4,0]);
  const p=flow.compare({...base,boxes:{
    panel:box(panelA,panelB),
    wall:box(rear,null,[-2,-.1,-1.2],[2,.1,1.2]),
  }});
  const f=flow.pick(p,centre);
  assert.equal(f.state,'target-occluded');assert.equal(f.sourceRole,'wall');assert.equal(f.blocker,'panel');
  assert.equal(f.cameraUV,undefined);
  assert.ok(role(p,'wall').samples['target-occluded']>0);
  assert.ok(role(p,'wall','reverse').samples['target-occluded']>0);
  const q=flow.pick(p,{uv:[.62,.5],leg:'reverse'});
  assert.equal(q.state,'target-occluded');assert.equal(q.sourceRole,'wall');assert.equal(q.blocker,'panel');
});

test('half-turn self-hides the original material even though the same silhouette fills the picture',()=>{
  const p=flow.compare({...base,boxes:{tag:box(front,pose([0,5,0],[0,0,180]))}});
  const f=flow.pick(p,centre);
  assert.equal(f.state,'target-self-hidden');assert.equal(f.blocker,'tag');
  equalPair(f.vectorUV,[0,0]);near(f.afterPoint[1],5.1);
  assert.equal(role(p,'tag').meanUV,null);
});

test('separate crop, camera depth clipping, ties and empty source',()=>{
  let p=flow.compare({...base,boxes:{tag:box(front,pose([20,5,0]))}});
  const f=flow.pick(p,centre);assert.equal(f.state,'target-cropped');assert.ok(f.toUV[0]>2);
  assert.equal(flow.pick(p,{uv:[0,0]}).state,'source-empty');
  p=flow.compare({...base,boxes:{tag:box(front,pose([0,-5,0]))}});
  assert.equal(flow.pick(p,centre).state,'target-depth');
  p=flow.compare({...base,boxes:{tag:box(front),control:box(pose([3,5,0]),front)}});
  let q=flow.pick(p,centre);
  assert.equal(q.state,'target-tied');assert.deepEqual(q.targetTies,['control','tag']);
  p=flow.compare({...base,boxes:{tag:box(front),control:box(front)}});
  q=flow.pick(p,centre);
  assert.equal(q.state,'source-tied');assert.deepEqual(q.sourceTies,['control','tag']);
});

test('camera-only off-axis shift remains motion of the view, height and horizontal signs intact',()=>{
  const a={...view(),opticalCenter:[.45,.54]},b={...view(),opticalCenter:[.62,.44]};
  const p=flow.compare({...base,views:[a,b],boxes:{tag:box(front)},reverse:false});
  assert.equal(p.reverse,null);
  const f=flow.pick(p,{uv:a.opticalCenter});
  assert.equal(f.state,'matched');equalPair(f.vectorUV,[.17,-.1]);equalPair(f.sceneUV,[0,0]);
  equalPair(flow.pick(p,{uv:b.opticalCenter,leg:'reverse'}).toUV,a.opticalCenter);
});

test('only original unedited model applies; malformed or accessor geometry does not execute',()=>{
  const spec={...base,boxes:{tag:box(front)}},p=flow.compare(spec),f=flow.pick(p,centre);
  spec.boxes.tag=box(pose([20,5,0]));p.forward.samples.matched=0;
  assert.deepEqual(flow.pick(p,centre),f);
  assert.throws(()=>flow.pick({...p},centre),/original/);
  assert.throws(()=>flow.compare({...spec,views:[view([20,5,0]),view()]}),/lies in or on/);
  let ran=false;
  const bad={...spec,views:[view(),view()]};
  Object.defineProperty(bad.views[0],'pos',{get(){ran=true;return z;}});
  assert.throws(()=>flow.compare(bad),/data fields/);assert.equal(ran,false);
});

function decode(im) {
  const b=Buffer.from(im.data,'base64'),chunks={};
  assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<b.length;){
    const len=b.readUInt32BE(i),tag=b.toString('ascii',i+4,i+8),end=i+8+len;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));chunks[tag]=b.subarray(i+8,end);i=end+4;
  }
  const w=chunks.IHDR.readUInt32BE(0),h=chunks.IHDR.readUInt32BE(4),raw=inflateSync(chunks.IDAT),stride=3*w+1;
  assert.equal(raw.length,stride*h);
  return {w,h,tag:chunks.tEXt.toString(),pixel:(x,y)=>[...raw.subarray(y*stride+x*3+1,y*stride+x*3+4)]};
}

test('disconnected MCP attaches real forward/reverse diagnostic vector pixels',async()=>{
  const n='auteur-flow-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='flowProxy.compare').example.replace('return a','');
    const r=await call('run',{code:src+`
      const pick=flowProxy.pick(a,{uv:[.48,.5]});
      return {viewport:a.viewport,forward:a.forward,reverse:a.reverse,idx:a.image,
        spot:pick.vectorUV,cam:pick.cameraUV,scene:pick.sceneUV,val:a.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.val,null);
    assert.equal(q.idx,1);assert.ok(q.spot[0]>.04&&q.cam[0]<0&&q.scene[0]>.075);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const image=decode(images[0]),[x0,y0]=q.forward.tile,[x1,y1]=q.reverse.tile;
    assert.match(image.tag,/OFFLINE FLOW PROXY; NOT GAME CAPTURE/);
    assert.deepEqual(image.pixel(4,3),[238,235,208]);
    const v0=image.pixel(x0+92,y0+53),v1=image.pixel(x1+100,y1+53);
    assert.ok(v0[0]>155&&v0[1]===128&&v0[2]===128);
    assert.ok(v1[0]<100&&v1[1]===128&&v1[2]===128);
    let occ=0;
    for(let y=0;y<q.viewport.height;y++)for(let x=0;x<q.viewport.width;x++){
      const c=image.pixel(x0+x,y0+y);
      if(c[0]===35&&c[1]===156&&c[2]===182)occ++;
    }
    assert.equal(occ,q.forward.samples['target-occluded']);assert.ok(occ>150);
  } finally {close();}
});
