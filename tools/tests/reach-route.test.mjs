import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/reach_route.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {reachRoute:{plan,at,edges}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function scene(){
  return {root:[0,0,1],pole:[0,0,1],lengthsM:[.6,.6],radiusM:[.025,.025],gapM:.01,
    marks:{start:[-.28,.6,1],inside:[0,.28,.9],end:[.28,.6,1]},
    links:[['start','end'],['start','inside'],['inside','end']],from:'start',to:'end',
    obstacles:{screen:{min:[-.05,.39,1.17],max:[.05,.51,1.39]}}};
}

test('the clear fingertip shortcut still hits the forearm, so choose the whole valid arm route',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');
  assert.deepEqual(p.route,['start','inside','end']);
  assert.ok(p.shortestProven);
  assert.ok(p.minCertifiedGapM>=.01);
  const x=p.obstructions[0];
  assert.equal(x.part,'forearm');
  assert.equal(x.obstacle,'screen');
  near(x.u,.5);
  for(let i=0;i<=200;i++) {
    const a=at(p,p.distanceM*i/200);
    near(distance(a.root,a.joint),.6);
    near(distance(a.joint,a.tip),.6);
  }
  assert.equal(p.worldClearance,null);
  assert.equal(p.runtimeContact,null);
  assert.equal(p.visualConfirmed,null);
});

test('both endpoints fit, but the arm folds too far in the middle even without scenery',()=>{
  const s=scene();s.obstacles={};
  s.links=[['start','end']];s.marks.start=[-.4,.15,1];s.marks.end=[.4,.15,1];
  const p=plan(s),bad=p.obstructions[0];
  assert.equal(p.state,'blocked');
  assert.equal(bad.why,'reach');
  near(bad.u,.5);
  near(bad.actualM,.15);
});

test('a changing root-to-tip angle can align with the pole between safe end poses',()=>{
  const s=scene();s.pole=[0,1,0];s.obstacles={};
  s.links=[['start','end']];s.marks.start=[-.4,.5,1];s.marks.end=[.4,.5,1];
  const p=plan(s),bad=p.obstructions[0];
  assert.equal(p.state,'blocked');
  assert.equal(bad.why,'bend-pole');
  near(bad.u,.5);near(bad.minimumAngleDeg,0);
});

test('the upper arm is also checked along its length, not only elbow and tip markers',()=>{
  const s=scene();
  s.obstacles={post:{min:[-.07,.035,1.036],max:[.07,.15,1.26]}};
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.ok(p.obstructions.some(x=>x.part==='upper'&&x.obstacle==='post'));
});

test('fixed obstacle yaw and an independent world placement preserve the same modeled geometry',()=>{
  const s=scene();
  const rotate=([x,y,z])=>[-y,x,z],move=p=>rotate(p).map((v,i)=>v+[10,8,2][i]);
  const a=plan(s),b=plan({...s,root:move(s.root),pole:rotate(s.pole),
    marks:Object.fromEntries(Object.entries(s.marks).map(([k,p])=>[k,move(p)])),
    obstacles:{screen:{...s.obstacles.screen,yawDeg:90,origin:[10,8,2]}}});
  assert.equal(b.state,'planned');
  assert.deepEqual(a.route,b.route);
  near(a.distanceM,b.distanceM);
  near(a.minCertifiedGapM,b.minCertifiedGapM);
  const p=at(a,a.distanceM*.4),q=at(b,b.distanceM*.4);
  for(const key of ['root','joint','tip'])for(const [i,v] of move(p[key]).entries())near(v,q[key][i]);
});

test('obstruction uncertainty is not recast as an impossible route',()=>{
  const s=scene();s.maxDepth=1;
  const a=plan(s);
  assert.equal(a.state,'inconclusive');
  assert.ok(edges(a).evaluated.some(x=>x.why==='precision-cap'));
  s.maxDepth=8;
  assert.equal(plan(s).state,'planned');
  s.maxWork=1;
  const b=plan(s);
  assert.equal(b.state,'inconclusive');
  assert.ok(b.search.unevaluatedEdges>0);
});

test('paged route reports and caller edits cannot change the original certified curve',()=>{
  const s=scene(),p=plan(s),a=at(p,p.distanceM/2),page=edges(p,0,2);
  assert.equal(page.nextOffset,2);
  assert.equal(edges(p,2,2).nextOffset,null);
  p.route[0]='end';p.obstructions[0].part='unknown';page.evaluated[0].u=42;s.marks.inside[1]=100;
  assert.deepEqual(at(p,p.distanceM/2),a);
  near(edges(p).evaluated[0].u,.5);
  assert.throws(()=>at({...p},0),/original successful/);
});

test('invalid geometry, duplicate arcs and callback-shaped fixture fields remain rejected',()=>{
  const s=scene();s.links.push(['start','end']);
  assert.throws(()=>plan(s),/must be distinct/);
  const a=scene();a.pole=[0,0,0];
  assert.throws(()=>plan(a),/invalid root/);
  let called=false;
  const z=scene();Object.defineProperty(z.obstacles.screen,'min',{get(){called=true;}});
  assert.throws(()=>plan(z),/plain values/);
  assert.equal(called,false);
});

test('real disconnected MCP returns a guarded route plus its articulated hand pose, no game calls',async()=>{
  const key='auteur-reach-route-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?reach-route');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'reachRoute.plan'});
    assert.match(h.content[0].text,/forearm capsule clearance/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {route:p.route,pose:reachRoute.at(p,p.distanceM/2)};');
    assert.deepEqual(out.route,['start','inside','end']);
    assert.deepEqual(out.pose.tip,[0,.28,.9]);
    assert.equal(out.pose.worldClearance,null);
  } finally { close(); }
});
