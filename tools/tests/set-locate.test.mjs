import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/set_locate.mjs';
import {install as setLayoutInstall} from '../../mcp/lang/modules/set_layout.mjs';
import {hex,modelKey} from '../../mcp/natives.mjs';

const context={GtaError:Error};
const {setLocate:l}=install(context).globals;
const {setLayout:s}=setLayoutInstall(context).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const box={min:[-.09,-.08,-.03],max:[.11,.1,.4]};
const checkBox={min:[-.11,-.16,-.02],max:[.15,.12,.52]};
const layout=()=>({
  anchors:{deck:{pos:[10,20,3],yawDeg:18},trim:{from:'deck',offset:[.14,.2,0],yawDeg:25}},
  assets:{
    stock:{model:'ceramic_panel',source:'model',box},
    seal:{model:'bronze_seal',source:'model',box:checkBox},
    borrowed:{model:'other',source:'estimate',box},
  },
  props:{
    west:{asset:'stock',anchor:'deck',offset:[0,0,0],yawDeg:5},
    east:{asset:'stock',anchor:'deck',offset:[2.1,0,0],yawDeg:38},
    north:{asset:'stock',anchor:'deck',offset:[.25,1.35,.2],yawDeg:-24},
    seal:{asset:'seal',anchor:'deck',offset:[2.57,1.7,.3],yawDeg:13,scale:1.13},
    spare:{asset:'borrowed',anchor:'trim',offset:[-1.1,1.1,0],yawDeg:22},
  },
});
const brief=()=>({anchor:'deck',fit:['west','east','north'],witness:['seal']});
function packet(source,{id='fixture',turn=71,at=[30,-15,5],noise={},include=['west','east','north','seal'],mirror=false}={}){
  const p=s.plan(source), anchor=p.anchors.deck.pos, co=Math.cos(turn*Math.PI/180), si=Math.sin(turn*Math.PI/180);
  return include.map((name,i)=>{
    const role=p.marks[name], [X,Y,Z]=role.pos.map((v,k)=>v-anchor[k]), x=mirror?-X:X;
    const pos=[at[0]+co*x-si*Y,at[1]+si*x+co*Y,at[2]+Z];
    return {id:id+'-'+name,model:i%2?hex(modelKey(role.model)):role.model.toUpperCase(),
      box:source.assets[role.asset].box,pos:pos.map((v,k)=>v+(noise[name]?.[k]??0)),
      yawDeg:role.headingDeg+turn,scale:role.scale};
  });
}
const sample=(rows)=>({sample:'capture-A',rows});

test('locate repeated stock among unrelated rows without guessing from the first or nearest model',()=>{
  const a=layout(), b=brief(), rows=packet(a);
  const decoys=packet(a,{id:'decoy',at:[-3,8,2],include:['west','north']});
  const p=l.plan(a,b,sample([decoys[0],...rows.slice().reverse(),decoys[1]]));
  assert.equal(p.state,'matched',JSON.stringify(p));
  for(const [i,v] of [30,-15,5].entries())approx(p.match.at[i],v);
  approx(p.match.yawDeg,89);
  approx(p.match.turnDeg,71);
  for(const id of b.fit)assert.equal(p.match.fit[id].row,'fixture-'+id);
  assert.equal(p.match.witness.seal.row,'fixture-seal');
  assert.equal(p.scope.rows,6);
  assert.equal(p.stats.searchComplete,true);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.worldClearance,null);
});

test('two full repeated motifs block selection even when one has a worse but permissible residual',()=>{
  const a=layout(),b=brief(),one=packet(a,{id:'one'}),two=packet(a,{id:'two',at:[18,15,6],turn:-47,noise:{north:[.016,-.014,.01]}});
  const p=l.plan(a,b,sample([...two,...one]));
  assert.equal(p.state,'ambiguous',JSON.stringify(p));
  assert.equal(p.match,null);
  assert.ok(p.examples.some(r=>r.fit.west.row==='one-west'));
  assert.ok(p.examples.some(r=>r.fit.west.row==='two-west'));
  assert.equal(l.rebase(a,b,sample([...two,...one])).spec,null);
});

test('a fitting-only decoy does not pass, and a witness changes acceptance rather than the fitted transform',()=>{
  const a=layout(),b=brief(),one=packet(a,{id:'one'}),decoy=packet(a,{id:'decoy',at:[17,15,6],turn:-47,include:b.fit});
  const o=l.plan(a,b,sample(one));
  const q=l.plan(a,b,sample([...one,...decoy]));
  assert.equal(q.state,'matched');
  assert.deepEqual(q.match.at,o.match.at);
  approx(q.match.turnDeg,o.match.turnDeg);
  assert.ok(q.stats.witnessRejected>=1);
  const moved=packet(a,{id:'move',noise:{seal:[.035,0,.02]}});
  const p=l.plan(a,b,sample(moved));
  assert.equal(p.state,'matched');
  assert.deepEqual(p.match.at,o.match.at);
  approx(p.match.turnDeg,o.match.turnDeg);
  assert.ok(p.match.witness.seal.posM>.039);
  const wrong=packet(a,{id:'wrong',noise:{seal:[.15,0,0]}});
  assert.equal(l.plan(a,b,sample(wrong)).state,'notLocated');
});

test('two possible witness rows cannot be resolved by picking the closer one',()=>{
  const a=layout(), rows=packet(a);
  const copy={...rows.at(-1),id:'sealOther',pos:rows.at(-1).pos.map((x,k)=>x+(k===1?.01:0))};
  const p=l.plan(a,brief(),sample([...rows,copy]));
  assert.equal(p.state,'ambiguous');
  assert.equal(p.match,null);
  assert.deepEqual(new Set(p.examples.map(r=>r.witness.seal.row)),new Set(['fixture-seal','sealOther']));
});

test('a bounded search refuses uniqueness with one tentative match and unexplored correspondence',()=>{
  const a=layout(), b=brief(), rows=[
    ...packet(a,{id:'aa'}),...packet(a,{id:'zz',at:[70,70,2],include:b.fit}),
  ];
  const all=l.plan(a,b,sample(rows));
  assert.equal(all.state,'matched');
  const stops=Array.from({length:all.stats.work-1},(_,i)=>l.plan(a,{...b,limits:{maxWork:i+1}},sample(rows)));
  const one=stops.find(p=>p.state==='inconclusive'&&p.candidateCount===1);
  assert.ok(one,JSON.stringify(stops.map(x=>[x.state,x.candidateCount])));
  assert.equal(one.match,null);
  assert.equal(one.stats.searchComplete,false);
});

test('a reflected placement, incompatible model-local bounds or wrong declared scale cannot pass',()=>{
  const a=layout(),b=brief();
  assert.equal(l.plan(a,b,sample(packet(a,{mirror:true}))).state,'notLocated');
  const pack=packet(a);
  const snap=structuredClone(pack),bad=snap.at(-1);
  bad.box.min[1]-=.04;
  assert.equal(l.plan(a,b,sample(snap)).reason,'missingStock');
  const resized=structuredClone(pack);resized.at(-1).scale=1.2;
  assert.equal(l.plan(a,b,sample(resized)).reason,'missingStock');
});

test('a square proxy does not silently imply rotational symmetry',()=>{
  const a=layout(),b=brief(),rows=packet(a);
  rows.at(-1).yawDeg+=180;
  assert.equal(l.plan(a,b,sample(rows)).state,'notLocated');
  const p=l.plan(a,{...b,yawPeriodDeg:{seal:180}},sample(rows));
  assert.equal(p.state,'matched');
  approx(p.match.witness.seal.yawDeg,0);
  assert.throws(()=>l.plan(a,{...b,yawPeriodDeg:{seal:60}},sample(rows)),/yaw period/);
});

test('guards reject collinear fitting roles, nearby held-out roles, aliased IDs and getters',()=>{
  const a=layout(),b=brief(),rows=packet(a);
  a.props.north.offset=[3.5,0,.2];
  assert.equal(l.plan(a,b,sample(rows)).reason,'weakFitGeometry');
  const near=layout();near.props.seal.offset=[2.19,0,1.2];
  assert.equal(l.plan(near,b,sample(rows)).reason,'nonIndependentWitness');
  const alias={...rows[0],id:rows[0].id.toUpperCase()};
  assert.throws(()=>l.plan(layout(),b,sample([...rows,alias])),/row IDs must be unique/);
  const getter={...rows[0]};let accessed=false;
  Object.defineProperty(getter,'pos',{enumerable:true,get(){accessed=true;return rows[0].pos;}});
  assert.throws(()=>l.plan(layout(),b,sample([getter,...rows.slice(1)])),/not getters/);
  assert.equal(accessed,false);
});

test('rebase moves unselected draft marks too, and explicitly rechecks fixed destination geometry',()=>{
  const a=layout(),b=brief(),rows=packet(a);
  a.keepOut={old:{pos:[200,200,10],box:{min:[0,0,0],max:[1,1,1]}}};
  assert.throws(()=>l.rebase(a,b,sample(rows)),/world keepOuts explicitly/);
  const moved=l.rebase(a,b,sample(rows),{worldKeepOut:{}});
  assert.equal(moved.state,'drafted');
  const fit=s.plan(moved.spec);
  for(const row of rows)for(const [i,coord] of row.pos.entries())approx(fit.marks[row.id.slice(8)].pos[i],coord);
  assert.notDeepEqual(fit.marks.spare.pos,s.plan(a).marks.spare.pos);
  const p=l.rebase(a,b,sample(rows),{worldKeepOut:{new:{pos:rows[0].pos,box:{min:[-.07,-.07,0],max:[.07,.07,.5]}}}});
  assert.equal(p.reason,'destinationGeometry');
  assert.equal(p.spec,null);
  assert.ok(p.conflicts.some(x=>x.prop==='west'&&x.keepOut==='new'));
});

test('an independent exhaustive fit oracle agrees near thresholds for mixed duplicate positions',()=>{
  const a=layout(), b=brief(), P=s.plan(a), tol=.06, anchor=P.anchors.deck.pos;
  const src=b.fit.map(k=>P.marks[k].pos.map((v,i)=>v-anchor[i]));
  const avg=points=>[0,1,2].map(k=>points.reduce((s,p)=>s+p[k],0)/points.length);
  const sub=(x,y)=>x.map((v,i)=>v-y[i]);
  const norm=x=>Math.hypot(...x);
  function oracle(rows){
    let n=0;
    const training=rows.filter(q=>q.id.endsWith('west')||q.id.endsWith('east')||q.id.endsWith('north'));
    const held=rows.filter(q=>q.id.endsWith('seal'));
    for(const A of training)for(const B of training)for(const C of training){
      if(new Set([A,B,C]).size!==3)continue;
      const to=[A,B,C], m=avg(src), M=avg(to.map(x=>x.pos));
      let dot=0,cross=0;
      for(const [i,p] of src.entries()){
        const [u,v]=sub(p,m),[x,y]=sub(to[i].pos,M);
        dot+=u*x+v*y;cross+=u*y-v*x;
      }
      const theta=Math.atan2(cross,dot), co=Math.cos(theta),si=Math.sin(theta);
      const transform=p=>{const [x,y,z]=sub(p,m);return [M[0]+co*x-si*y,M[1]+si*x+co*y,M[2]+z];};
      const good=(p,q,heading,limit)=>norm(sub(transform(p),q.pos))<=limit+1e-10&&
        Math.abs(((q.yawDeg-heading-theta*180/Math.PI+540)%360)-180)<=5+1e-10;
      if(src.every((p,i)=>good(p,to[i],P.marks[b.fit[i]].headingDeg,tol))){
        const seal=P.marks.seal, q=sub(seal.pos,anchor);
        n+=held.filter(h=>good(q,h,seal.headingDeg,.09)).length;
      }
    }
    return n;
  }
  for(const f of [.021,.036,.053,.077,.102]){
    const rows=[
      ...packet(a,{id:'A',noise:{west:[f,0,f*.4],east:[-f*.6,f*.3,-f*.4],north:[-f*.35,-f*.7,f*.4]}}),
      ...packet(a,{id:'B',noise:{north:[f*.8,0,0],west:[-.22,0,0]},at:[30.02,-15.025,5]}),
    ];
    const expect=oracle(rows), p=l.plan(a,b,sample(rows));
    assert.equal(p.state,expect>1?'ambiguous':expect===1?'matched':'notLocated',JSON.stringify({f,expect,p}));
  }
});

test('real disconnected MCP discovers correspondences, rebases a draft, and refuses a second complete copy',{timeout:45_000},async()=>{
  const id='auteur-set-locate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const a=layout(),b=brief(), q=sample(packet(a)), q2=sample([...q.rows,...packet(a,{id:'other',at:[82,9,10]})]);
    const r=await call('run',{code:'const s='+JSON.stringify(a)+',b='+JSON.stringify(b)+',q='+JSON.stringify(q)+',q2='+JSON.stringify(q2)+';'+
      'const m=setLocate.plan(s,b,q);const p=setLocate.rebase(s,b,q);const n=setLocate.plan(s,b,q2);'+
      'return {mode:m.state,draft:p.state,source:m.match.fit.west.row,anchor:setLayout.plan(p.spec).anchors.deck.pos,'+
      'repeat:n.state,selected:n.match,visual:m.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'matched',draft:'drafted',source:'fixture-west',anchor:[30,-15,5],repeat:'ambiguous',selected:null,visual:null});
  }finally{close();}
});
