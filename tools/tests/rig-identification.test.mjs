import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install,api} from '../../mcp/lang/modules/rig_identify.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const {rig:{identify}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}})).into;
const base=(frames,extra={})=>({frames,part:'part',checks:[4,5],...extra});
const degrees=Math.PI/180, caps=['right','forward','up'];
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), norm=a=>mul(a,1/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const turn=(v,axis,t)=>add(add(mul(v,Math.cos(t*degrees)),mul(cross(axis,v),Math.sin(t*degrees))),mul(axis,dot(v,axis)*(1-Math.cos(t*degrees))));
const by=(b,v)=>add(add(mul(b.right,v[0]),mul(b.forward,v[1])),mul(b.up,v[2]));
const rotate=(b,axis,t)=>Object.fromEntries(caps.map(k=>[k,turn(b[k],axis,t)]));
const basis=(b,q)=>Object.fromEntries(caps.map(k=>[k,by(b,q[k])]));
const near=(x,y,e=.002)=>assert.ok(Math.abs(x-y)<e,x+' differs from '+y);
function angles(b) {
  const pitch=Math.asin(Math.max(-1,Math.min(1,b.forward[2])));
  return [pitch/degrees,Math.atan2(-b.right[2],b.up[2])/degrees,Math.atan2(-b.forward[0],b.forward[1])/degrees];
}
function hinge(values,{axis=[0,0,1],p=[1,0,.5],c=[0,0,0],rest=[0,0,0],parent=false}={}) {
  const u=norm(axis);
  return values.map((value,i)=>{
    const at=i*200, b=rotate(axesFromRotation(rest),u,value), l=add(c,turn(sub(p,c),u,value));
    if(!parent) return {startMs:at,endMs:at+10,poses:{part:{pos:l,rotDeg:angles(b)}}};
    const sup={pos:[10+.6*i,20-.25*i,3+1.1*i],rotDeg:[4*i,15-i,40+8*i]}, q=axesFromRotation(sup.rotDeg);
    return {startMs:at,endMs:at+10,poses:{support:sup,part:{pos:add(sup.pos,by(q,l)),rotDeg:angles(basis(q,b))}}};
  });
}
function slide(values,{axis=[1,0,0],p=[.1,.2,.3],rest=[0,0,0]}={}) {
  const a=norm(axis);
  return values.map((v,i)=>({startMs:i*200,endMs:i*200+9,poses:{part:{pos:add(p,mul(a,v)),rotDeg:[...rest]}}}));
}

test('identify a tilted hinge in a moving parent frame rather than mistaking world travel for sliding',()=>{
  const values=[0,28,66,95,-16,48], axis=[0,.6,.8], p=[1,1.3,1.4], c=[.12,.2,.3], rest=[18,11,26];
  const frames=hinge(values,{axis,p,c,rest,parent:true});
  const r=identify(base(frames,{parent:'support'}));
  assert.equal(r.state,'identified');
  assert.equal(r.mechanism,'hinge');
  assert.equal(r.envelope.coordinates,'supplied-parent-frame');
  const gauged=add(c,mul(axis,dot(sub(p,c),axis)));
  r.rigPart.joint.pivot.forEach((v,i)=>near(v,gauged[i]));
  assert.deepEqual(r.rigPart.joint.axis,axis);
  assert.deepEqual(r.rigPart.rotDeg,rest);
  assert.deepEqual(r.rigPart.offset,p);
  assert.equal(r.pivotGauge,'closest-axis-line-point-to-rest-origin');
  assert.equal(r.rows[5].value,48);
  assert.equal(r.rows[5].role,'check');
  assert.ok(r.models.hinge.holdout.maxPositionM<.001);
  assert.equal(r.models.hinge.holdout.maxRotationDeg,0);
  assert.equal(r.worldClearance,null);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.executed,false);
});

test('identify a tilted slider with fixed orientation and signed displacement about the rest mark',()=>{
  const frames=slide([0,.27,.54,1.1,-.15,.42],{axis:[.6,0,.8],rest:[10,8,7]});
  const r=identify(base(frames));
  assert.equal(r.state,'identified');
  assert.deepEqual(r.rigPart,{offset:[.1,.2,.3],rotDeg:[10,8,7],joint:{kind:'slider',axis:[.6,0,.8]}});
  assert.equal(r.pivotGauge,null);
  assert.equal(r.valueUnits,'metres');
  assert.equal(r.rows.at(-2).value,-.15);
  assert.equal(r.models.slider.holdout.maxPositionM,0);
  assert.equal(r.models.hinge.reason,'insufficient-fit-excursion');
});

test('hold-out departure cannot be fitted away or promoted to an accepted hinge',()=>{
  const frames=hinge([0,24,48,72,16,61]);
  frames[5].poses.part.pos[2]+=.2;
  const r=identify(base(frames));
  assert.equal(r.state,'blocked');
  assert.equal(r.rigPart,null);
  assert.deepEqual(r.models.hinge.firstMismatch,{index:5,role:'check',positionM:.2,rotationDeg:0});
  assert.equal(r.models.hinge.reason,'holdout-residual');
  assert.equal(r.models.hinge.fit.maxPositionM,0);
});

test('screw-like translation plus turning fits neither rigid single-axis slider nor hinge',()=>{
  const r=identify(base(hinge([0,24,48,72,16,61]).map((v,i)=>({...v,poses:{part:{
    ...v.poses.part,pos:add(v.poses.part.pos,[0,0,i*.16])
  }}}))));
  assert.equal(r.state,'blocked');
  assert.equal(r.models.hinge.reason,'fit-residual');
  assert.equal(r.rigPart,null);
});

test('static, repetitious held-out or near half-turn reads cannot support a portable mechanism',()=>{
  let t=identify(base(slide([0,0,0,0,0,0])));
  assert.equal(t.state,'inconclusive');
  assert.equal(t.models.slider.reason,'insufficient-fit-excursion');
  t=identify(base(hinge([0,24,48,72,35,35])));
  assert.equal(t.state,'inconclusive');
  assert.equal(t.models.hinge.reason,'insufficient-distinct-heldout-poses');
  t=identify(base(hinge([0,24,50,180,25,61])));
  assert.equal(t.models.hinge.reason,'ambiguous-angular-branch');
  assert.equal(t.rigPart,null);
});

test('an orientation-displaced hinge origin can sit exactly on its own axis',()=>{
  const t=identify(base(hinge([0,24,48,72,16,61],{p:[0,0,.7]})));
  assert.equal(t.state,'identified');
  assert.deepEqual(t.rigPart.joint.pivot,[0,0,.7]);
  assert.equal(t.models.hinge.holdout.maxPositionM,0);
});

test('loose limits that let both models fit leave mechanism undecided',()=>{
  const t=identify(base(hinge([0,6,12,17,5,14],{p:[.12,0,.5]}),{
    limits:{positionM:.02,rotationDeg:20,minSlideM:.02,minHingeDeg:4,maxPivotMPerM:8}
  }));
  assert.equal(t.state,'inconclusive');
  assert.equal(t.reason,'both-models-compatible');
  assert.equal(t.rigPart,null);
});

test('a rival that fits numerically but lacks distinct held-out travel does not become disproven',()=>{
  const t=identify(base(hinge([0,6,12,17,7,11],{p:[.12,0,.5]}),{
    limits:{positionM:.02,rotationDeg:20,minSlideM:.02,minHingeDeg:4,maxPivotMPerM:8}
  }));
  assert.equal(t.state,'inconclusive');
  assert.equal(t.reason,'alternate-needs-disambiguation');
  assert.equal(t.models.hinge.state,'compatible');
  assert.equal(t.models.slider.reason,'insufficient-distinct-heldout-poses');
  assert.equal(t.rigPart,null);
});

test('unobservable pivot and public wire precision each withhold a model instead of loosening a threshold',()=>{
  let t=identify(base(hinge([0,24,48,72,16,61]),{limits:{maxPivotMPerM:.2}}));
  assert.equal(t.models.hinge.reason,'unstable-hinge-pivot');
  t=identify(base(slide([0,.27,.54,1.1,-.15,.42],{axis:[1,0,0],p:[.12349,.23449,.34549]}),
    {limits:{positionM:.0001}}));
  assert.equal(t.models.slider.reason,'portable-precision-exceeds-pose-limit');
  assert.equal(t.models.slider.raw.fit.maxPositionM,0);
  assert.ok(t.models.slider.portable.fit.maxPositionM>.0001);
  assert.equal(t.rigPart,null);
});

test('missing samples, long brackets, and callback-like input cannot acquire joint evidence',()=>{
  const a=hinge([0,24,48,72,16,61],{parent:true});
  delete a[1].poses.support;
  let t=identify(base(a,{parent:'support'}));
  assert.equal(t.reason,'missing-reference-pose');
  assert.equal(t.problemRow,1);
  const b=hinge([0,24,48,72,16,61]);b[1].endMs+=100;
  t=identify(base(b));
  assert.equal(t.reason,'wide-read-bracket');
  let accessed=0;
  Object.defineProperty(b[0],'poses',{get(){accessed++;throw Error('not accessible')}});
  assert.throws(()=>identify(base(b)),/plain value/);assert.equal(accessed,0);
  assert.throws(()=>identify(base(a,{parent:'part'})),/distinct valid/);
});

test('paged observations retain explicit fit/check indices and do not invent key times',()=>{
  const r=identify(base(slide(Array.from({length:40},(_,i)=>i/30)),{checks:[20,24,38],start:19,limit:8}));
  assert.equal(r.state,'identified');
  assert.deepEqual(r.rows.filter(x=>x.role==='check').map(x=>x.index),[20,24]);
  assert.equal(r.next,27);
  assert.equal(r.rows[0].atMs,undefined);
});

test('real disconnected holdout-tested geometry becomes a rig draft and a predicted part becomes a camera target',async()=>{
  const name='auteur-identify-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?rig-identification');
  async function run(code) {
    const result=await call('run',{code});
    const text=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    const help=await call('help',{goal:'rig.identify'});
    assert.match(help.content[0].text,/Infer one rigid hinge or slider/);
    assert.equal((await run(api[0].example)).state,'identified');
    const vv=[0,25,56,85,12,62];
    const spec=base(hinge(vv,{p:[1.2,.3,.2],c:[.2,.3,.2],parent:true}),{parent:'support'});
    const found=await run('return rig.identify('+JSON.stringify(spec)+')');
    const built=await run(`
      const found=${JSON.stringify(found)};
      const box={min:[-.1,-.1,-.1],max:[.1,.1,.1]};
      const design={anchor:{origin:[3,0,0],headingDeg:90},parts:{valance:{...found.rigPart,model:"test_valance",box}},
        keys:[{at:0,values:{valance:0}},{at:2,values:{valance:found.rows[5].value}}]};
      const out=rig.plan(design);
      const before=rig.at(out,0).parts.valance,after=rig.at(out,2).parts.valance;
      const cover=coverage.edit({boxes:{valance:box},views:[{pos:[0,-6,2],target:[2,1,1],fov:48}],
        duration:2,beats:[{at:0,roles:["valance"],poses:[{valance:before},{valance:after}]}]});
      return [out.state,after.pos,cover.state];`);
    assert.equal(built[0],'planned');
    assert.equal(built[2],'planned');
    built[1].forEach((v,i)=>near(v,[2.7-Math.sin(62*degrees),.2+Math.cos(62*degrees),.2][i]));
  } finally { close(); }
});
