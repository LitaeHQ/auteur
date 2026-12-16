import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/panel_turn.mjs';
const a=install({GtaError:Error}).globals.panelTurn;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const track=(id,n)=>({id,keys:[[0,[1.36,n*.28,0]],[.6,[1.36,n*.28,0]],[1.35,[1.05,n*.97,0]],[2.1,[.28,n*1.38,0]],[3,[.28,n*1.38,0]]]});
function spec(){
  return {durationS:3,panel:{pivot:[0,0,0],widthM:1.1,thicknessM:.08,heightM:1.8,grip:[1.02,-.08,1.1]},
    swings:[{id:'negative',startS:.6,moveS:1.5,deltaDeg:-75}],bodyTracks:[track('south',-1)],
    hand:{lengthsM:[.46,.43],offset:[0,0,1.15],pole:[0,0,1]}};
}

test('rehearses an actor moving consistently with a rotating scenic handle',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');assert.deepEqual(p.contactS,[.5,2.2]);assert.equal(p.signedDegrees,-75);
  const c=a.at(p,1.35),v=-37.5*Math.PI/180;
  near(c.panel.angleDeg,-37.5);near(c.panel.turnDegPerS,-93.75);
  near(c.panel.handle[0],1.02*Math.cos(v)+.08*Math.sin(v));near(c.panel.handle[1],1.02*Math.sin(v)-.08*Math.cos(v));
  assert.deepEqual(c.hand.tip,c.panel.handle);
  near(distance(c.hand.root,c.hand.joint),.46);near(distance(c.hand.tip,c.hand.joint),.43);
  assert.equal(c.runtimeContact,null);assert.equal(c.worldClearance,null);
  assert.equal(a.at(p,.45).hand,null);assert.ok(a.at(p,.55).hand);assert.ok(a.at(p,2.19).hand);assert.equal(a.at(p,2.25).hand,null);
  near(a.at(p,.6).panel.turnDegPerS,0);near(a.at(p,2.1).panel.turnDegPerS,0);
});

test('rejects preferred swing inside a column and takes alternate side and body track',()=>{
  const s=spec();s.columns={pedestal:{xy:[.62,.5],radiusM:.07}};
  s.swings.unshift({id:'positive',startS:.6,moveS:1.5,deltaDeg:75});
  s.bodyTracks.unshift(track('north',1));
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.swing,'negative');assert.equal(p.bodyTrack,'south');
  assert.equal(p.reasons[0].reason,'panel-column-approach');assert.equal(p.reasons[0].subject,'pedestal');
  assert.ok(p.reasons[0].atS>.6&&p.reasons[0].atS<2.1);
  assert.equal(p.search.blocked,3);
});

test('rejects arc clipping well away from every authored body key',()=>{
  const s=spec();const theta=-16.1*Math.PI/180;
  s.columns={small:{xy:[.94*Math.cos(theta),.94*Math.sin(theta)],radiusM:.027}};
  const p=a.plan(s);assert.equal(p.state,'blocked');const r=p.reasons[0];
  assert.equal(r.reason,'panel-column-approach');
  assert.ok(r.atS>.6&&r.atS<1.35);
  assert.ok(!s.bodyTracks[0].keys.some(k=>k[0]===r.atS));
});

test('checks body-panel clearance after release as well as during grip',()=>{
  const s=spec();s.body={maxRootSpeedMps:7};
  s.bodyTracks[0].keys.push([3,[.155,-.58,0]]);s.bodyTracks[0].keys.splice(4,1,[2.25,[.28,-1.38,0]]);
  const p=a.plan(s);assert.equal(p.state,'blocked');
  assert.equal(p.reasons[0].reason,'body-panel-approach');assert.ok(p.reasons[0].atS>2.2);
});

test('rejects geometry that reaches at keys but misses interior handle distance',()=>{
  const s=spec();s.body={radiusM:.055};s.clearanceM=.005;
  s.panel.fromDeg=-60;s.panel.grip=[.20,-.04,1.1];s.panel.maxTurnDegPerS=200;
  s.swings[0].deltaDeg=120;
  s.hand.lengthsM=[.205,.205];s.hand.offset=[0,0,1.1];
  s.bodyTracks=[{id:'still',keys:[[0,[-.23,0,0]],[3,[-.23,0,0]]]}];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'handle-too-far');
  assert.ok(p.reasons[0].atS>.5&&p.reasons[0].atS<2.2);
  assert.ok(!s.bodyTracks[0].keys.some(k=>k[0]===p.reasons[0].atS));
});

test('bounds authored speed maxima and requires original receipts',()=>{
  const s=spec(), good=a.plan(s);
  assert.throws(()=>a.at({...good},1),/original successful/);
  s.panel.maxTurnDegPerS=92;
  let p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'panel-turn-rate');near(p.reasons[0].valueDegPerS,93.75);
  delete s.panel.maxTurnDegPerS;s.hand.maxHandleSpeedMps=1;
  p=a.plan(s);assert.equal(p.reasons[0].reason,'handle-travel-rate');
  s.hand.maxHandleSpeedMps=5;s.body={maxRootSpeedMps:.25};
  p=a.plan(s);assert.equal(p.reasons[0].reason,'body-track-speed');
});

test('tiny conservative tangency stays inconclusive rather than being certified',()=>{
  const s=spec();s.body={radiusM:.12};s.clearanceM=.03;
  const theta=-26*Math.PI/180, r=Math.hypot(1.1,.04)+.06+.03-2.5e-9;
  s.columns={edge:{xy:[r*Math.cos(theta),r*Math.sin(theta)],radiusM:.06}};
  const p=a.plan(s);assert.equal(p.state,'inconclusive');
  assert.equal(p.reasons[0].reason,'near-limit-between-samples');
});

test('rejects malformed/untrusted authored geometry and tolerates shot-end roundoff',()=>{
  const s=spec();s.panel.grip[1]=0;
  assert.throws(()=>a.plan(s),/panel face/);
  const proxy=new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(proxy),/inert data/);
  const end=spec();end.durationS=2.2;end.bodyTracks[0].keys.at(-1)[0]=2.2;
  const p=a.plan(end);assert.equal(p.state,'planned');
  assert.ok(a.at(p,2.2).hand);
});

test('public MCP help and disconnected plan/scrub execute zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-panel-turn-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-panel-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?panel-turn');
  try{
    const help=await call('help',{goal:'panelTurn.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/panelTurn\.plan/);
    const code='const p=panelTurn.plan('+JSON.stringify(spec())+'); return {p, at:panelTurn.at(p,1.35)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"angleDeg":\s*-37\.5/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
