import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/light_cues.mjs';

const cue=install({GtaError:Error}).globals.lightCue;
const neutral=x=>[x,x,x];
const band=(lo,hi=lo,prefer)=>({min:neutral(lo),max:neutral(hi),...(prefer===undefined?{}:{prefer:neutral(prefer)})});
const tradeoff={
  durationS:6,
  base:{actor:neutral(.1),wall:neutral(.1)},
  fixtures:{
    warm:{levels:[0,1],draw:.8,full:{actor:neutral(.45),wall:neutral(.2)}},
    key:{levels:[0,1],draw:.6,upPerS:1.5,downPerS:.5,full:{actor:neutral(.40),wall:neutral(0)}},
  },
  beats:[
    {id:'opening',fromS:1,toS:2,patches:{actor:band(.5,.55,.55)}},
    {id:'turn',fromS:2.1,toS:4,patches:{actor:band(.5),wall:band(.1)}},
  ],
};

test('a joint timed score avoids a preferred first look that cannot transition to the next',()=>{
  const p=cue.plan(tradeoff);
  assert.equal(p.state,'planned',JSON.stringify(p.failing));
  assert.deepEqual(p.scenes.map(s=>[s.eligible,s.reachable]),[[2,2],[1,1]]);
  assert.deepEqual(cue.frame(p,1.5).levels,{key:1,warm:0});
  assert.deepEqual(cue.frame(p,2.05).levels,{key:1,warm:0});
  assert.deepEqual(cue.frame(p,3).levels,{key:1,warm:0});
  assert.ok(p.score.toneError>0,'must give up the locally best opening');
  const greedy=cue.plan({...tradeoff,beats:[tradeoff.beats[0]]});
  assert.deepEqual(cue.frame(greedy,1.5).levels,{key:0,warm:1});
  assert.deepEqual(p.keys.at(-1),{atS:6,levels:{key:0,warm:0}});
  assert.equal(p.executed,false);assert.equal(p.visualConfirmed,null);assert.equal(p.lightControl,null);
});

test('draw and uninterrupted protected controls remain in bound across real intermediate fades in the model',()=>{
  const spec={
    durationS:8,maxDraw:1,
    base:{actor:[.05,.05,.05],control:neutral(.12),wall:neutral(.08)},
    fixtures:{
      red:{levels:[0,.5,1],draw:1,full:{actor:[.8,.05,.1],control:neutral(.01),wall:neutral(.02)}},
      blue:{levels:[0,.5,1],draw:1,full:{actor:[.05,.05,.7],control:neutral(.01),wall:neutral(.03)}},
    },
    protect:{control:band(.12,.13)},
    beats:[
      {id:'red',fromS:1,toS:2,patches:{actor:{min:[.84,.09,.14],max:[.86,.11,.16]}},
        relations:[{patches:['actor','wall'],minDeltaY:.15,maxDeltaY:1}]},
      {id:'blue',fromS:4,toS:6,patches:{actor:{min:[.09,.09,.74],max:[.11,.11,.76]}}},
    ],
  };
  const p=cue.plan(spec);
  assert.equal(p.state,'planned',JSON.stringify(p.failing));
  assert.deepEqual(cue.frame(p,1.5).levels,{blue:0,red:1});
  assert.deepEqual(cue.frame(p,4.5).levels,{blue:1,red:0});
  const mid=cue.frame(p,3);
  assert.equal(mid.phase,'blend');
  assert.deepEqual(mid.levels,{blue:.5,red:.5});
  assert.deepEqual(mid.patches.actor.linearRGB,[.475,.1,.45]);
  assert.match(mid.patches.actor.swatch,/^#[a-f\d]{6}$/);
  assert.equal(mid.draw,1);
  for(let i=0;i<=80;i++) {
    const f=cue.frame(p,i/10);
    assert.ok(f.draw<=1);
    assert.ok(f.patches.control.linearRGB.every(x=>x>=.12&&x<=.13));
  }
  assert.equal(cue.plan({...spec,maxDraw:.9}).failing.phase,'look');
  const tighten={...spec,protect:{control:band(.12,.129)}};
  assert.equal(cue.plan(tighten).failing.phase,'look');
  const complement={...spec,beats:[{...spec.beats[0],patches:{},relations:[{patches:['wall','actor'],minDeltaY:.17}]}]};
  assert.equal(cue.plan(complement).failing.example.why,'luma_delta');
});

test('hold needs a fade with each fixture’s own rate and a realistic return to the original levels',()=>{
  const {beats}=tradeoff;
  const noReturn=cue.plan({...tradeoff,durationS:5});
  assert.deepEqual(noReturn.failing,{phase:'return',availableS:1,minimumS:2,limiting:'key'});
  assert.equal(noReturn.keys,undefined);
  const forcedWarm={...beats[0],patches:{actor:band(.55)}};
  const noFade=cue.plan({...tradeoff,beats:[forcedWarm,beats[1]]});
  assert.deepEqual(noFade.failing,{phase:'fade',id:'turn',availableS:.1,minimumS:1,limiting:'warm'});
  const alreadyLit=cue.plan({...tradeoff,baseline:{key:1,warm:0},durationS:4,beats:[{...beats[1],fromS:0}]});
  assert.equal(alreadyLit.state,'planned');
  assert.equal(alreadyLit.baseline.modeled,true);
  assert.deepEqual(alreadyLit.keys,[{atS:0,levels:{key:1,warm:0}},{atS:4,levels:{key:1,warm:0}}]);
  assert.deepEqual(cue.frame(alreadyLit,4).levels,{key:1,warm:0});
});

test('a protected baseline failure cannot be hidden by choosing brighter or darker later states',()=>{
  const b=cue.plan({...tradeoff,protect:{wall:band(.02,.07)}});
  assert.equal(b.state,'blocked');
  assert.equal(b.failing.phase,'baseline');
  assert.equal(b.failing.patch,'wall');
  assert.throws(()=>cue.frame(b,0),/original successful/);
});

test('a zero-duration boundary cannot accept a tiny nonzero dimmer movement',()=>{
  const b=cue.plan({
    durationS:2,base:{actor:neutral(.1)},
    fixtures:{f:{levels:[0,.0000001],full:{actor:neutral(2)},upPerS:100}},
    beats:[{id:'cut',fromS:0,toS:1,patches:{actor:band(.1000002)}}],
  });
  assert.equal(b.state,'blocked');
  assert.equal(b.failing.phase,'fade');
  assert.equal(b.failing.limiting,'f');
});

test('reproducible whole-score results with budget validation, and no fabricated capture receipts',()=>{
  const s={...tradeoff,fixtures:{key:tradeoff.fixtures.key,warm:tradeoff.fixtures.warm}};
  const a=cue.plan(tradeoff),b=cue.plan(s);
  assert.deepEqual(a,b);
  assert.throws(()=>cue.frame({...a},0),/original successful/);
  assert.throws(()=>cue.frame(a,7),/inside/);
  assert.throws(()=>cue.plan({...s,fixtures:{key:{...s.fixtures.key,full:{actor:neutral(.4)}}}}),/every patch/);
  const tiny=Array.from({length:8},(_,i)=>i/7),f={...s.fixtures.key,levels:tiny};
  assert.throws(()=>cue.plan({...s,fixtures:{a:f,b:f,c:f,d:f}}),/1024/);
  assert.throws(()=>cue.plan({...s,beats:[{...s.beats[0],maxDraw:5}]}),/unexpected beat/);
});

test('large legal additive responses flag clipping only in the proxy swatch',()=>{
  const p=cue.plan({durationS:4,base:{white:[.5,.4,.3]},
    fixtures:{flood:{levels:[0,1],full:{white:[2,1.5,1]}}},
    beats:[{id:'high',fromS:1,toS:2,patches:{white:{min:[2.5,1.9,1.3],max:[2.5,1.9,1.3]}}}]});
  const q=cue.frame(p,1.5);
  assert.deepEqual(q.patches.white.linearRGB,[2.5,1.9,1.3]);
  assert.equal(q.patches.white.swatch,'#ffffff');
  assert.equal(q.patches.white.swatchClipped,true);
});

test('real disconnected MCP produces a reusable light score with zero game requests',{timeout:300000},async()=>{
  const tag='lightcue-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+tag:join(tmpdir(),tag);
  process.env.AUTEUR_DATA=join(tmpdir(),tag+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'lightCue.plan'})).content[0].text,/maxDraw/);
    const r=await client.call('run',{code:`
    const p=lightCue.plan(${JSON.stringify(tradeoff)});
    const transition=lightCue.frame(p,5);
    return [p.state,p.scenes.map(s=>s.reachable),p.baseline.modeled,
      transition.phase,transition.levels.key,transition.patches.actor.linearRGB,p.visualConfirmed];`});
    const message=r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned",\[2,1\],true,"blend",0.5,\[0.3,0.3,0.3\],null\]/);
    assert.equal(r.content.filter(x=>x.type==='image').length,0);
  } finally {client.close();}
});
