import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/prop_sync.mjs';

const P=install({GtaError:Error}).globals.propSync;
const crossing=()=>Function('propSync',api[0].example.replace('return p','return {tracks}'))(P);
const prism=(x,y,z)=>({min:[-x,-y,-z],max:[x,y,z]});
const little=prism(.2,.2,.2);

test('rejects middle-of-segment simultaneous crossing even when both sets of endpoints clear',()=>{
  const s=crossing(), p=P.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.durationS,8);
  assert.equal(p.fastestProved,true);
  assert.deepEqual(p.starts,{red:0,gold:2});
  assert.equal(p.search.translationIntervals,8);
  assert.equal(p.search.firstWitnesses.length,3);
  const witness=p.search.firstWitnesses[0];
  assert.equal(witness.kind,'translation-band');
  assert.ok(Math.abs(witness.clearanceBandS[0]-2.17)<2e-8);
  assert.ok(Math.abs(witness.clearanceBandS[1]-3.83)<2e-8);
  assert.equal(P.at(p,1).phases.gold,'waiting');
  assert.equal(P.at(p,6).phases.red,'parked');
  assert.deepEqual(P.at(p,5).boxes.gold.pos,[0,0,1]);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.worldClearance,null);
  assert.throws(()=>P.at({...p},1),/original/);
});

test('allows simultaneous paths with real modeled vertical separation and rejects missed deadlines',()=>{
  const s=crossing();
  s.tracks.gold.keys.forEach(k=>k.pos[2]=3);
  const p=P.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.starts.gold,0);
  assert.equal(p.durationS,6);
  assert.deepEqual(P.at(p,3).boxes.gold.pos,[0,0,3]);
  const limited=P.plan({...s,deadlineS:5});
  assert.equal(limited.state,'blocked');
  assert.equal(limited.blocked.reason,'deadline');
});

test('detects an earlier track whose parked endpoint blocks a later track',()=>{
  const s={tracks:{
    crate:{box:little,starts:[0],keys:[{at:0,pos:[-2,0,0]},{at:2,pos:[0,0,0]}]},
    dolly:{box:little,starts:[3],keys:[{at:0,pos:[0,-2,0]},{at:4,pos:[0,2,0]}]},
  }};
  const r=P.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.blocked.reason,'no-compatible-starts');
  const w=r.search.firstWitnesses[0];
  assert.ok(w.clearanceBandS[0]>4);
  assert.ok(w.clearanceBandS[1]<6);
  s.tracks.crate.keys[1].pos=[0,0,1];
  assert.equal(P.plan(s).state,'planned');
});

test('midway pitching board hits an overhead static box although both stations avoid it',()=>{
  const s={
    tracks:{
      boom:{box:{min:[-.05,0,-.05],max:[.05,1.8,.05]},
        keys:[{at:0,pos:[0,0,1]},{at:2,pos:[0,0,1],rotDeg:[90,0,0]}]},
      idleBy:{box:little,keys:[{at:0,pos:[8,2,0]},{at:1,pos:[9,2,0]}]},
    },
    obstacles:{crossbar:{box:prism(.06,.06,.06),pos:[0,1.05,2.05]}},
  };
  const n=P.plan(s);
  assert.equal(n.state,'blocked');
  assert.equal(n.blocked.reason,'fixed-obstacle');
  const w=n.search.firstWitnesses[0];
  assert.deepEqual(w.roles,['boom','crossbar']);
  assert.deepEqual([w.atS,w.untilS],[1,1]);
  assert.equal(w.kind,'rotating-pose');
});

test('adaptive turn enclosure proves real clearance; exhausted subdivisions stay unresolved',()=>{
  const s={
    tracks:{
      boom:{box:{min:[0,-.05,-.05],max:[1.8,.05,.05]},
        keys:[{at:0,pos:[0,0,1]},{at:2,pos:[0,0,1],rotDeg:[0,0,90]}]},
      pebble:{box:little,keys:[{at:0,pos:[5,5,0]},{at:1,pos:[6,5,0]}]},
    },
    obstacles:{wallStop:{box:prism(.05,.05,.1),pos:[-.25,-.25,1]}},
  };
  const full=P.plan(s);
  assert.equal(full.state,'planned');
  assert.equal(full.fastestProved,true);
  assert.ok(full.search.rotationSplits>1);
  assert.deepEqual(P.at(full,1).boxes.boom.rotDeg,[0,0,45]);
  const small=P.plan({...s,rotationBudget:1});
  assert.equal(small.state,'unresolved');
  assert.equal(small.blocked.reason,'rotation-proof');
  assert.equal(small.search.rotationSplits,1);
  assert.ok(small.search.firstWitnesses.some(w=>w.kind==='rotation-budget'));
});

test('a proved slower start remains usable without ruling out an unknown faster start',()=>{
  const s={
    tracks:{
      boom:{box:{min:[0,-.05,-.05],max:[1.8,.05,.05]},
        keys:[{at:0,pos:[0,0,1]},{at:2,pos:[0,0,1],rotDeg:[0,0,90]}]},
      parcel:{box:prism(.04,.04,.05),starts:[0,3],keys:[
        {at:0,pos:[-4,-4,1]},{at:.4,pos:[-.15,-.15,1]},
        {at:1.6,pos:[-.15,-.15,1]},{at:2,pos:[-4,-4,1]},
      ]},
    },
  };
  const full=P.plan(s);
  assert.equal(full.state,'planned');
  assert.equal(full.starts.parcel,0);
  assert.ok(full.search.rotationSplits>1);
  const low=P.plan({...s,rotationBudget:1});
  assert.equal(low.state,'planned');
  assert.equal(low.starts.parcel,3);
  assert.equal(low.fastestProved,false);
  assert.ok(low.search.optimisticSchedules>0);
});

test('wraps independently authored yaw through the shortest arc and fails closed on malformed tracks',()=>{
  const s=crossing();
  s.tracks.gold.keys.forEach(k=>k.pos[2]=3);
  s.tracks.gold.keys[0].rotDeg=[0,0,170];
  s.tracks.gold.keys[1].rotDeg=[0,0,-170];
  const p=P.plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(P.at(p,3).boxes.gold.rotDeg,[0,0,-180]);
  for(const x of [
    {...s,obstacles:{red:{box:little,pos:[0,0,0]}}},
    {...s,deadlineS:60},
    {...s,tracks:{...s.tracks,red:{...s.tracks.red,starts:[0,0]}}},
    {...s,tracks:{...s.tracks,red:{...s.tracks.red,keys:[s.tracks.red.keys[0],{at:1,pos:s.tracks.red.keys[0].pos}]}}},
  ]) assert.throws(()=>P.plan(x),/prop sync:/);
});

test('normal disconnected MCP imports an authored stage score and makes a synchronized proxy sheet',{timeout:300000},async()=>{
  const name='auteur-prop-sync-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'propSync.plan'})).content[0].text,/propSync\.plan/);
    const r=await call('run',{code:`
      const pack=(origin,headingDeg)=>stage.motionPlan({origin,headingDeg,
        props:{part:{model:"platform_example",offset:[0,0,0],radiusM:1}},
        beats:[{moveS:3,holdS:1,poses:{part:{offset:[4,0,0]}}}]});
      const a=pack([-2,0,1],0), b=pack([0,-2,1],90);
      if(!a.ok||!b.ok) return {a,b};
      const read=s=>({box:{min:[-.4,-.4,-.3],max:[.4,.4,.3]},
        keys:s.tracks.part.map(({at,pos,rot})=>({at,pos,rotDeg:rot}))});
      const p=propSync.plan({tracks:{first:{...read(a),starts:[0]},second:{...read(b),starts:[0,.5,1.5]}}});
      if(p.state!=='planned') return p;
      const boxes=propSync.at(p,0).boxes;
      const frames=[0,1.5,3,p.durationS].map(atS=>({atS,
        poses:Object.fromEntries(Object.entries(propSync.at(p,atS).boxes).map(([id,k])=>[id,{pos:k.pos,rotDeg:k.rotDeg}]))}));
      const sheet=playblast.sheet({boxes,frames,view:{pos:[0,-11,8],target:[0,0,1],fov:48},width:160,height:90});
      return {state:p.state,second:p.starts.second,frames:sheet.frames.length,picture:sheet.image,visual:sheet.visualConfirmed};
    `});
    const text=r.content.find(x=>x.type==='text')?.text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1,text);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(o,{state:'planned',second:1.5,frames:4,picture:1,visual:null});
  } finally { close(); }
});
