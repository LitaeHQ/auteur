import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/prop_toss.mjs';

const P=install({GtaError:Error}).globals.propToss;
const one=()=>({start:[0,0,.7],catch:[1.175,0,.3560125],radiusM:.1,timesS:[.65],
  bounceMarks:[{near:[.8,0],withinM:.02}],bounce:{vertical:.65,horizontal:.75}});
const direct=()=>({start:[-.7,0,1.05],catch:[.7,0,1.05],radiusM:.1,timesS:[.6]});
const prism=(x,y,z)=>({min:[-x,-y,-z],max:[x,y,z]});
const approx=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);

test('solves a low-speed planted bounce, and makes pre and post impact velocities distinct',()=>{
  const s=one(), r=P.plan(s);
  assert.equal(r.state,'planned');
  assert.equal(r.durationS,.65);
  assert.ok(r.search.roots>=2);
  assert.deepEqual(r.events[0],{id:'bounce1',atS:.4,pos:[.8,0,.1],
    incomingMps:[2,0,-3.462],outgoingMps:[1.5,0,2.2503]});
  assert.deepEqual(P.at(r,.4,{side:'before'}).velocityMps,[2,0,-3.462]);
  assert.deepEqual(P.at(r,.4,{side:'after'}).velocityMps,[1.5,0,2.2503]);
  assert.deepEqual(P.at(r,.65).pos,s.catch);
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.throws(()=>P.at({...r},.3),/original/);
});

test('finds two planted bounces and retains the actual authored bounce order and time brackets',()=>{
  const h0=.4,e=.7,q=.76,g=9.81,t1=.4,t3=.18, radius=.08;
  const w=h0/t1+.5*g*t1,t2=2*e*w/g, T=t1+t2+t3;
  const x1=1.8*t1,x2=x1+1.8*q*t2,x3=x2+1.8*q*q*t3;
  const z=radius+e*e*w*t3-.5*g*t3*t3;
  const s={start:[0,1,radius+h0],catch:[x3,1,z],radiusM:radius,timesS:[T],
    bounce:{vertical:e,horizontal:q},bounceMarks:[
      {id:'nearDisc',near:[x1,1],withinM:.001,windowS:[.39,.41]},
      {id:'farDisc',near:[x2,1],withinM:.001,windowS:[t1+t2-.01,t1+t2+.01]},
    ]};
  const r=P.plan(s);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.events.map(x=>x.id),['nearDisc','farDisc']);
  approx(r.events[1].atS,t1+t2);
  approx(r.events[1].pos[0],x2);
  approx(P.at(r,T).pos[0],x3);
  approx(P.at(r,T).pos[2],z);
  approx(r.events[1].outgoingMps[2],e*e*w);
  s.bounceMarks[0].windowS=[.45,.46];
  assert.equal(P.plan(s).state,'blocked');
});

test('checks exact sphere-to-box clearance at a curved interior, not an axis-padded approximation',()=>{
  const s=direct(), top=1.05+9.81*.6**2/8;
  s.obstacles={corner:{pos:[0,.12,top+.12],box:prism(.04,.02,.02)}};
  const safe=P.plan(s);
  assert.equal(safe.state,'planned');
  assert.equal(safe.closestObstacle.id,'corner');
  approx(safe.closestObstacle.atS,.3);
  approx(safe.closestObstacle.gapM,Math.SQRT2*.1-.1);
  // A corner that fits the expanded bounding rectangle no longer
  // passes when the Euclidean point-to-box distance is truly shorter.
  s.obstacles.corner.pos=[0,.09,top+.09];
  const hit=P.plan(s);
  assert.equal(hit.state,'blocked');
  assert.equal(hit.search.examples[0].reason,'obstacle');
  approx(hit.search.examples[0].atS,.3);
  approx(hit.search.examples[0].gapM,Math.SQRT2*.07-.1);
});

test('a rotated obstacle on the curved path can reject it despite safe release and catch positions',()=>{
  const s=direct(), t=.2,z=1.05+9.81*.6/2*t-.5*9.81*t*t;
  s.obstacles={edge:{pos:[-.7+1.4*t/.6,0,z],rotDeg:[30,-10,57],box:prism(.03,.04,.05)}};
  const r=P.plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.search.examples[0].reason,'obstacle');
  assert.ok(r.search.examples[0].atS>.15&&r.search.examples[0].atS<.25);
  assert.equal(r.search.examples[0].gapM,-.1);
});

test('compares valid catch times on modeled peak speed and refuses speed or shape outside scope',()=>{
  const s={...direct(),timesS:[.4,.6,.85]};
  const r=P.plan(s);
  assert.equal(r.state,'planned');
  const speeds=s.timesS.map(t=>[t,Math.hypot(1.4/t,9.81*t/2)]).sort((a,b)=>a[1]-b[1]);
  assert.equal(r.durationS,speeds[0][0]);
  approx(r.peakSpeedMps,speeds[0][1]);
  assert.equal(P.plan({...s,maxSpeedMps:1}).state,'blocked');
  for(const x of [
    {...s,radiusM:0},{...s,gravity:25},{...s,maxSpeedMps:20},
    {...s,bounceMarks:[{},{},{}]},
    {...s,catch:[1,0,.13]},
    {...s,obstacles:{sheet:{pos:[0,0,1],box:{min:[0,0,0],max:[.1,.1,0.0001]}}}},
  ]) assert.throws(()=>P.plan(x),/prop toss:/);
});

test('real disconnected MCP turns a planned scenic bounce into a four-frame proxy sheet',{timeout:15000},async()=>{
  const name='auteur-prop-toss-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'propToss.plan'})).content[0].text,/propToss\.plan/);
    const r=await call('run',{code:`
      const p=propToss.plan(${JSON.stringify(one())});
      if(p.state!=='planned') return p;
      const pos=propToss.at(p,0).pos, q=p.radiusM;
      const boxes={softProp:{min:[-q,-q,-q],max:[q,q,q],pos,colour:'#fba143'}};
      const frames=[0,.22,p.events[0].atS,p.durationS].map(atS=>({atS,
        poses:{softProp:{pos:propToss.at(p,atS).pos}}}));
      const sheet=playblast.sheet({boxes,frames,view:{pos:[.4,-5,2],target:[.5,0,.5],fov:48},
        width:160,height:90,focus:['softProp']});
      return {state:p.state,at:p.events[0].atS,next:propToss.at(p,p.events[0].atS).segment,
        frames:sheet.frames.length,picture:sheet.image,visual:sheet.visualConfirmed};
    `});
    const text=r.content.find(x=>x.type==='text')?.text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1,text);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(o,{state:'planned',at:.4,next:1,frames:4,picture:1,visual:null});
  } finally { close(); }
});
