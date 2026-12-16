import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/slack_line.mjs';
const a=install({GtaError:Error}).globals.slackLine;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  return {durationS:2,a:[[0,[-1,0,1.4]],[2,[-1,0,1.4]]],b:[[0,[1,0,1.4]],[2,[1,0,1.4]]],
    lengthsM:[2.8,2.2],floorZ:.45,boxes:{display:{min:[-.18,-.15,0],max:[.18,.15,.82]}}};
}
test('chooses a shorter provided line when the initially preferred catenary sags into a display',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');near(p.lengthM,2.2);
  assert.equal(p.reasons[0].reason,'line-inside-expanded-box');assert.equal(p.reasons[0].box,'display');
  const q=a.at(p,1);assert.deepEqual(q.points[0],[-1,0,1.4]);assert.deepEqual(q.points.at(-1),[1,0,1.4]);
  near(q.lowest.horizontalFraction,.5);assert.ok(q.lowest.position[2]>.85);assert.ok(q.lowest.position[2]<1.4);
  near(q.points[4][2],q.lowest.position[2]);
  assert.equal(q.worldClearance,null);assert.equal(q.loadVerified,null);
});

test('rejects sag between times even though both authored endpoint poses clear the floor',()=>{
  const s={durationS:2,a:[[0,[0,0,1.3]],[2,[0,0,1.3]]],b:[[0,[-1.6,.6,1.3]],[2,[1.6,.6,1.3]]],
    lengthsM:[1.85],floorZ:.58};
  for(const time of [0,2]){
    const b=s.b[time===0?0:1][1],fixed={...s,b:[[0,b],[2,b]]};
    assert.equal(a.plan(fixed).state,'planned');
  }
  const p=a.plan(s);assert.equal(p.state,'blocked');
  assert.equal(p.reasons[0].reason,'line-below-floor-clearance');near(p.reasons[0].atS,1);
});

test('rejects an off-centre obstacle even when a midpoint check would miss it',()=>{
  const s=spec();s.lengthsM=[2.2];delete s.boxes;const p=a.plan(s);
  const c=a.at(p,0,{count:33}).points[6];
  s.boxes={clip:{min:c.map(x=>x-.023),max:c.map(x=>x+.023)}};
  const q=a.plan(s);assert.equal(q.state,'blocked');assert.equal(q.reasons[0].box,'clip');
  assert.ok(Math.abs(q.reasons[0].lineFraction-.5)>.15);
});

test('unequal heights yield arc-length sampling and an off-centre analytic low spot',()=>{
  const s=spec();delete s.boxes;delete s.floorZ;s.b=[[0,[1,0,2.2]],[2,[1,0,2.2]]];s.lengthsM=[2.9];
  const p=a.plan(s);assert.equal(p.state,'planned');const q=a.at(p,.8,{count:33});
  assert.ok(q.lowest.horizontalFraction>0&&q.lowest.horizontalFraction<.45);
  const segments=q.points.slice(1).map((w,i)=>Math.hypot(...w.map((x,j)=>x-q.points[i][j])));
  near(segments.reduce((z,x)=>z+x,0),2.9,.003);
  for(const t of segments)near(t,2.9/32,.00075);
  assert.ok(q.points.every(x=>x[2]>=q.lowest.position[2]-1e-8));
});

test('taut sloping case is the straight line and a too-short candidate is ruled out',()=>{
  const s=spec();delete s.boxes;delete s.floorZ;
  s.b=[[0,[1,0,2.4]],[2,[1,0,2.4]]];s.lengthsM=[2.2,Math.sqrt(5)];
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.reasons[0].reason,'length-below-support-span');
  const q=a.at(p,1,{count:5});
  near(q.lowest.position[0],-1);near(q.geometry.slackM,0);
  q.points.forEach((v,i)=>{near(v[0],-1+i*.5);near(v[2],1.4+i*.25);});
});

test('rejects a near-vertical interior even when both endpoint planes are well defined',()=>{
  const s={durationS:2,a:[[0,[0,0,1.3]],[2,[0,0,1.3]]],b:[[0,[-1,0,1.5]],[2,[1,0,1.5]]],lengthsM:[1.6]};
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'vertical-plane-not-resolved');
  near(p.reasons[0].atS,1);near(p.reasons[0].horizontalSpanM,0);
});

test('unknown certificate stays inconclusive and longer search proves a positive case',()=>{
  const s=spec();s.lengthsM=[2.2];s.budget=1;
  const p=a.plan(s);assert.equal(p.state,'inconclusive');assert.equal(p.reasons[0].reason,'certification-budget');
  s.budget=18000;assert.equal(a.plan(s).state,'planned');
});

test('rejects forged receipts, callable accessors, invalid sampling and malformed geometry',()=>{
  const p=a.plan(spec());
  assert.throws(()=>a.at({...p},1),/original successful/);
  assert.throws(()=>a.at(p,1,{count:100}),/sample count/);
  const s=spec();s.boxes.display.max[1]=-.2;
  assert.throws(()=>a.plan(s),/positive dimensions/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('certifies a curved moving line and recovers physically distinct sample locations',()=>{
  const s={durationS:2,a:[[0,[-1,-.4,1.5]],[2,[-.8,.4,1.7]]],b:[[0,[1,.4,1.5]],[2,[1.1,.7,1.6]]],
    lengthsM:[2.4],floorZ:.55,boxes:{display:{min:[-.25,-.15,0],max:[.25,.25,.67]}}};
  const p=a.plan(s);assert.equal(p.state,'planned');assert.ok(p.search.rectangles>1);
  let min=10;
  for(let i=0;i<31;i++){
    const q=a.at(p,2*i/30,{count:25});
    min=Math.min(min,q.lowest.position[2]);
    for(const v of q.points){
      assert.ok(v[2]>=.55+.032);
      assert.ok(v[0]<-.282||v[0]>.282||v[1]<-.182||v[1]>.282||v[2]>.702);
    }
  }
  assert.ok(min>.65);assert.notDeepEqual(a.at(p,0).points,a.at(p,2).points);
});

test('public MCP help and disconnected plan/export run with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-slack-line-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-slack-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?slack-line');
  try{
    const help=await call('help',{goal:'slackLine.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/slackLine\.plan/);
    const code='const p=slackLine.plan('+JSON.stringify(spec())+'); return {p,at:slackLine.at(p,1)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"lengthM":\s*2\.2/);assert.match(s,/"points":/);
    assert.match(s,/"loadVerified":\s*null/);
  }finally{close();}
});
