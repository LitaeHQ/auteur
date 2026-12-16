import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/motion_score.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const {motionScore:{fit,place,at}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');
  return o[k];
}})).globals;
const anchor={origin:[0,0,0]};
const roles=[{id:'cart',radiusM:.25},{id:'sign',radiusM:.18}];
const p=(x,y,z,rz=0)=>({pos:[x,y,z],rotDeg:[0,0,rz]});
const score=(rows,[r,s]=roles)=>({
  roles:s?[r,s]:[r],anchor,
  frames:rows.map(([a,b],i)=>({startMs:100*i+1000,endMs:100*i+1010,poses:{[r.id]:a,...(s?{[s.id]:b}:{})}})),
});
const path=(...dx)=>score(dx.map(x=>[p(x,0,1),p(x,1,1)]));
const near=(x,y,eps=1e-5)=>assert.ok(Math.abs(x-y)<eps,x+' differs from '+y);

test('fit shared synchronized keys and reuse a choreographed formation on a rotated and retimed stage',()=>{
  const moving=path(0,.25,.5,.75,1);
  const a=fit(moving);
  assert.equal(a.state,'fitted');
  assert.equal(a.executed,false);
  assert.deepEqual(a.keyRows,[0,4]);
  assert.deepEqual(a.summary.maxErrors,{positionM:0,rotationDeg:0,formationM:0,formationDeg:0});
  assert.equal(a.summary.largestReadMs,10);
  assert.equal(a.summary.largestBracketMs,110);
  const r=place(JSON.parse(JSON.stringify(a.draft)),{anchor:{origin:[10,5,0],headingDeg:90},timeScale:2});
  assert.equal(r.state,'modeled');
  assert.equal(r.durationMs,800);
  assert.equal(r.maxSpeedMps,1.25);
  assert.equal(r.worldClearance,null);
  assert.equal(r.clearance.checks,1);
  assert.equal(r.clearance.minGapM,.57);
  const f=at(r,400);
  assert.deepEqual(f.poses.cart,{pos:[10,5.5,1],rotDeg:[0,0,90]});
  assert.deepEqual(f.poses.sign,{pos:[9,5.5,1],rotDeg:[0,0,90]});
  assert.equal(f.semanticVerdict,null);
  assert.equal(f.visualConfirmed,null);
});

test('read a rotated source frame and recover local alignment in a different stage',()=>{
  const s=score([0,1].map(x=>[p(10,20+x,2,100),p(9,20+x,2,100)]));
  s.anchor={origin:[10,20,2],headingDeg:90};
  const r=fit(s);
  assert.deepEqual(r.draft.keys[1].values,[[1,0,0,0,0,10],[1,1,0,0,0,10]]);
  const t=place(r.draft,{anchor:{origin:[-4,-3,1],headingDeg:-90}});
  assert.deepEqual(at(t,t.durationMs).poses.sign,{pos:[-3,-4,1],rotDeg:[0,0,-80]});
});

test('global minimum retains only genuine bends, authored holds and mandatory pins',()=>{
  const s=path(0,.5,1,1,1,.5,0);
  assert.deepEqual(fit(s).keyRows,[0,2,4,6]);
  s.pins=[3];
  assert.deepEqual(fit(s).keyRows,[0,2,3,4,6]);
  s.maxKeys=4;
  const r=fit(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.summary.minKeys,5);
  assert.equal(r.detail.reason,'key-budget');
  assert.equal(r.draft,undefined);
});

test('small opposite root errors can violate pair spacing and require another shared key',()=>{
  const s=score([[p(0,0,1),p(0,1,1)],[p(.5,.05,1),p(.5,.95,1)],[p(1,0,1),p(1,1,1)]]);
  assert.deepEqual(fit(s).keyRows,[0,1,2]);
  s.limits={positionM:.06,formationM:.105};
  const r=fit(s);
  assert.deepEqual(r.keyRows,[0,2]);
  assert.deepEqual(r.summary.maxErrors,{positionM:.05,rotationDeg:0,formationM:.1,formationDeg:0});
});

test('formation angle can fail while independent orientations match their own tolerances',()=>{
  const s=score([[p(0,0,1,0),p(0,1,1,0)],[p(.5,0,1,4),p(.5,1,1,-4)],[p(1,0,1,0),p(1,1,1,0)]]);
  assert.deepEqual(fit(s).keyRows,[0,1,2]);
  s.limits={formationDeg:8.1};
  const r=fit(s);
  assert.deepEqual(r.keyRows,[0,2]);
  near(r.summary.maxErrors.formationDeg,8);
});

test('non-planar orientation follows an exact rigid source-to-target transform',()=>{
  const s=score([[{pos:[0,0,0],rotDeg:[90,22,17]},p(1,0,0)],[{pos:[0,0,0],rotDeg:[90,22,17]},p(1,0,0)]]);
  s.anchor={origin:[0,0,0],headingDeg:48};
  const t=place(fit(s).draft,{anchor:{origin:[0,0,0],headingDeg:-15}});
  const a=axesFromRotation(at(t,50).poses.cart.rotDeg), b=axesFromRotation([90,22,17-48-15]);
  for(const key of ['right','forward','up']) for(let i=0;i<3;i++) near(a[key][i],b[key][i]);
});

test('avoid interpolating the long way across 180°, while preserving an observed full winding',()=>{
  const wrap=score([[p(0,0,0,170),p(0,1,0)],[p(0,0,0,-170),p(0,1,0)]]);
  const r=place(fit(wrap).draft,{anchor});
  near(Math.abs(at(r,50).poses.cart.rotDeg[2]),180);
  const full=score([0,60,120,180,-120,-60,0].map(z=>[p(0,0,0,z),p(0,1,0)]));
  const f=fit(full);
  assert.equal(f.summary.keys,4);
  const s=place(f.draft,{anchor});
  near(at(s,100).poses.cart.rotDeg[2],60);
  near(at(s,200).poses.cart.rotDeg[2],120);
  near(Math.abs(at(s,300).poses.cart.rotDeg[2]),180);
  near(at(s,400).poses.cart.rotDeg[2],-120);
  near(at(s,500).poses.cart.rotDeg[2],-60);
});

test('wide brackets, gaps, disappearing roles and half-turn ambiguity do not produce portable drafts',()=>{
  for(const [mutate,issue] of [
    [s=>delete s.frames[1].poses.sign,'missing-pose'],
    [s=>{s.frames[1].endMs+=88;},'wide-read-bracket'],
    [s=>{s.frames[1].startMs+=500;s.frames[1].endMs+=500;s.frames.pop();},'wide-sample-gap'],
    [s=>{s.frames[1].poses.cart.rotDeg[2]=180;},'ambiguous-half-turn'],
  ]){
    const s=path(0,.5,1);mutate(s);
    const r=fit(s);
    assert.equal(r.state,'inconclusive',issue);
    assert.equal(r.detail.reason,issue);
    assert.equal(r.detail.index,1);
    assert.equal(r.draft,undefined);
  }
});

test('test entire model-linear paths: the underlying read endpoints can both look clear',()=>{
  const t=fit(path(-1,1));
  assert.equal(place(t.draft,{anchor}).state,'modeled');
  const more={id:'fixedDesk',space:'world',pos:[0,0,1],radiusM:.25};
  const r=place(t.draft,{anchor,keepOut:[more]});
  assert.deepEqual(r.firstConflict,{kind:'keep-out',leg:0,atMs:50,role:'cart',other:'fixedDesk',clearanceM:-.5});
  assert.equal(r.state,'blocked');
  assert.deepEqual(at(r,50).poses.cart.pos,[0,0,1]);
  assert.equal(place(t.draft,{anchor:{origin:[4,0,0]},keepOut:[more]}).state,'modeled');
  const withLocal=place(t.draft,{anchor:{origin:[4,0,0]},keepOut:[{...more,space:'stage'}]});
  assert.equal(withLocal.state,'blocked');
});

test('simultaneous path crossing is detected even if both endpoints satisfy pair clearance',()=>{
  const t=fit(score([[p(-1,0,1),p(1,0,1)],[p(1,0,1),p(-1,0,1)]]));
  const r=place(t.draft,{anchor});
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.firstConflict,{kind:'role-overlap',leg:0,atMs:50,role:'cart',other:'sign',clearanceM:-.43});
});

test('retime to meet modeled static and angular speed constraints without pretending acceleration is bounded',()=>{
  const t=fit(score([[p(0,0,1,0),p(0,1,1)],[p(.3,0,1,30),p(.3,1,1)]]));
  const limits={anchor,maxSpeedMps:2,maxTurnDegPerS:200};
  const r=place(t.draft,limits);
  assert.equal(r.firstConflict.kind,'speed');
  assert.equal(r.maxTurnDegPerS,300);
  const q=place(t.draft,{...limits,maxSpeedMps:4});
  assert.equal(q.firstConflict.kind,'turn-speed');
  const fixed=place(t.draft,{...limits,timeScale:2});
  assert.equal(fixed.state,'modeled');
  assert.equal(fixed.maxSpeedMps,1.5);
  assert.equal(fixed.maxTurnDegPerS,150);
});

test('public draft precision belongs to the modeled fit and the published endpoint is scrub-able',()=>{
  const s=path(.0004,.5004,1.0004);
  s.frames[1].startMs+=.283;s.frames[1].endMs+=.283;
  s.frames[2].startMs+=.293;s.frames[2].endMs+=.293;
  const r=fit(s);
  assert.equal(r.state,'fitted');
  assert.ok(r.summary.maxErrors.positionM>.0003);
  assert.equal(r.draft.keys.at(-1).atMs,200.293);
  for(const k of r.draft.keys) for(const v of k.values) assert.ok(v.every(n=>n===+n.toFixed(3)));
  const t=place(r.draft,{anchor,timeScale:1.75});
  assert.deepEqual(at(t,t.durationMs).poses.cart.pos,[1,0,1]);
});

test('a formation tolerance tighter than portable key precision does not get widened',()=>{
  const s=score([
    [p(.00049,.00049,.00049),p(.99951,1.99951,2.99951)],
    [p(.00049,.00049,.00049),p(.99951,1.99951,2.99951)],
  ]);
  s.limits={formationM:.001};
  const r=fit(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.detail.reason,'no-representable-keys');
  assert.equal(r.draft,undefined);
});

test('forged receipts, malformed values and accessors do not trigger modeled outputs or escape to callbacks',()=>{
  assert.throws(()=>at({state:'modeled'},0),/original placement/);
  const s=path(0,1);
  let reads=0;
  Object.defineProperty(s.frames[1],'poses',{get(){reads++;throw Error('not called')}});
  assert.throws(()=>fit(s),/plain value/);
  assert.equal(reads,0);
  const o=path(0,1);
  assert.throws(()=>fit({...o,pins:[0,0]}),/unique input row/);
  const x=fit(o);
  assert.throws(()=>place({...x.draft,format:'not-a-score'},{anchor}),/motion-score\/1/);
  const rotated=structuredClone(x.draft);
  rotated.keys[1].values[0][5]=179;
  assert.throws(()=>place(rotated,{anchor}),/intermediate keys/);
});

test('real disconnected MCP: recover a new three-role performance, move it past an old obstacle, and scrub exact roles',async()=>{
  const name='auteur-motion-score-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?motion-score');
  async function run(code) {
    const r=await call('run',{code});
    const text=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    const help=await call('help',{goal:'motionScore.fit'});
    assert.match(help.content[0].text,/smallest shared set/);
    const result=await run(`
      const roles=["trolley","pottedPlant","sandwichBoard"].map(id=>({id,radiusM:.15}));
      const frames=[0,.25,.5,.5,.25,0].map((x,i)=>({startMs:9000+i*100,endMs:9010+i*100,
        poses:Object.fromEntries(roles.map(({id},j)=>[id,{pos:[x,j,1],rotDeg:[0,0,0]}]))}));
      const fit=motionScore.fit({roles,frames,anchor:{origin:[0,0,0]},pins:[3]});
      const keepOut=[{id:"oldPillar",space:"world",pos:[.25,1,1],radiusM:.1}];
      const old=motionScore.place(fit.draft,{anchor:{origin:[0,0,0]},keepOut});
      return {fit,old};`);
    assert.deepEqual(result.fit.keyRows,[0,2,3,5]);
    assert.equal(result.old.firstConflict.other,'oldPillar');
    const transfer=await run(`
      const draft=${JSON.stringify(result.fit.draft)};
      const target=motionScore.place(draft,{anchor:{origin:[5,9,0],headingDeg:90},timeScale:2});
      const roles=draft.roles.map(o=>o.id);
      const boxes=Object.fromEntries(roles.map(id=>[id,{min:[-.12,-.12,-.12],max:[.12,.12,.12]}]));
      const poses=[0,500,999].map(t=>motionScore.at(target,t).poses);
      const edit=coverage.edit({boxes,duration:1,views:[{pos:[4,3,2],target:[4,9,1],fov:48}],
        beats:[{at:0,roles,poses}]});
      return [target,motionScore.at(target,500),edit.state];`);
    assert.equal(transfer[0].state,'modeled');
    assert.equal(transfer[0].durationMs,1000);
    assert.deepEqual(transfer[1].poses.trolley.pos,[5,9.5,1]);
    assert.deepEqual(transfer[1].poses.sandwichBoard.pos,[3,9.5,1]);
    assert.equal(transfer[1].visualConfirmed,null);
    assert.equal(transfer[2],'planned');

    const dense=await run(`
      const roles=["a","b","c","d"].map(id=>({id,radiusM:.05}));
      const frames=Array.from({length:12},(_,i)=>({startMs:i*100,endMs:i*100+10,
        poses:Object.fromEntries(roles.map(({id},j)=>[id,{pos:[-11.234+i,j+11.222,1.111],rotDeg:[1.111,2.222,i*10.099]}]))}));
      return motionScore.fit({roles,frames,pins:[1,2,3,4,5,6,7,8,9,10],anchor:{origin:[0,0,0]}});
    `);
    assert.equal(dense.draft.keys.length,12);
    assert.equal(dense.draft.keys[11].values[3].length,6);
  } finally { close(); }
});
