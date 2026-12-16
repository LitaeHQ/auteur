import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/edit_time.mjs';

const time=install({GtaError:Error}).globals.editTime;
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const move=(id,source,outputFrames,first,end,rate0,rate1)=>({id,source,outputFrames,pins:[
  {at:0,frame:first,...(rate0===undefined?{}:{rate:rate0})},
  {at:outputFrames,frame:end,...(rate1===undefined?{}:{rate:rate1})},
]});
const example={fps:24,sources:{wide:{fps:60,frames:241},detail:{fps:24,frames:60}},rates:{minRate:0,maxRate:3,maxAccel:12},segments:[
  move('approach','wide',72,0,120),
  {...move('pause-in','wide',24,120,150,1,0),join:'flow'},
  {id:'held-light',source:'wide',outputFrames:12,holdFrame:150,join:'flow'},
  {...move('resume','wide',24,150,180,0,1),join:'flow'},
  move('insert','detail',24,12,36),
],beats:[{id:'divider-opens',atFrame:48,segment:'approach',sourceFrame:75},
  {id:'look-here',atFrame:100,segment:'held-light',sourceFrame:150}]};

test('pins editorial beats across distinct frame rates; flow matches and the hold is a real interval',()=>{
  const p=time.plan(example);
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  assert.equal(p.outputFrames,156);
  assert.deepEqual(p.cuts,[{atFrame:132,from:'resume',to:'insert'}]);
  for(const [a,b] of p.segments.slice(0,4).map((s,i)=>[s,p.segments[i+1]]).slice(0,3)) close(a.endpointRates[1],b.endpointRates[0]);
  const [{sourceFrame:f,sourceS:s},hold,depart,detail]=time.sample(p,[48,100,108,132]).rows;
  assert.equal(f,75); close(s,75/60);
  assert.equal(hold.mode,'freeze'); assert.deepEqual(hold.frames,[150]); assert.equal(hold.rate,0);
  assert.equal(depart.segment,'resume'); assert.equal(depart.sourceFrame,150);
  assert.equal(detail.source,'detail'); assert.equal(detail.sourceFrame,12);
  assert.deepEqual(time.find(p,'wide',150).matches,[{segment:'held-light',kind:'freeze',atFrame:96,endFrame:108},
    {segment:'resume',kind:'ramp',atFrame:108,atS:4.5}]);
  assert.equal(time.find(p,'wide',180).state,'outside_edit'); // exclusive end
  assert.equal(p.mediaVerdict,null); assert.equal(p.executed,false);
});

test('analytical Hermite rate and acceleration include interior extrema, not just pins',()=>{
  const s={fps:24,sources:{a:{fps:24,frames:60}},rates:{minRate:0,maxRate:1.5,maxAccel:3},segments:[move('s','a',48,0,48,0,0)]};
  const p=time.plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  const seg=p.segments[0]; close(seg.peakAccel,3); assert.deepEqual(seg.rateRange,[0,1.5]);
  // Independent formula for a unit smoothstep: unlike the tool it has no segment curvature coefficients.
  for(const f of [.1,2.5,12,22,24,30,46.6]) {
    const u=f/48;
    const q=time.sample(p,[f]).rows[0];
    close(q.sourceFrame,48*(3*u*u-2*u*u*u));
    close(q.rate,6*u*(1-u));
    close(time.find(p,'a',q.sourceFrame).matches[0].atFrame,f);
  }
  const speed=time.plan({...s,rates:{...s.rates,maxRate:1.499}});
  assert.equal(speed.state,'blocked'); assert.equal(speed.failure.failures.maxRate,1);
  const accel=time.plan({...s,rates:{...s.rates,maxAccel:2.99}});
  assert.equal(accel.state,'blocked'); assert.equal(accel.failure.failures.acceleration,1);
  const backward=time.plan({...s,rates:{...s.rates,maxRate:8,maxAccel:100},segments:[move('s','a',48,0,48,5,5)]});
  assert.equal(backward.state,'blocked'); assert.ok(backward.failure.failures.minRate);
});

test('automatic tangents can avoid an interior overshoot without moving a hard timing pin',()=>{
  const s={fps:24,sources:{a:{fps:24,frames:80}},rates:{maxRate:1.37},segments:[
    {id:'prop',source:'a',outputFrames:48,pins:[{at:0,frame:0},{at:24,frame:24},{at:48,frame:56}]},
  ]};
  const auto=time.plan(s);
  assert.equal(auto.state,'planned',JSON.stringify(auto.failure));
  close(time.sample(auto,[24]).rows[0].sourceFrame,24);
  assert.ok(auto.segments[0].rateRange[1]<=1.37);
  const nominal=structuredClone(s);
  nominal.segments[0].pins[0].rate=1;nominal.segments[0].pins[1].rate=8/7;nominal.segments[0].pins[2].rate=4/3;
  const blocked=time.plan(nominal);
  assert.equal(blocked.state,'blocked');assert.equal(blocked.failure.failures.maxRate,1);
});

test('cuts are half-open, and source interpolation never crosses a cut, trim edge, or missing frame',()=>{
  const s={fps:24,sources:{a:{fps:60,frames:120,cuts:[70]}},segments:[move('a1','a',32,5,70),move('a2','a',24,70,120)]};
  const p=time.plan(s); assert.equal(p.state,'planned');
  const [trim,before,after,ending]=time.sample(p,[2.25,31.9,32,55.99]).rows;
  assert.equal(trim.mode,'bracket'); assert.equal(trim.frames[1],trim.frames[0]+1);
  close(trim.sourceFrame,trim.frames[0]+trim.weight);
  assert.deepEqual([before.mode,before.frames],['prior-only',[69]]);
  assert.deepEqual([after.segment,after.mode,after.frames],['a2','exact',[70]]);
  assert.deepEqual([ending.mode,ending.frames],['prior-only',[119]]);
  assert.throws(()=>time.sample(p,[56]),/half-open/);
  const cross=time.plan({...s,segments:[move('both','a',56,5,120)]});
  assert.equal(cross.state,'blocked'); assert.equal(cross.failure.sourceCut,70);
  const pretend=time.plan({...s,segments:[s.segments[0],{...s.segments[1],join:'flow'}]});
  assert.match(pretend.reason,/crosses a source jump or edit/);
});

test('reused footage yields separate inverse occurrences; a fractional source beat cannot invent a grid sample',()=>{
  const s={fps:24,sources:{a:{fps:24,frames:100}},segments:[move('first','a',32,10,26),move('repeat','a',16,10,26)]};
  let p=time.plan(s);
  const anchors=time.find(p,'a',15.5).matches.map(x=>x.atFrame);
  close(anchors[0],11);close(anchors[1],37.5);
  assert.deepEqual(p.cuts,[{atFrame:32,from:'first',to:'repeat'}]);
  p=time.plan({...s,beats:[{id:'door',segment:'repeat',atFrame:41,sourceFrame:15}]});
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  assert.equal(time.sample(p,[41]).rows[0].sourceFrame,15);
  assert.equal(time.find(p,'a',15).matches[1].atFrame,41);
  p=time.plan({...s,beats:[{id:'early',segment:'repeat',atFrame:40,sourceFrame:24},
    {id:'later',segment:'repeat',atFrame:42,sourceFrame:20}]});
  assert.equal(p.state,'blocked'); assert.match(p.reason,/repeat, reverse/);
});

test('flow refuses a rate discontinuity; wall clock copies and executable input are not accepted',()=>{
  const s={fps:24,sources:{a:{fps:24,frames:100}},segments:[move('first','a',24,0,24,1,1),
    {...move('second','a',24,24,48,1.6,1),join:'flow'}]};
  const p=time.plan(s); assert.equal(p.state,'blocked'); assert.match(p.reason,/rates disagree/);
  const q=time.plan({...s,segments:[s.segments[0],{...s.segments[1],join:'cut'}]});
  assert.equal(q.state,'planned');
  assert.throws(()=>time.sample(structuredClone(q),[0]),/original/);
  assert.throws(()=>time.find(p,'a',0),/original/);
  const bad={...s};Object.defineProperty(bad,'fps',{enumerable:true,get(){throw new Error('executed');}});
  assert.throws(()=>time.plan(bad),/not getters/);
});

test('real disconnected MCP turns the same authored source geometry into a retimed cut and a held proxy frame', {timeout:45_000},async()=>{
  const id='auteur-edit-time-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent'); process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'editTime.plan'})).content[0].text.includes(api[0].sig));
    const r=await call('run',{code:'const p=editTime.plan('+JSON.stringify(example)+');'+
      'const rows=editTime.sample(p,[0,48,96,107,132]).rows;'+
      'const frames=rows.map(r=>({atS:r.atS,poses:{panel:{pos:[r.source==="wide"?2.4*r.sourceS:0,-2,1.5]}}}));'+
      'const shot=playblast.sheet({view:{pos:[0,-8,2],target:[0,0,1.5],fov:48},attach:false,width:160,height:90,'+
      'boxes:{panel:{min:[-1,-.15,-1],max:[1,.15,1],pos:[0,-2,1.5]},sign:{min:[-.5,-.4,-.5],max:[.5,.4,.5],pos:[0,0,1.5]}},frames,focus:["sign"]});'+
      'const i=shot.palette.findIndex(x=>x[0]==="sign");'+
      'return {state:p.state,proxy:shot.state,hold:rows.slice(2,4).map(x=>x.sourceFrame),sources:rows.map(x=>x.source),'+
      'visible:shot.frames.map(f=>f.stats[i][1]),cut:p.cuts[0].atFrame,visual:shot.visualConfirmed,media:p.mediaVerdict};'});
    const t=r.content[0].text;
    assert.ok(!r.isError,t); assert.equal(r._meta.requests,0);
    const out=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(out.state,'planned');assert.equal(out.cut,132);
    assert.deepEqual(out.hold,[150,150]);assert.deepEqual(out.sources,['wide','wide','wide','wide','detail']);
    assert.ok(out.visible[1]>out.visible[0],JSON.stringify(out));
    assert.equal(out.visible[2],out.visible[3]); assert.equal(out.visible[4],0);
    assert.equal(out.visual,null); assert.equal(out.media,null);
  } finally { close(); }
});
