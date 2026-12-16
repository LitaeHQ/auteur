import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32,inflateSync} from 'node:zlib';
import {api,install} from '../../mcp/lang/modules/pano_scout.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const cfg={GtaError:Error},pano=install(cfg).globals.pano,z=[0,0,0];
const box=(pos,rot=z,min=[-1,-.1,-.6],max=[1,.1,.6],colour='#0088ff')=>({frame:{pos,rot},min,max,colour});
const seed={origin:z,attach:false,boxes:{front:box([0,5,0]),back:box([0,-6,0]),hidden:box([0,8,0])}};
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const totals=s=>s.reduce((x,v)=>x+v,0);
const role=(p,id)=>p.roles.find(r=>r.id===id);

test('owners partition projected pixels, while a far specimen stays hidden',()=>{
  const p=pano.render(seed);
  assert.equal(p.state,'proxy_rendered');
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  assert.equal(totals(p.samples),p.viewport.width*p.viewport.height);
  near(totals(p.steradians),4*Math.PI,1e-8);
  const a=role(p,'hidden'),b=role(p,'front'),c=role(p,'back');
  assert.ok(a.samples[0]>80);assert.equal(a.samples[0],a.samples[2]);
  assert.equal(a.samples[1],0);assert.equal(a.peekUV,null);
  assert.ok(b.samples[1]>200);assert.ok(c.samples[1]>100);
  for(const s of p.roles){
    assert.equal(s.samples[0],totals(s.samples.slice(1)));
    near(s.steradians[0],totals(s.steradians.slice(1)),1e-8);
  }
  assert.equal(pano.focus(p,{role:'hidden'}).reason,'modeled-occlusion');
  assert.equal(pano.pick(p,[.5,.5]).hit.role,'front');
});

test('same back-facing model wraps at both atlas edges without becoming a full-sphere span',()=>{
  const p=pano.render(seed),r=role(p,'back');
  assert.equal(r.bearing.wraps,true);assert.ok(r.bearing.startDeg>165);
  assert.ok(r.bearing.spanDeg>=16&&r.bearing.spanDeg<=24);
  const a=pano.pick(p,[0,.5]),b=pano.pick(p,[1,.5]);
  assert.deepEqual(a,b);assert.equal(a.hit.role,'back');
  const f=pano.focus(p,{role:'back',fov:66});
  assert.equal(f.hit.role,'back');assert.equal(f.view.fov,66);
  assert.ok(Math.abs(f.bearingDeg)>175);
  const moved=pano.render({...seed,headingDeg:90});
  const centred=pano.pick(moved,[.75,.5]);
  assert.equal(centred.hit.role,'front');
  assert.ok(!role(moved,'back').bearing.wraps);
  near(centred.view.rotDeg[2],0);
});

test('perspective solid angle is stable at a pole where unweighted pixel count is inflated',()=>{
  const platespec={origin:z,attach:false,width:640,
    boxes:{equator:box([0,5,0],z,[-1,-.1,-1],[1,.1,1]),pole:box([0,0,5],[90,0,0],[-1,-.1,-1],[1,.1,1])}};
  const p=pano.render(platespec),plane=p.viewport.width;
  assert.equal(plane,640);
  const area=4*Math.atan(1/(4.9*Math.sqrt(4.9**2+2)));
  const eq=role(p,'equator'),pole=role(p,'pole');
  near(eq.steradians[1],area,.01);near(pole.steradians[1],area,.006);
  assert.ok(pole.samples[1]>3*eq.samples[1]);
  assert.equal(pano.pick(p,[.93,0]).hit.role,'pole');
  const look=pano.focus(p,{role:'pole'});
  assert.equal(look.hit.role,'pole');assert.ok(look.elevationDeg>87);
  const forward=axesFromRotation(look.view.rotDeg).forward,world=look.point;
  assert.ok(world.every((v,i)=>Math.abs(v-forward[i]*look.hit.depthM)<1e-8));
});

test('equal first hit is a tie, not a hit on whichever role sorts first',()=>{
  const f=box([0,5,0]),p=pano.render({origin:z,attach:false,boxes:{a:f,b:{...f,colour:'#f09140'},behind:box([0,8,0])}});
  const r=pano.pick(p,[.5,.5]);
  assert.deepEqual(r.hit,{state:'tied',roles:['a','b'],depthM:4.9});
  assert.equal(r.point,null);
  for(const id of ['a','b']){
    const s=role(p,id).samples;assert.ok(s[3]>200);assert.equal(s[0],s[3]);assert.equal(s[1],0);
    assert.equal(pano.focus(p,{role:id}).reason,'no-unique-visible-sample');
  }
  assert.equal(pano.focus(p,{role:'behind'}).reason,'modeled-occlusion');
});

test('sample atlas does not claim subpixel absence; exact pick can still hit',()=>{
  const p=pano.render({origin:z,attach:false,width:144,boxes:{
    mark:box([0,100,0],z,[-.002,-.1,-.002],[.002,.1,.002]),
    distant:box([0,-510,0]),
  }});
  assert.equal(role(p,'mark').samples[0],0);
  assert.equal(pano.focus(p,{role:'mark'}).reason,'not-sampled');
  assert.equal(pano.pick(p,[.5,.5]).hit.role,'mark');
  assert.equal(pano.pick(p,[0,.5]).hit.state,'empty');
});

test('camera pose looks down the reported 3D ray through tilted boxes',()=>{
  const p=pano.render({origin:[2,-3,1],headingDeg:-70,width:180,attach:false,
    boxes:{slanted:box([6,-6,4],[12,-34,43],[-.7,-.3,-1.2],[.6,.4,1.3])}});
  const r=pano.focus(p,{role:'slanted'}),t=r.hit.depthM;
  assert.equal(r.hit.role,'slanted');
  const a=pano.pick(p,r.uv);
  assert.deepEqual(a.point,r.point);
  const d=axesFromRotation(r.view.rotDeg).forward;
  r.point.forEach((v,i)=>near(v,r.view.pos[i]+d[i]*t));
});

test('model is not rebuilt from editable summaries; invalid origins and data getters refuse',()=>{
  const small=structuredClone(seed),p=pano.render(small),f=pano.focus(p,{role:'front'});
  small.boxes.front.frame.pos[1]=-5;small.origin[0]=10;
  p.origin[0]=700;p.roles.find(r=>r.id==='hidden').samples[0]=0;
  assert.deepEqual(pano.focus(p,{role:'front'}),f);
  assert.equal(pano.focus(p,{role:'hidden'}).reason,'modeled-occlusion');
  assert.throws(()=>pano.pick({...p},[.5,.5]),/original/);
  assert.throws(()=>pano.render({...seed,origin:[0,5,0]}),/lies in or on front/);
  assert.throws(()=>pano.render({...seed,width:145}),/even/);
  let called=false;
  const x={...seed};
  Object.defineProperty(x,'boxes',{get(){called=true;return x;}});
  assert.throws(()=>pano.render(x),/data fields/);assert.equal(called,false);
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

test('disconnected MCP renders a real proxy panorama then a correctly oriented rectilinear shot',async()=>{
  const n='auteur-pano-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='pano.render').example.replace('return a','');
    const r=await call('run',{code:src+`
      const mural=pano.focus(a,{role:"mural"});
      const b=playblast.sheet({boxes:{mural:{pos:[0,-6,1.6],min:[-.9,-.15,-.4],max:[.9,.15,.4],colour:"#b482ed"}},
        view:mural.view,frames:[{atS:0}],width:128,height:72,focus:["mural"]});
      return {viewport:a.viewport,hidden:a.roles.find(x=>x.id==="display").samples,
        seam:a.roles.find(x=>x.id==="mural").bearing.wraps,focus:mural.hit.role,atlas:a.image,shot:b.image,
        tile:b.frames[0].tile,bounds:b.frames[0].focusRects[0],val:a.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.val,null);
    assert.equal(q.focus,'mural');assert.equal(q.seam,true);assert.equal(q.hidden[1],0);
    assert.equal(q.atlas,1);assert.equal(q.shot,2);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,2);
    const atlas=decode(images[0]),shot=decode(images[1]),{width,height,y}=q.viewport;
    assert.match(atlas.tag,/OFFLINE 360 PROXY; NOT GAME CAPTURE/);
    assert.equal(atlas.w,width);assert.equal(atlas.h,height+y);assert.equal(width,height*2);
    assert.deepEqual(atlas.pixel(4,3),[238,235,208]);
    const front=atlas.pixel(width/2,y+height/2),rearL=atlas.pixel(0,y+height/2-3),
      rearR=atlas.pixel(width-1,y+height/2-3);
    assert.ok(front[2]>front[1]&&front[1]>front[0]);
    assert.ok(rearL[0]>rearL[1]&&rearL[2]>rearL[0]);assert.deepEqual(rearL,rearR);
    assert.ok(q.bounds[0]<.5&&q.bounds[2]>.5&&q.bounds[1]<.5&&q.bounds[3]>.5);
    const centre=shot.pixel(q.tile[0]+64,q.tile[1]+36);
    assert.ok(centre[2]>centre[0]&&centre[0]>centre[1]);
  } finally {close();}
});
