import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {install,checks} from '../../mcp/lang/modules/camera_route.mjs';
import {install as dolly} from '../../mcp/lang/modules/dolly.mjs';

const {camRoute}=install({globals:dolly({GtaError:Error}).globals,GtaError:Error}).globals;
const body=(pos,min,max,yaw=0)=>({min,max,frame:{pos,rot:[0,0,yaw]}});
const subject=body([0,8,2],[-.5,-.5,-.5],[.5,.5,.5]), wall=body([0,-4,2],[-1,-1,-1],[1,1,1]);
const base={start:[-5,-4,2],end:[5,-4,2],aim:[0,8,2],boxes:{subject},heights:[2]};
const claims=r=>{
  assert.equal(r.source,'supplied');assert.equal(r.executed,false);
  assert.equal(r.visibility,null);assert.equal(r.worldClearance,null);assert.equal(r.semanticVerdict,null);
};

test('route around a declared solid that blocks the direct path, keeping a scrub-able fixed-lens composition',()=>{
  const direct=camRoute.plan(base);
  assert.equal(direct.state,'planned');
  assert.equal(direct.direct.state,'sampled');
  assert.deepEqual(direct.route.map(x=>x.pos),[base.start,base.end]);
  const detour=camRoute.plan({...base,blockers:[wall]});
  claims(detour);
  assert.equal(detour.state,'planned');
  assert.deepEqual(detour.direct,{state:'blocked',reason:'camera-path-blocker',blocker:0,fraction:.375});
  assert.deepEqual(detour.route.map(x=>x.pos),[base.start,[-1.5,-2.5,2],[1.5,-2.5,2],base.end]);
  assert.ok(detour.travelM>direct.travelM);
  assert.equal(detour.sequence.tracks[0].spline,false);
  assert.ok(detour.sequence.tracks[0].keys.every(k=>k.fov===detour.fov && k.ease==='linear'));
  const r=camRoute.frame(detour,1.3);
  assert.equal(r.state,'predicted');
  assert.ok(r.subjects[0].left>=.05 && r.subjects[0].right<=.95);
  assert.equal(r.visibility,null);
  assert.throws(()=>camRoute.frame(structuredClone(detour),1),/original/);
});

test('both endpoint rays clear, yet a very thin blocker catches the exact swept sight fan',()=>{
  const curt=body([0,0,2],[-.02,-.02,-.5],[.02,.02,.5]);
  for(const [a,b] of [[base.start,[-4.5,-4,2]],[[4.5,-4,2],base.end]]){
    const small=camRoute.plan({...base,start:a,end:b,blockers:[curt],fps:4});
    assert.equal(small.direct.state,'sampled');
  }
  const route=camRoute.plan({...base,blockers:[curt],fps:4});
  assert.deepEqual(route.direct,{state:'blocked',reason:'sight-fan-blocker',blocker:0,sightPoint:0});
  assert.equal(route.state,'planned');
  assert.ok(route.route.some(p=>p.pos[1]>.5));
});

test('follow transformed upright geometry and use a raised route only when offered that layer',()=>{
  const c=body([0,0,2],[-.02,-.02,-.5],[.02,.02,.5],8);
  const level=camRoute.plan({...base,blockers:[c]});
  const elevated=camRoute.plan({...base,blockers:[c],heights:[2,4]});
  assert.equal(level.state,'planned');
  assert.ok(level.route.every(n=>n.pos[2]===2));
  assert.equal(elevated.state,'planned');
  assert.ok(elevated.route.some(n=>n.pos[2]===4));
  assert.ok(elevated.sequence.duration<level.sequence.duration);
  assert.equal(elevated.direct.reason,'sight-fan-blocker');
});

test('a same-image corner choice cannot manufacture a valid route or quietly thin the requested sample effort',()=>{
  const occupied=camRoute.plan({...base,start:[0,-4,2],blockers:[wall]});
  assert.equal(occupied.state,'blocked');
  assert.equal(occupied.reason,'no-route-in-tested-waypoint-graph');
  assert.equal(occupied.sequence,undefined);
  const budget=camRoute.plan({...base,blockers:[wall],edgeBudget:100,fps:30,maxDurationS:30});
  assert.equal(budget.state,'blocked');
  assert.equal(budget.reason,'edge-budget-incomplete');
  assert.equal(budget.budgetHit,true);
  const tooSmall=camRoute.plan({...base,blockers:[wall],lenses:[130]});
  assert.equal(tooSmall.state,'blocked');
  assert.ok(tooSmall.edges.rejected['subject-too-small']>0);
  for(const s of [{...base,blockers:[{...wall,frame:{pos:[0,-4,2],rot:[10,0,0]}}]},
    {...base,heights:[]},{...base,lenses:[45,45]},{...base,start:base.end}])
    assert.throws(()=>camRoute.plan(s),/camRoute:/);
});

test('normal disconnected MCP routes a camera against oriented boxes from the same draft set',{timeout:45_000},async()=>{
  const name='auteur-offline-camera-route-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try{
    assert.match(await ask('help',{goal:'camRoute.plan'}),/swept lines to fixed sight points/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:`
      const set=setLayout.plan({anchors:{floor:{pos:[0,0,2]}},assets:{
        screen:{model:"wood_display",source:"model",box:{min:[-1,-1,-1],max:[1,1,1]}},
        bust:{model:"ceramic_bust",source:"model",box:{min:[-.5,-.5,-.5],max:[.5,.5,.5]}}
      },props:{screen:{asset:"screen",anchor:"floor",offset:[0,-4,0]},bust:{asset:"bust",anchor:"floor",offset:[0,8,0]}}});
      const route=camRoute.plan({start:[-5,-4,2],end:[5,-4,2],aim:[0,8,2],boxes:{bust:set.marks.bust.box},
        blockers:[set.marks.screen.box],heights:[2]});
      return {draft:set.state,route,mid:camRoute.frame(route,2)};
    `});
    const result=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    claims(result.route);
    assert.equal(result.draft,'planned');
    assert.equal(result.route.state,'planned');
    assert.equal(result.route.direct.reason,'camera-path-blocker');
    assert.ok(result.route.route.length>2);
    assert.equal(result.mid.state,'predicted');
    assert.equal(result.mid.subjects[0].role,'bust');
  }finally{close();}
});
