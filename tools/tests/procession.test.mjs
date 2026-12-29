import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as route } from '../../mcp/lang/modules/blocking_routes.mjs';
import { install as tracking } from '../../mcp/lang/modules/tracking.mjs';
import { install as playblast } from '../../mcp/lang/modules/playblast.mjs';
import { install } from '../../mcp/lang/modules/procession.mjs';

const cfg={GtaError:Error};
const seed={blocking:route({...cfg,globals:{}}).into.blocking,...tracking(cfg).globals};
const proc=install({...cfg,globals:seed}).globals.procession;
const box={min:[-.18,-.18,0],max:[.18,.18,1.3]};
const crossing={
  origin:[0,0,1],durationTicks:32,
  marks:{west:[-3,0],east:[3,0],south:[0,-3],north:[0,3]},
  edges:[['west','east'],['south','north']],
  roles:{host:{from:'west',to:'east',speedMps:2},guest:{from:'south',to:'north',speedMps:2,departTicks:[0,6]}},
};
const input={stages:[{id:'crossing',stage:crossing}],lead:'host',boxes:{host:box,guest:box},
  camera:{offsets:[[0,-10,2],[0,-13,3]],lenses:[55,65],minHeight:0}};

test('a flyable two-shot needs a cast route and a camera, then provides exact waiting, crossing and final marks',()=>{
  const p=proc.plan(input);
  assert.equal(p.state,'planned',JSON.stringify(p.stages));
  assert.deepEqual(p.stations,[0,6,12,18,32]);
  assert.equal(p.durationS,8);
  assert.equal(p.stages[0].routeSearchComplete,true);
  const a=proc.frame(p,1),b=proc.frame(p,2),c=proc.frame(p,6);
  assert.equal(a.cast.host.phase,'moving');
  assert.equal(a.cast.guest.phase,'waiting');
  assert.deepEqual(a.cast.guest.pos,[0,-3,1]);
  assert.deepEqual(b.cast.host.pos,[1,0,1]);
  assert.deepEqual(b.cast.guest.pos,[0,-2,1]);
  assert.equal(c.cast.host.phase,'arrived');
  assert.deepEqual(c.cast.guest.pos,[0,3,1]);
  assert.equal(b.subjects.length,2);
  assert.equal(b.visualConfirmed,null);
  assert.equal(p.sequence,undefined);
});

test('pick a camera-compatible alternative rather than calling an unfilmable route a success',()=>{
  const tooWide={...crossing,marks:{...crossing.marks,south:[0,-17],north:[0,-13]},roles:{
    ...crossing.roles,guest:{from:'south',to:'north',speedMps:2},
  }};
  const testSpec={...input,stages:[{id:'far',stage:tooWide},{id:'crossing',stage:crossing}]};
  const p=proc.plan(testSpec);
  assert.equal(p.state,'planned');
  assert.equal(p.stages[0].phase,'tracking');
  assert.notEqual(p.stages[0].state,'planned');
  assert.equal(p.selected,'crossing');
  // Cast circles alone see nothing wrong with the first route.
  assert.equal(seed.blocking.routeCast(tooWide).state,'planned');
});

test('crop a rotated set without retiming the independent route or dropping a departure boundary',()=>{
  const stage={...crossing,origin:[10,20,2],headingDeg:90};
  const p=proc.plan({...input,stages:[{id:'turn',stage,windowTicks:[3,16]}]});
  assert.equal(p.state,'planned',JSON.stringify(p.stages));
  assert.equal(p.durationS,3.25);
  assert.deepEqual(p.stations,[3,6,12,16]);
  const beginning=proc.frame(p,0), t=proc.frame(p,1.25);
  assert.equal(beginning.routeTick,3);
  assert.equal(beginning.cast.guest.phase,'waiting');
  assert.deepEqual(beginning.cast.guest.pos,[13,20,2]);
  assert.deepEqual(t.cast.guest.pos,[12,20,2]);
  assert.equal(t.cast.host.yawDeg,90);
  assert.equal(proc.frame(p,p.durationS).cast.host.phase,'arrived');
  assert.throws(()=>proc.frame(p,p.durationS+.001),/inside/);
});

test('a continuous camera boom must not pass through an unframed extra even with clear endpoint views',()=>{
  const stage={...crossing,marks:{...crossing.marks,extra:[0,-4]},
    roles:{host:crossing.roles.host,watcher:{stay:'extra',radiusM:.65}}};
  const s={stages:[{id:'solo',stage}],lead:'host',boxes:{host:box},
    camera:{offsets:[[0,-4,1]],lenses:[55],minHeight:0}};
  const no=proc.plan(s);
  assert.equal(no.state,'unresolved');
  assert.equal(no.stages[0].phase,'camera_cast');
  assert.equal(no.stages[0].contact.role,'watcher');
  assert.equal(no.stages[0].contact.proxy,'unframed_infinite_column');
  assert.deepEqual(no.stages[0].contact.atS,1.5);
  const detour=proc.plan({...s,camera:{...s.camera,offsets:[[0,-4,1],[0,-6,1]]}});
  assert.equal(detour.state,'planned');
  assert.equal(detour.stages[0].fallbackOffset,1);
  assert.ok(proc.frame(detour,1.5).view.pos[1]<-5);
});

test('route circles must cover the authored model extents rather than a little paper pivot',()=>{
  const p=proc.plan({...input,boxes:{...input.boxes,host:{min:[-1,-1,0],max:[1,1,1]}}});
  assert.equal(p.state,'blocked');
  assert.equal(p.stages[0].role,'host');
  assert.equal(p.stages[0].reason,'framed box exceeds authored route radius');
  assert.ok(p.stages[0].requiredM>1.41);
});

test('the preservation budget refuses replacement chords and a shorter filming window retains real vertices',()=>{
  const marks={}, edges=[], roles={};
  for(let i=0;i<2;i++) {
    for(let j=0;j<6;j++) {
      const n='r'+i+'m'+j;
      marks[n]=[j,4*i];
      if(j) edges.push(['r'+i+'m'+(j-1),n]);
    }
    roles['r'+i]={from:'r'+i+'m0',to:'r'+i+'m5',speedMps:1.5,departTicks:[i]};
  }
  const stage={origin:[0,0,1],marks,edges,roles,durationTicks:24};
  const s={...input,lead:'r0',boxes:{r0:box},stages:[{id:'dense',stage}],camera:{offsets:[[0,-10,2]],minHeight:0}};
  const p=proc.plan(s);
  assert.equal(p.state,'unresolved');
  assert.match(p.stages[0].reason,/exact route stations/);
  const cut=proc.plan({...s,stages:[{id:'cut',stage,windowTicks:[6,14]}]});
  assert.equal(cut.state,'planned',JSON.stringify(cut.stages));
  assert.deepEqual(cut.stations,[6,7,9,10,12,13,14]);
});

test('preview is directly accepted by the proxy renderer without dropping same-time poses or aspect',()=>{
  const p=proc.plan({...input,boxes:{host:{...box,colour:'#d00741'},guest:box},camera:{...input.camera,aspect:1.5}});
  assert.equal(p.state,'planned',JSON.stringify(p.stages));
  const q=proc.preview(p,[0,1.75,2,8]);
  assert.equal(q.spec.width/q.spec.height,1.5);
  assert.deepEqual(q.spec.frames[2].poses.guest.pos,[0,-2,1]);
  assert.equal(q.spec.boxes.host.colour,'#d00741');
  const ctx={...cfg,s:{images:[]},globals:{}};
  const r=playblast(ctx).globals.playblast.sheet(q.spec);
  assert.equal(r.source,'supplied-proxy');
  assert.equal(r.frames.length,4);
  assert.equal(r.image,1);
  assert.equal(ctx.s.images[0].mimeType,'image/png');
  assert.throws(()=>proc.preview({...p},[1]),/original selected/);
  assert.throws(()=>proc.preview(p,[4,3]),/nondecreasing/);
});

test('real disconnected MCP turns a route into one cast-and-camera proxy sheet with no requests',{timeout:300000},async()=>{
  const n='auteur-procession-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try{
    assert.match((await client.call('help',{goal:'procession.plan'})).content[0].text,/windowTicks/);
    const r=await client.call('run',{code:`
      const p=procession.plan(${JSON.stringify(input)});
      const sheet=playblast.sheet(procession.preview(p,[0,2,6]).spec);
      const f=procession.frame(p,2);
      return [p.state,p.selected,p.stations,f.cast.guest.phase,f.cast.guest.pos,sheet.source,sheet.image,sheet.visualConfirmed];
    `});
    const message=r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned","crossing",\[0,6,12,18,32\],"moving",\[0,-2,1\],"supplied-proxy",1,null\]/);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1);
  }finally{client.close();}
});
