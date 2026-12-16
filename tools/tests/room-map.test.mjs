import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/room_map.mjs';
const {roomMap:r}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  floor:{min:[-4,-3],max:[4,3]},
  walls:{divider:{min:[-.1,-3],max:[.1,3],along:'y'}},
  portals:{short:{wall:'divider',span:[-1.6,-.6],heightM:1.6},tall:{wall:'divider',span:[.6,1.8],heightM:2.4}},
  marks:{apron:[-3,0],backstage:[3,0]},
});
const ask=()=>({from:'apron',to:'backstage',envelope:{widthM:.6,lengthM:.45,heightM:1.9},offer:['short','tall']});

test('orthogonal closed topology discovers two compartments, retaining named locations and portal spans',()=>{
  const p=r.plan(basic());
  assert.equal(p.state,'mapped');
  assert.equal(p.rooms.length,2);
  assert.notEqual(p.marks.apron.room,p.marks.backstage.room);
  approx(p.areaM2,46.8);
  assert.deepEqual(p.rooms.map(x=>x.marks),[['apron'],['backstage']]);
  assert.deepEqual(p.portals.tall.spans,[{state:'connects',rooms:['room1','room2'],span:[.6,1.8]}]);
  approx(p.portals.short.clearWidthM,1);
});

test('a taller scenery proxy chooses the offered taller portal, not the geometrically shorter opening',()=>{
  const a=basic(), b=ask(), p=r.route(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.additional,['tall']);
  assert.deepEqual(p.portals.map(q=>q.door),['tall']);
  assert.equal(p.minimalCertified,true);
  assert.equal(p.unusableOpenings[0].door,'short');
  assert.equal(p.unusableOpenings[0].reason,'headroom');
  assert.equal(r.check(a,b,JSON.parse(JSON.stringify(p.draft))).state,'checked');
  const short=r.route(a,{...b,envelope:{...b.envelope,heightM:1.4}});
  assert.equal(short.state,'planned');
  assert.deepEqual(short.additional,['short'],'equal gate count preserves offer order');
  const q=r.route(a,{...b,open:['short'],offer:['tall']});
  assert.equal(q.state,'planned');
  assert.deepEqual(q.draft.open,['short','tall']);
  assert.deepEqual(q.portals.map(x=>x.door),['tall']);
  assert.equal(p.visualConfirmed,null);
});

test('report a partly masked aperture exactly and route only the proxy that fits the remaining span',()=>{
  const a=basic();
  a.walls.pillar={min:[-.36,1.15],max:[.36,2.4]};
  const p=r.plan(a).portals.tall;
  assert.deepEqual(p.spans,[
    {state:'connects',rooms:['room1','room2'],span:[.6,1.15]},
    {state:'masked',by:'pillar',rooms:[null,null],span:[1.15,1.8]},
  ]);
  approx(p.nominalWidthM,1.2);
  approx(p.clearWidthM,.55);
  const b={...ask(),offer:['tall']};
  const tooWide=r.route(a,{...b,envelope:{...b.envelope,lengthM:.49}});
  assert.equal(tooWide.reason,'noOfferedRoute',JSON.stringify(tooWide));
  const open=r.route(a,{...b,envelope:{...b.envelope,lengthM:.32}});
  assert.equal(open.state,'planned',JSON.stringify(open));
  assert.equal(open.portals[0].door,'tall');
});

test('a pair of walls meeting at a corner does not let a finite proxy leak diagonally',()=>{
  const a={
    floor:{min:[0,0],max:[4,4]},
    walls:{low:{min:[0,0],max:[2,2]},high:{min:[2,2],max:[4,4]}},
    marks:{upper:[1,3],lower:[3,1],corner:[2,2]},
  };
  const b={from:'upper',to:'lower',envelope:{widthM:.02,lengthM:.02,heightM:1.6,padM:0}};
  const p=r.plan(a);
  assert.equal(p.rooms.length,2);
  assert.equal(p.marks.corner.state,'solid');
  assert.equal(r.route(a,b).reason,'noOfferedRoute');
  assert.equal(r.check(a,b,{open:[],path:[[1,3],[2,2],[3,1]]}).reason,'paddedWall');
});

test('two available portals are needed end to end; a budget cutoff does not claim disconnection',()=>{
  const a={
    floor:{min:[-5,-3],max:[5,3]},
    walls:{west:{min:[-1.1,-3],max:[-.9,3],along:'y'},east:{min:[.9,-3],max:[1.1,3],along:'y'}},
    portals:{left:{wall:'west',span:[-.7,.7]},right:{wall:'east',span:[-.7,.7]}},
    marks:{from:[-4,0],to:[4,0]}
  };
  const b={from:'from',to:'to',envelope:{widthM:.6,lengthM:.5,heightM:1.8},offer:['right','left']};
  assert.equal(r.plan(a).rooms.length,3);
  assert.equal(r.route(a,{...b,maxScenarios:3}).reason,'scenarioBudget');
  const p=r.route(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.additional,['right','left']);
  assert.deepEqual(p.portals.map(x=>x.door),['left','right'],'crossings reflect traversal, not preference order');
  approx(p.distanceM,8);
  const q=r.route(a,{...b,open:['left'],offer:['right']});
  assert.deepEqual(q.additional,['right']);
});

test('door crossing uses full proxy orientation and includes its opening height and fixed heading',()=>{
  const a=basic(), b={...ask(),offer:['tall'],envelope:{widthM:1.16,lengthM:.63,heightM:1.9}};
  const q=r.route(a,b);
  assert.equal(q.state,'planned',JSON.stringify(q));
  const swapped={...b,envelope:{widthM:.63,lengthM:1.16,heightM:1.9}};
  assert.equal(r.route(a,swapped).state,'blocked');
  assert.equal(r.check(a,swapped,q.draft).reason,'paddedWall');
});

test('fresh replay rejects a stale detour, an unauthorized unlisted opening and a removed always-open slot',()=>{
  const a=basic(),b=ask(),p=r.route(a,b);
  const revised=structuredClone(a);
  revised.portals.tall.span=[1.55,2.4];
  assert.equal(r.check(revised,b,p.draft).reason,'paddedWall');
  assert.throws(()=>r.check(a,{...b,offer:['short']},p.draft),/authorized openings/);
  assert.throws(()=>r.check(a,{...b,open:['short'],offer:['tall']},p.draft),/base opening/);
  assert.equal(r.check(a,b,{...p.draft,path:p.path.slice(1)}).reason,'routeEndpoints');
});

test('irregular geometry can mark a portal into the same room and an exterior-boundary portal correctly',()=>{
  const a=basic();a.walls.divider.min[1]=-2;
  const p=r.plan(a);
  assert.equal(p.rooms.length,1);
  assert.equal(p.portals.tall.spans[0].state,'sameRoom');
  const exterior=basic();
  exterior.walls.divider.min[0]=-4;
  exterior.portals={edge:{wall:'divider',span:[-.6,.6],heightM:2}};
  const q=r.plan(exterior);
  assert.equal(q.portals.edge.spans[0].state,'boundary');
  assert.ok(q.portals.edge.spans[0].rooms.some(x=>x===null));
});

test('world yaw moves the route but does not change hidden clearance; a dense oracle checks the whole padded footprint',()=>{
  const a=basic(),b=ask(),p=r.route(a,b);
  a.anchor={pos:[10,20,3],yawDeg:90};
  const w=r.route(a,b);
  assert.deepEqual(w.path,p.path);
  approx(w.worldPath[0][0],10);approx(w.worldPath[0][1],17);approx(w.worldPath[0][2],3);
  approx(w.worldPath.at(-1)[1],23);
  const halfX=.6/2+.05, halfY=.45/2+.05;
  for(let n=1;n<p.path.length;n++)for(let i=0;i<=200;i++){
    const [x,y]=p.path[n-1].map((a,k)=>a+(p.path[n][k]-a)*i/200);
    if(Math.abs(x)<.1+halfX)assert.ok(y-halfY>.6&&y+halfY<1.8);
  }
  assert.ok(p.distanceM>6);
});

test('invalid walls, portal axes, duplicate slots, malformed accessors and floor exits fail closed',()=>{
  const a=basic(),b=ask();
  delete a.walls.divider.along;
  assert.throws(()=>r.plan(a),/wall axis/);
  const c=basic();c.portals.short.span=[.6,1.1];
  assert.throws(()=>r.plan(c),/slots overlap/);
  assert.equal(r.route(basic(),{...b,from:[-4,0]}).diagnostics[0].reason,'outsideSupportedFloor');
  const getter={...basic()};let ran=false;
  Object.defineProperty(getter,'floor',{enumerable:true,get(){ran=true;return {};}});
  assert.throws(()=>r.plan(getter),/not getters/);
  assert.equal(ran,false);
});

test('real disconnected MCP maps named spaces, chooses a door and checks the walking proxy path without game calls',{timeout:45_000},async()=>{
  const id='auteur-room-map-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const s='+JSON.stringify(basic())+',b='+JSON.stringify(ask())+';const m=roomMap.plan(s);'+
      'const p=roomMap.route(s,b);const c=roomMap.check(s,b,JSON.parse(JSON.stringify(p.draft)));'+
      'return {rooms:m.rooms.length,mode:p.state,additional:p.additional,check:c.state,cross:c.portals[0].door,visual:p.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{rooms:2,mode:'planned',additional:['tall'],check:'checked',cross:'tall',visual:null});
  }finally{close();}
});
