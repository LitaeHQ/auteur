import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/festoon.mjs';
import {install as setInstall} from '../../mcp/lang/modules/set_layout.mjs';

const setLayout=setInstall({GtaError:Error}).globals.setLayout;
const f=install({GtaError:Error,globals:{setLayout}}).globals.festoon;
const example=()=>({anchors:{arch:[0,0,4],tower:[8,2,4.5]},assets:{lantern:{model:'lantern_model',source:'model',
  box:{min:[-.18,-.18,-.34],max:[.18,.18,.04]},socket:[.11,-.06,.04]}},spans:[{id:'market',from:'arch',to:'tower',slackM:.45,
  hang:{counts:[5,4],pattern:[{asset:'lantern',dropM:.18,yaw:'across',yawOffsetDeg:15}]}}],floorZ:0});
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const add=(a,b)=>a.map((x,k)=>x+b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const norm=a=>Math.hypot(...a);
const same=(a,b,tol)=>a.forEach((v,k)=>close(v,b[k],tol));
const d=Math.PI/180;

test('non-level authored cable integrates to its requested length and redistributes marks by arc, not horizontal distance',()=>{
  const s=example(),p=f.plan(s);assert.equal(p.state,'planned');
  const r=p.spans[0], L=r.lengthM;
  close(L,Math.hypot(8,2,.5)+.45);
  const first=f.sample(p,'market',[0,r.lowArcM,L]).samples;
  assert.deepEqual(first[0].pos,s.anchors.arch);assert.deepEqual(first[2].pos,s.anchors.tower);
  same(first[1].pos,r.lowPoint);close(first[1].tangent[2],0);
  assert.ok(r.lowPoint[2]<3.1 && r.lowArcM<L/2);
  let dist=0,prev=first[0].pos;
  for(let i=1;i<=800;i++) {
    const next=f.sample(p,'market',[L*i/800]).samples[0].pos;dist+=norm(sub(next,prev));prev=next;
  }
  close(dist,L,5e-6);
  const marks=Object.values(p.marks); assert.equal(marks.length,5);
  const diffs=[];
  for (const [i,m] of marks.entries()) {
    const y=m.yawDeg*d,[x0,y0,z0]=s.assets.lantern.socket;
    same(m.socket,add(m.pos,[x0*Math.cos(y)-y0*Math.sin(y),x0*Math.sin(y)+y0*Math.cos(y),z0]));
    same(m.socket,add(m.cablePoint,[0,0,-.18]));
    same(m.cablePoint,f.sample(p,'market',[m.arcM]).samples[0].pos);
    if(i) {close(m.arcM-marks[i-1].arcM,r.spacingM);diffs.push(norm(sub(m.cablePoint,marks[i-1].cablePoint).slice(0,2)));}
  }
  assert.ok(Math.max(...diffs)-Math.min(...diffs)>.025);
  const checked=setLayout.plan(p.spec);
  assert.equal(checked.state,'planned');same(checked.marks['market-2'].pos,marks[1].pos);
  assert.equal(setLayout.export(p.spec,{anchor:'festoonOrigin'}).state,'ready');
  assert.equal(p.loadVerdict,null);assert.equal(p.worldClearance,null);assert.equal(p.executed,false);
});

test('continuous minimum and rotated narrow keep-out reject between ordinary cable proxy vertices',()=>{
  const s=example(),p=f.plan(s),L=p.spans[0].lengthM,where=L*.413;
  const pos=f.sample(p,'market',[where]).samples[0].pos;
  const r=f.plan({...s,keepOut:{needle:{pos,yawDeg:38,box:{min:[-.013,-.012,-.018],max:[.013,.012,.018]}}}});
  assert.equal(r.state,'blocked');assert.equal(r.spec,null);
  const conflict=r.diagnostics.examples[0];assert.equal(conflict.why,'cableKeepOut');
  assert.ok(conflict.arcBandM[0]<where && conflict.arcBandM[1]>where);
  assert.ok([0,1,2,3,4,5,6].every(i=>Math.abs(i*L/6-where)>.2));
  const floored=f.plan({...s,floorZ:3});
  assert.equal(floored.state,'blocked');assert.equal(floored.diagnostics.examples[0].why,'cableFloor');
});

test('spacing and shift can keep a fixture away from a protected podium without modifying the hanging curve',()=>{
  const s=example(),p=f.plan(s),mark=p.marks['market-3'];
  const keepOut={podium:{pos:add(mark.pos,[0,0,-.14]),box:{min:[-.16,-.16,-.09],max:[.16,.16,.09]}}};
  const q=f.plan({...s,keepOut});
  assert.equal(q.state,'planned',JSON.stringify(q.diagnostics));
  assert.ok(q.diagnostics.counts.layout>0);
  assert.notDeepEqual(q.marks['market-3'].pos,mark.pos);
  assert.deepEqual(q.spans[0].lowPoint,p.spans[0].lowPoint);
  assert.equal(setLayout.plan(q.spec).state,'planned');
});

test('global part budget and independent span fits produce one noninterfering authored set',()=>{
  const s=example();s.anchors.rise=[0,5,4.25];s.anchors.end=[8,7.1,4.65];
  s.spans[0].hang.counts=[5,4,3];s.spans.push({...structuredClone(s.spans[0]),id:'balcony',from:'rise',to:'end'});
  const p=f.plan({...s,maxProps:7});
  assert.equal(p.state,'planned',JSON.stringify(p.diagnostics));
  assert.equal(Object.keys(p.marks).length,7);
  assert.equal(p.spans[0].count+p.spans[1].count,7);
  assert.ok(p.diagnostics.counts.partBudget>0);
  assert.equal(setLayout.export(p.spec,{anchor:'festoonOrigin'}).spec.parts.length,7);
  const bad=f.plan({...s,maxProps:5});assert.equal(bad.state,'blocked');assert.equal(bad.spec,null);
});

test('taut span and loose cable proxies are inspectable independently, without a prefab part for an imaginary cable',()=>{
  const s=example();delete s.spans[0].hang; s.spans[0].slackM=0;
  const t=f.plan(s);assert.equal(t.state,'planned');assert.equal(t.spec,null);assert.equal(t.spans[0].taut,true);
  const L=t.spans[0].lengthM; const pos=f.sample(t,'market',[L/2]).samples[0].pos;
  same(pos,[4,1,4.25]);assert.equal(f.proxies(t,'market').maxDeviationBoundM,0);
  const p=f.plan(example()),q=f.proxies(p,'market',{chords:5});
  assert.ok(q.maxDeviationBoundM>0);
  const pts=f.sample(p,'market',Array.from({length:11},(_,i)=>p.spans[0].lengthM*i/10)).samples;
  for(let i=0;i<5;i++) {
    const box=q.boxes['market-c'+(i+1)],a=pts[2*i].pos,b=pts[2*i+2].pos;
    same(box.pos,mul(add(a,b),.5));close(box.max[0]*2,norm(sub(a,b)));
    const pitch=-box.rotDeg[1]*d,yaw=box.rotDeg[2]*d;
    same(mul([Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch)],box.max[0]*2),sub(b,a));
    assert.ok(norm(sub(pts[2*i+1].pos,box.pos))<=q.maxDeviationBoundM+1e-8);
  }
  assert.throws(()=>f.sample(structuredClone(p),'market',[0]),/original/);
  const bad=example();bad.spans[0].hang.counts=7;
  assert.throws(()=>f.plan(bad),/invalid hanging counts/);
});

test('real disconnected MCP stages seven proxies without claiming the cable or props have been built', {timeout:45_000},async()=>{
  const id='auteur-festoon-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'festoon.plan'})).content[0].text.includes(api[0].sig));
    const result=await call('run',{code:'const p=festoon.plan('+JSON.stringify(example())+');'+
      'const two=festoon.proxies(p,"market",{chords:2});'+
      'const e=setLayout.export(p.spec,{anchor:"festoonOrigin"});const posed=setLayout.plan(p.spec).marks;'+
      'const boxes={...two.boxes,...Object.fromEntries(Object.entries(posed).map(([k,m])=>[k,{pos:m.pos,rotDeg:[0,0,m.headingDeg],min:m.box.min,max:m.box.max}]))};'+
      'const b=playblast.sheet({boxes,view:{pos:[4,-8,3],target:[4,1,3.8],fov:48},frames:[{atS:0}],width:256,height:144,attach:false});'+
      'return {state:p.state,export:e.state,parts:e.spec.parts.length,proxy:b.state,raster:b.frames[0].stats.map(a=>a[1]>0),'+
      'load:p.loadVerdict,visual:b.visualConfirmed,world:p.worldClearance};'});
    const t=result.content[0].text;
    assert.ok(!result.isError,t);assert.equal(result._meta.requests,0);
    const q=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(q,{state:'planned',export:'ready',parts:5,proxy:'proxy_rendered',raster:Array(7).fill(true),load:null,visual:null,world:null});
  } finally { close(); }
});
