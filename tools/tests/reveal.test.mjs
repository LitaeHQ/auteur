import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install, checks } from '../../mcp/lang/modules/reveal.mjs';

const {reveal}=install({GtaError:Error}).globals;
const body={min:[-.5,-.5,-.5],max:[.5,.5,.5]}, opaque={...body,opacity:'opaque'};
const pose=x=>({pos:x});
const look={pos:[0,0,1],target:[0,8,1],fov:50};
const camera=(name='wide',v=look,d=2)=>({name,keys:[{at:0,...v},{at:d,...v}]});
const actor=(x=0)=>pose([x,8,1]);
const still=(screen,pos=actor().pos)=>[
  {at:0,poses:{lead:pose(pos),screen:pose(screen)}},{at:2,poses:{lead:pose(pos),screen:pose(screen)}},
];
const input={subject:'lead',boxes:{lead:body,screen:opaque},
  cameras:[camera()],keys:[
    {at:0,poses:{lead:actor(),screen:pose([0,4,1])}},
    {at:1,poses:{lead:actor(),screen:pose([0,4,1])}},
    {at:2,poses:{lead:actor(.5),screen:pose([3,4,1])}},
  ],
  beats:[{from:0,to:.7,minCovered:.9},{from:1.75,to:2,maxCovered:.1}],
};
const limits=r=>{
  assert.equal(r.source,'supplied');assert.equal(r.executed,false);assert.equal(r.visibility,null);
  assert.equal(r.worldClearance,null);assert.equal(r.semanticVerdict,null);
};
const frame=(spec,t=1)=>reveal.frame(reveal.plan(spec),0,t);

test('conceal and reveal while a moving subject stays in frame; choose the connected requested camera',()=>{
  const wrong=camera('offscreen',{...look,target:[30,8,1]});
  const p=reveal.plan({...input,cameras:[wrong,...input.cameras]});
  limits(p);
  assert.equal(p.picked,1);
  assert.equal(p.state,'planned');
  assert.equal(p.candidates[0].state,'contradicted');
  assert.equal(p.candidates[0].beats[0].firstIssue.reason,'subject-not-kept-in-frame');
  assert.deepEqual(p.candidates[1].beats.map(b=>b.state),['sampled','sampled']);
  assert.deepEqual(reveal.frame(p,1,.4).covered,[1,1]);
  assert.deepEqual(reveal.frame(p,1,1.9).covered,[0,0]);
  assert.equal(reveal.frame(p,1,1.9).inFrame,1);
  assert.equal(p.sequence.tracks[0].kind,'camera');
  p.sequence.tracks[0].keys[0].target[0]=42;
  assert.deepEqual(reveal.frame(p,1,.4).covered,[1,1]);
  assert.throws(()=>reveal.frame(structuredClone(p),1,0),/original/);
});

test('screen overlap from a background layer is not occlusion and depth interleaving is not proven opaque cover',()=>{
  const behind=frame({...input,keys:still([0,12,1]),beats:[{from:0,to:2,maxCovered:.1}]});
  assert.deepEqual(behind.covered,[0,0]);
  assert.equal(behind.layers[0].relation,'behind-subject');
  const crossing={...input,keys:still([0,7.8,1]),beats:[{from:0,to:2,minCovered:.5}]};
  const p=reveal.plan(crossing), r=reveal.frame(p,0,1);
  assert.equal(p.state,'blocked');
  assert.equal(p.candidates[0].state,'inconclusive');
  assert.equal(p.candidates[0].beats[0].firstIssue.reason,'cover-bounds-straddle-requirement');
  assert.equal(r.layers[0].relation,'depth-interleaved');
  assert.ok(r.covered[0]===0&&r.covered[1]>.5);
});

test('unknown transparency keeps an upper bound but supplies no lower bound for a hide',()=>{
  const p=reveal.plan({...input,boxes:{lead:body,screen:{...opaque,opacity:'unknown'}}});
  const r=reveal.frame(p,0,.4);
  limits(r);
  assert.deepEqual(r.covered,[0,1]);
  assert.equal(r.layers[0].relation,'ahead');
  assert.equal(p.candidates[0].beats[0].state,'inconclusive');
  assert.equal(p.candidates[0].beats[1].state,'sampled');
});

test('overlapping foreground masks form a union, with a precise independent bound for disjoint masks',()=>{
  const half={min:[-.34,-.03,-.4],max:[.34,.03,.4],opacity:'opaque'};
  const keys=(xc,other)=>[0,2].map(at=>({at,poses:{lead:actor(),screen:pose([xc,4,1]),...(other===undefined?{}:{second:pose([other,4,1])})}}));
  const spec={...input,boxes:{lead:body,screen:half},keys:keys(-.35),beats:[{from:0,to:2}]};
  const r=frame(spec), dupe=frame({...spec,boxes:{...spec.boxes,second:half},keys:keys(-.35,-.35)});
  assert.ok(r.covered[0]>.4&&r.covered[0]<.6);
  assert.deepEqual(dupe.covered,r.covered);
  const disjoint=frame({...spec,boxes:{...spec.boxes,second:half},keys:keys(-.35,.35)});
  assert.ok(Math.abs(disjoint.covered[0]-2*r.covered[0])<1e-4);
  assert.equal(disjoint.covered[0],disjoint.covered[1]);
});

test('detect an obstruction between clear endpoints and never accept a cropped subject as a hide',()=>{
  const moving={...input,keys:[
    {at:0,poses:{lead:actor(),screen:pose([-3,4,1])}},
    {at:2,poses:{lead:actor(),screen:pose([3,4,1])}},
  ],beats:[{from:0,to:2,maxCovered:.1}]};
  const p=reveal.plan(moving);
  assert.deepEqual(reveal.frame(p,0,0).covered,[0,0]);
  assert.deepEqual(reveal.frame(p,0,2).covered,[0,0]);
  assert.deepEqual(reveal.frame(p,0,1).covered,[1,1]);
  assert.equal(p.candidates[0].state,'contradicted');
  assert.equal(p.candidates[0].beats[0].firstIssue.reason,'too-much-cover');
  assert.ok(p.candidates[0].beats[0].firstIssue.at>0);
  const masked=reveal.plan({...input,cameras:[camera('missing',{...look,target:[30,8,1]})]});
  assert.equal(masked.candidates[0].beats[0].firstIssue.reason,'subject-not-kept-in-frame');
});

test('do not award an occluding foreground from a tiny unresolved silhouette or near-plane crossing',()=>{
  const specs=[
    {...input,keys:still([0,.1,1]),beats:[{from:0,to:2,minCovered:.9}]},
    {...input,boxes:{lead:body,screen:{min:[0,0,0],max:[1e-10,1e-10,1e-10],opacity:'opaque'}},
      keys:still([0,4,1]),beats:[{from:0,to:2,minCovered:.9}]},
  ];
  for(const s of specs) {
    const p=reveal.plan(s), r=reveal.frame(p,0,1);
    assert.deepEqual(r.covered,[0,1]);
    assert.equal(p.candidates[0].state,'inconclusive');
  }
  const r=frame({...input,keys:still([0,4,1],[0,.1,1])});
  assert.equal(r.state,'unknown');
  assert.equal(r.reason,'subject-crosses-near-plane');
  assert.equal(r.covered,null);
});

test('do not silently thin excessive timing grids or accept undeclared opacity',()=>{
  for(const bad of [{...input,boxes:{lead:body,screen:body}},
    {...input,cameras:[camera('too_short',look,1)]},
    {...input,cameras:[{name:'bad',keys:[{at:0,...look},{at:2,...look,ease:'smooth'}]}]},
    {...input,beats:[{from:1,to:2},{from:.5,to:1.25}]},
    {...input,keys:[input.keys[0],{...input.keys.at(-1),at:10}],cameras:[camera('long',look,10)],fps:60,beats:[{from:0,to:10}]}])
    assert.throws(()=>reveal.plan(bad),/reveal:/);
});

test('real disconnected MCP turns a stage prop score into a sampled reveal candidate', {timeout:45_000},async()=>{
  const name='auteur-offline-reveal-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r.content.length,1,t);
    assert.equal(r._meta.requests,0,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try {
    assert.match(await ask('help',{goal:'reveal.plan'}),/foreground hide\/reveal/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:`
      const p=stage.motionPlan({origin:[0,4,1],props:{
        figure:{model:"ceramic_figure",offset:[0,4,0],radiusM:.5},
        panel:{model:"painted_panel",offset:[0,0,0],radiusM:.6}},
        beats:[{moveS:1.4,holdS:1,poses:{figure:{offset:[.7,4,0]},panel:{offset:[3,0,0]}}}]});
      if(!p.ok)return p;
      const intro=.6;
      const keys=[{at:0,poses:p.start},{at:intro,poses:p.start},
        ...p.moves.flatMap(m=>[{at:intro+m.arrivalS,poses:m.poses},{at:intro+m.untilS,poses:m.poses}])];
      const box={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
      const camera={pos:[0,0,1],target:[0,8,1],fov:50};
      const r=reveal.plan({subject:"figure",boxes:{figure:box,panel:{...box,opacity:"opaque"}},keys,
        cameras:[{name:"wide",keys:[{at:0,...camera},{at:keys.at(-1).at,...camera}]}],
        beats:[{from:0,to:.5,minCovered:.9},{from:2.1,to:2.9,maxCovered:.1}]});
      return {plan:r,before:reveal.frame(r,0,.3),after:reveal.frame(r,0,2.4)};
    `});
    const r=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(r.plan.state,'planned');
    assert.deepEqual(r.before.covered,[1,1]);
    assert.deepEqual(r.after.covered,[0,0]);
    assert.equal(r.after.inFrame,1);
    for(const x of [r.plan,r.before,r.after]) limits(x);
  } finally { close(); }
});

test('dense camera slates keep every counterexample and the chosen track within the MCP text budget',()=>{
  const ends=21, points=Array.from({length:12},(_,i)=>i*ends/11);
  const views=Array.from({length:6},(_,i)=>{
    const x=i===0?0:4+i*.3,v={...look,pos:[x,0,1]};
    return {name:'a_long_camera_candidate_name_'+i,keys:points.map(at=>({at,...v}))};
  });
  const p=reveal.plan({...input,keys:still([0,4,1]).map((k,i)=>({...k,at:i*ends})),cameras:views,
    beats:Array.from({length:6},(_,i)=>({from:i*ends/6,to:(i+1)*ends/6,minCovered:.9}))});
  assert.equal(p.picked,0);
  assert.equal(p.compact,true);
  assert.equal(p.candidates.length,6);
  assert.ok(p.candidates.every(c=>c.beats.length===6));
  assert.ok(p.candidates.slice(1).every(c=>c.beats.every(b=>b.firstIssue.reason==='too-little-cover')));
  assert.equal(p.sequence.tracks[0].keys.length,12);
  assert.ok(JSON.stringify(p,null,1).length<14000);
});
