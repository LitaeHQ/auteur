import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';
import { install } from '../../mcp/lang/modules/kit.mjs';

const cfg={GtaError:Error};
const layout=layoutInstall(cfg).globals.setLayout;
const kit=install({...cfg,globals:{setLayout:layout}}).globals.kit;
const model='mint_am_junction_box';
const port=(offset,yawDeg,profile='wall',sizeM)=>({offset,yawDeg,profile,...(sizeM?{sizeM}:{})});
const wall={model,source:'model',
  box:{min:[-.1,-1,0],max:[.1,1,1.5]},
  sockets:{left:port([0,-1,.75],180),right:port([0,1,.75],0)}};
const link=(a,portA,b,portB,gapM=0)=>({ends:[[a,portA],[b,portB]],gapM});
const two={anchor:{pos:[10,20,1],yawDeg:90},root:'a',assets:{wall},
  roles:{a:[{asset:'wall'}],b:[{asset:'wall'}]},links:[link('a','right','b','left',.04)]};
const near=(a,b,tol=1e-6)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<tol),JSON.stringify({a,b}));

const corner={
  model,source:'model',box:{min:[-.2,-.2,0],max:[.2,.2,1.6]},
  sockets:{arrival:port([-.2,0,.75],90),exit:port([0,.2,.75],0)},
};
const loop={
  anchor:{pos:[0,0,1],yawDeg:0},root:'a',
  assets:{corner,odd:{...corner,sockets:{...corner.sockets,arrival:port([-.4,0,.75],90)}}},
  roles:{a:[{asset:'corner'}],b:[{asset:'corner'}],c:[{asset:'corner'}],
    d:[{asset:'odd'},{asset:'corner',cost:2}]},
  links:[link('a','exit','b','arrival',1),link('b','exit','c','arrival',1),
    link('c','exit','d','arrival',1),link('d','exit','a','arrival',1)],
};
test('derive the adjacent pivot from two offset sockets, preserving anchor yaw and explicit gap',()=>{
  const r=kit.plan(two);
  assert.equal(r.state,'planned');
  const actual=layout.plan(r.spec);
  near(actual.marks.a.pos,[10,20,1]);
  near(actual.marks.b.pos,[7.96,20,1]);
  assert.equal(actual.marks.b.headingDeg,90);
  assert.deepEqual(r.joints[0].from,[9,20,1.75]);
  assert.deepEqual(r.joints[0].to,[8.96,20,1.75]);
  assert.equal(r.joints[0].positionErrorM,0);
  assert.equal(r.joints[0].angleErrorDeg,0);
  assert.equal(r.joints[0].scaledSizeErrorM,null);
  assert.equal(r.visualConfirmed,null);assert.equal(r.executed,false);
  assert.equal(layout.export(r.spec,{anchor:'kit_origin'}).state,'ready');
});

test('a corner loop picks a costlier part because a non-tree connector independently rejects closure',()=>{
  const r=kit.plan(loop);
  assert.equal(r.state,'planned',JSON.stringify(r.firstRejection));
  assert.equal(r.cost,2);
  assert.equal(r.selection.d.asset,'corner');
  assert.equal(r.rejections.closure,1);
  assert.equal(r.firstRejection.errorM,.2);
  assert.equal(r.joints.filter(j=>j.check==='loop').length,1);
  for(const join of r.joints) assert.equal(join.positionErrorM,0);
  const old=layout.plan(r.spec);
  near(old.marks.c.pos,[-1.4,1.4,1]);
  const copy=layout.rebase(r.spec,{anchor:'kit_origin',at:[10,20,4],yawDeg:90,worldKeepOut:{}});
  assert.equal(copy.plan.ok,true);
  near(copy.plan.marks.c.pos,[8.6,18.6,4]);
  const fails=kit.plan({...loop,roles:{...loop.roles,d:[{asset:'odd'}]}});
  assert.equal(fails.state,'blocked');
  assert.equal(fails.spec,undefined);
});

test('connector sizes are compared after scale, while a wrong or unpaired profile cannot match',()=>{
  const full={...wall,sockets:{...wall.sockets,right:port([0,1,.75],0,'flat',[.2,.4])}};
  const compact={...wall,sockets:{...wall.sockets,left:port([0,-1,.75],180,'flat',[.4,.8])}};
  const wrong={...compact,sockets:{...compact.sockets,left:port([0,-1,.75],180,'round',[.4,.8])}};
  const r=kit.plan({...two,assets:{full,compact,wrong},roles:{a:[{asset:'full'}],b:[
    {asset:'wrong',scale:.5},{asset:'compact'},{asset:'compact',scale:.5,cost:1}]}});
  assert.equal(r.state,'planned');
  assert.equal(r.rejections.profile,2);
  assert.equal(r.selection.b.scale,.5);
  assert.equal(r.joints[0].scaledSizeErrorM,0);
  assert.equal(layout.plan(r.spec).marks.b.scale,.5);
  assert.deepEqual(r.joints[0].to,[8.96,20,1.75]);
  const no=kit.plan({...two,assets:{full,wall},roles:{a:[{asset:'full'}],b:[{asset:'wall'}]}});
  assert.equal(no.state,'blocked');
  assert.equal(no.firstRejection.kind,'profile');
});

test('ports can look aligned while their model boxes overlap or block a required aisle',()=>{
  const long={...wall,box:{min:[-.1,-2,0],max:[.1,2,1.5]}};
  const b=kit.plan({...two,assets:{wall,long},roles:{a:[{asset:'wall'}],b:[{asset:'long'}]}});
  assert.equal(b.state,'blocked');
  assert.equal(b.firstRejection.kind,'geometry');
  assert.ok(b.firstRejection.conflict.gapM<0);
  const aisle=kit.plan({...two,keepOut:{path:{anchor:'kit_origin',offset:[0,2,0],
    box:{min:[-.5,-.4,0],max:[.5,.4,2]}}}});
  assert.equal(aisle.state,'blocked');
  assert.equal(aisle.firstRejection.conflict.keepOut,'path');
});

test('stock limits and bounded search do not upgrade a partial optimum or missing solution',()=>{
  const stock=kit.plan({...two,inventory:{wall:1}});
  assert.equal(stock.state,'blocked');
  assert.equal(stock.firstRejection.kind,'stock');
  const unresolved=kit.plan({...two,maxChecks:1});
  assert.equal(unresolved.state,'unresolved');
  assert.equal(unresolved.spec,undefined);
  const part=(type,which)=>({...wall,sockets:{...wall.sockets,[which]:
    port([0,which==='right'?1:-1,.75],which==='right'?0:180,type)}});
  const variants={...two,assets:{a0:part('type_a','right'),a1:part('type_b','right'),
    b0:part('type_b','left'),b1:part('type_a','left')},
    roles:{a:[{asset:'a0'},{asset:'a1',cost:1}],b:[{asset:'b0'},{asset:'b1',cost:5}]}};
  const p=kit.plan({...variants,maxChecks:3});
  assert.equal(p.state,'partial');
  assert.equal(p.search.exhaustive,false);
  assert.equal(p.cost,5);
  assert.equal(layout.plan(p.spec).state,'planned');
  const best=kit.plan(variants);
  assert.equal(best.state,'planned');
  assert.equal(best.cost,1);
});

test('missing sockets, reused ports and disconnected kits do not create a guessed placement',()=>{
  const odd={...wall,sockets:{right:wall.sockets.right}};
  const p=kit.plan({...two,assets:{wall,odd},roles:{a:[{asset:'wall'}],b:[{asset:'odd'},{asset:'wall',cost:1}]}});
  assert.equal(p.state,'planned');
  assert.equal(p.rejections.missingSocket,1);
  assert.throws(()=>kit.plan({...two,links:[...two.links,...two.links]}),/only once/);
  const all={a:[{asset:'wall'}],b:[{asset:'wall'}],c:[{asset:'wall'}],d:[{asset:'wall'}]};
  const disconnected={...two,roles:all,links:[link('a','right','b','left'),link('b','right','a','left'),link('c','right','d','left')]};
  assert.throws(()=>kit.plan(disconnected),/connected path/);
});

test('real disconnected MCP turns a closed socket kit into an actual prefab draft, without building',{timeout:300000},async()=>{
  const n='socket-kit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'kit.plan'})).content[0].text,/toleranceDeg/);
    const q=await client.call('run',{code:`
      const p=kit.plan(${JSON.stringify(loop)});
      const spec=setLayout.export(p.spec,{anchor:"kit_origin"});
      return [p.state,p.cost,p.joints.filter(j=>j.check==="loop").length,spec.state,spec.spec.parts.length,p.visualConfirmed];`});
    const message=q.content.find(c=>c.type==='text').text;
    assert.equal(!!q.isError,false,message);
    assert.equal(q._meta.requests,0);
    assert.match(message,/=> \["planned",2,1,"ready",4,null\]/);
  } finally {client.close();}
});
