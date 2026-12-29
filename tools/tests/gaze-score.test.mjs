import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/gaze_score.mjs';

const gaze=install({GtaError:Error}).globals.gazeScore;
const at=(t,pos)=>({atS:t,pos});
const moving=(a,b)=>({keys:[at(0,a),at(2,b)]});
const host={eye:[0,0,1.6],bodyYawDeg:0,yawDeg:[-80,80],maxTurnDegPerS:160};
const pair={
  durationS:3,
  cast:{host,guest:{eye:[0,2,1.6],bodyYawDeg:180}},
  targets:{parcel:[.8,1,1.2]},
  beats:[
    {id:'notice',fromS:0,toS:1,looks:{host:['guest'],guest:['host']},mutual:[['host','guest']]},
    {id:'reveal',fromS:1.75,toS:2.5,looks:{host:['parcel'],guest:['parcel']}},
  ],
};
test('author mutual attention, then turn both roles toward a shared prop rather than jumping at the next beat',()=>{
  const p=gaze.plan(pair);
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  assert.equal(p.choices[0].looks.host.target,'guest');
  assert.equal(p.choices[0].looks.guest.target,'host');
  assert.equal(p.choices[1].looks.host.target,'parcel');
  const a=gaze.at(p,.5),b=gaze.at(p,1.375),c=gaze.at(p,2);
  assert.equal(a.phase,'hold');
  assert.deepEqual(a.gazes.host.direction,[0,1,0]);
  assert.deepEqual(a.gazes.guest.direction,[0,-1,0]);
  assert.equal(b.phase,'turn');
  assert.equal(b.gazes.host.target,null);
  assert.equal(b.gazes.host.turnsToward,'parcel');
  assert.ok(b.gazes.host.headYawDeg<0&&b.gazes.host.headYawDeg>c.gazes.host.headYawDeg);
  assert.equal(c.gazes.guest.target,'parcel');
  assert.equal(p.gazeVerdict,null);assert.equal(p.executed,false);
  assert.equal(gaze.at(p,2.6).state,'unassigned');
});

test('reject a moving point whose extreme pitch is hidden between two apparently valid endpoints',()=>{
  const r=gaze.plan({
    durationS:2,
    cast:{host:{...host,eye:[0,0,0],pitchDeg:[-40,35],maxTurnDegPerS:720}},
    targets:{prop:moving([-2,1,1],[2,1,1])},
    beats:[{id:'arc',fromS:0,toS:2,looks:{host:['prop']}}],
  });
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.failure.counter,{why:'pitch',role:'host',target:'prop',atS:1,value:45,limits:[-40,35]});
});

test('find an excessive true angular rate at the nearest approach, not the endpoint or average rate',()=>{
  const r=gaze.plan({
    durationS:2,cast:{host:{...host,eye:[0,0,0],maxTurnDegPerS:120}},
    targets:{prop:moving([-2,.5,0],[2,.5,0])},
    beats:[{id:'flyby',fromS:0,toS:2,looks:{host:['prop']}}],
  });
  assert.equal(r.state,'blocked');
  assert.equal(r.failure.counter.why,'tracking_rate');
  assert.equal(r.failure.counter.atS,1);
  assert.ok(r.failure.counter.value>229);
});

test('the moving sight fan cannot sneak through a supplied blocker between valid endpoint rays',()=>{
  const base={
    durationS:2,cast:{host:{...host,eye:[0,0,0]}},
    targets:{prop:moving([-2,5,0],[2,5,0])},
    obstacles:{post:{min:[-.1,2.4,-.1],max:[.1,2.6,.1]}},
  };
  const make=(fromS,toS)=>({...base,beats:[{id:'check',fromS,toS,looks:{host:['prop']}}]});
  assert.equal(gaze.plan(make(0,.1)).state,'planned');
  assert.equal(gaze.plan(make(1.9,2)).state,'planned');
  const r=gaze.plan(make(0,2));
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.failure.counter,{why:'sight_fan_overlap',role:'host',target:'prop',fromS:0,toS:2,obstacle:'post'});
});

test('joint planning chooses a less preferred early look if the preferred gaze cannot turn to the next beat',()=>{
  const spec={durationS:3,cast:{host},targets:{left:[-2,2,1.6],right:[2,2,1.6]},
    beats:[{id:'setup',fromS:0,toS:1,looks:{host:['left','right']}},
      {id:'hit',fromS:1.2,toS:2.5,looks:{host:['right']}}]};
  const p=gaze.plan(spec);
  assert.equal(p.state,'planned');
  assert.equal(p.choices[0].looks.host.target,'right');
  assert.equal(p.cost,1);
  assert.equal(p.beats[0].reachable,2);
  const local=gaze.plan({...spec,beats:[spec.beats[0]]});
  assert.equal(local.choices[0].looks.host.target,'left');
  const no=gaze.plan({...spec,beats:[{...spec.beats[0],looks:{host:['left']}},spec.beats[1]]});
  assert.equal(no.state,'blocked');
  assert.equal(no.failure.phase,'transition');
  assert.ok(no.failure.counter.minimumS>.56);
});

test('a same-pitch transition can peak outside the allowed pitch fan and a distinct slate can be impossible',()=>{
  const s={durationS:3,cast:{host:{...host,eye:[0,0,0],pitchDeg:[-45,35]}},
    targets:{a:[-2,1,1],b:[2,1,1]},
    beats:[{id:'start',fromS:0,toS:.25,looks:{host:['a']}},{id:'end',fromS:2,toS:3,looks:{host:['b']}}]};
  const r=gaze.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.failure.counter.why,'transition_pitch');
  assert.equal(r.failure.counter.value,45);
  const distinct={...pair,beats:[{...pair.beats[1],distinctTargets:true}]};
  assert.equal(gaze.plan(distinct).failure.counter.why,'no_distinct_combination');
  assert.throws(()=>gaze.plan({...pair,beats:[{...pair.beats[0],looks:{host:['parcel'],guest:['host']}}]}),/mutual request absent/);
});

test('when both eyes translate the target vector uses both paths, and no fabricated original receipt may scrub',()=>{
  const s={durationS:2,cast:{host:{...host,eye:moving([0,0,1.6],[2,1,1.6])}},
    targets:{flag:moving([0,2,1.6],[2,3,1.6])},
    beats:[{id:'parallel',fromS:0,toS:2,looks:{host:['flag']}}]};
  const p=gaze.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.choices[0].looks.host.maxTrackingDegPerS,0);
  assert.deepEqual(gaze.at(p,1).gazes.host.eye,[1,.5,1.6]);
  assert.deepEqual(gaze.at(p,1).gazes.host.point,[1,2.5,1.6]);
  assert.deepEqual(gaze.at(p,1).gazes.host.direction,[0,1,0]);
  assert.throws(()=>gaze.at({...p},1),/original successful/);
});

test('real disconnected MCP builds a cast attention slate and scrubs its transition with no addon requests',{timeout:300000},async()=>{
  const n='gaze-score-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try {
    assert.match((await client.call('help',{goal:'gazeScore.plan'})).content[0].text,/minDistanceM/);
    const q=await client.call('run',{code:`
      const p=gazeScore.plan(${JSON.stringify(pair)});
      const a=gazeScore.at(p,.5),b=gazeScore.at(p,1.4),c=gazeScore.at(p,2);
      return [p.state,a.gazes.host.target,b.phase,b.gazes.host.turnsToward,c.gazes.guest.target,p.gazeVerdict];`});
    const message=q.content.find(c=>c.type==='text').text;
    assert.equal(!!q.isError,false,message);
    assert.equal(q._meta.requests,0);
    assert.match(message,/=> \["planned","guest","turn","parcel","parcel",null\]/);
  } finally {client.close();}
});
