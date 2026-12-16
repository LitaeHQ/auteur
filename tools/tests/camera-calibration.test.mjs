import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/camera_calibration.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const {cam:{calibrateMarks:fit}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');
  return o[k];
}})).into;
const imageSize=[1280,900], degrees=Math.PI/180;
const camera={pos:[3.7,-8.25,2.4],rotDeg:[-8,12,25],fov:62.4,imageSize};
const reference=[
  [-2.4,8,-1.7],[2.5,7,1.8],[-1.8,11,2.3],[2.4,12,-2.5],[-3.4,9,1.2],[1,6,-1.1],
  [.2,10,2.7],[-2.2,12,-2.9],[1.3,9,.5],[-1,7,-.8],
];
const near=(x,y,t=.002)=>assert.ok(Math.abs(x-y)<t,x+' differs from '+y);
function worldOf(c,[x,y,z]) {
  const b=axesFromRotation(c.rotDeg);
  return c.pos.map((v,k)=>v+b.right[k]*x+b.forward[k]*y+b.up[k]*z);
}
function pixel(c,local) {
  const f=c.imageSize[1]/(2*Math.tan(c.fov*degrees/2));
  return [c.imageSize[0]/2+f*local[0]/local[1],c.imageSize[1]/2-f*local[2]/local[1]];
}
const marksFor=(c,cs,cut=8)=>cs.map((q,i)=>({
  id:'point'+i,world:worldOf(c,q),pixel:pixel(c,q),...(i<cut?{}:{role:'check'})
}));
const base=(extra={})=>({imageSize,marks:marksFor(camera,reference),
  prior:{pos:[4.1,-8.95,2.9],rotDeg:[-5,8,20],fov:68},...extra});
function check(c,d) {
  c.pos.forEach((v,i)=>near(v,d.pos[i]));
  c.rotDeg.forEach((v,i)=>near(v,d.rotDeg[i]));
  near(c.fov,d.fov);
}

test('recover translation, orientation including roll, and a different vertical lens from distinct held-out stage corners',()=>{
  const r=fit(base());
  assert.equal(r.state,'calibrated');
  check(r.camera,camera);
  assert.equal(r.fit.count,8);
  assert.equal(r.holdout.count,2);
  assert.equal(r.fit.worstPx,0);
  assert.equal(r.holdout.worstPx,0);
  assert.equal(r.search.notExhaustive,true);
  assert.ok(r.conditioning.mPerPx>0);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.executed,false);
  assert.equal(r.worldClearance,null);
});

test('withheld marks cannot fix training and prevent exporting a visually plausible camera',()=>{
  const s=base();
  s.marks.at(-1).pixel[0]+=18;
  const r=fit(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.reason,'holdout-reprojection');
  assert.equal(r.camera,null);
  assert.equal(r.fit.worstPx,0);
  assert.equal(r.holdout.worstPx,18);
  assert.equal(r.holdout.worstId,'point9');
});

test('keep a known supplied lens fixed rather than describing it as independently calibrated',()=>{
  const s=base({bounds:{fovDeg:0}});
  s.prior.fov=camera.fov;
  const r=fit(s);
  assert.equal(r.state,'calibrated');
  check(r.camera,camera);
  assert.equal(r.conditioning.fovDegPerPx,null);
  assert.equal(r.search.fixedFov,true);
});

test('a pole orientation stays an equivalent camera basis even when Euler roll and yaw couple',()=>{
  const upward={...camera,rotDeg:[90,40,-12]};
  const s=base({prior:{pos:camera.pos,rotDeg:[87,40,-10],fov:66},marks:marksFor(upward,reference)});
  const r=fit(s);
  assert.equal(r.state,'calibrated');
  const a=axesFromRotation(r.camera.rotDeg), b=axesFromRotation(upward.rotDeg);
  for(const name of ['right','forward','up']) for(let i=0;i<3;i++) near(a[name][i],b[name][i],.0001);
  assert.equal(r.holdout.worstPx,0);
});

test('bounded subpixel mark noise changes the estimate instead of inventing exact evidence',()=>{
  const s=base();
  for(const [i,m] of s.marks.entries()) {
    m.pixel[0]+=.5*Math.sin(i*1.7);
    m.pixel[1]+=.5*Math.cos(i*2.7);
  }
  const r=fit(s);
  assert.equal(r.state,'calibrated');
  assert.ok(r.fit.rmsPx>.1 && r.fit.worstPx<1.2);
  assert.ok(r.holdout.worstPx>0 && r.holdout.worstPx<2);
  assert.ok(Math.hypot(...r.camera.pos.map((v,i)=>v-camera.pos[i]))<.05);
});

test('an incorrect fit mark is not dropped or silently replaced with a held-out control',()=>{
  const s=base();
  s.marks[3].pixel[1]+=32;
  const r=fit(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.reason,'fit-reprojection');
  assert.equal(r.camera,null);
  assert.equal(r.fit.count,8);
  assert.equal(r.fit.worstId,'point3');
});

test('flat surveyed features and geometrically small image marks require better controls',()=>{
  const flat=base({marks:marksFor(camera,reference.map(([x,_,z])=>[x,10,z]))});
  let r=fit(flat);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'insufficient-three-dimensional-anchors');
  assert.equal(r.camera,null);
  const crowd=base({marks:marksFor(camera,reference.map(([x,y,z])=>[x*.07,y,z*.07])),
    limits:{minDepthFraction:.005}});
  r=fit(crowd);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'fit-marks-too-concentrated-in-frame');
});

test('a plausible pixel fit by itself does not clear poor chosen sensitivity limits',()=>{
  const r=fit(base({limits:{maxMPerPx:.0001}}));
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'unstable-local-projection');
  assert.equal(r.camera,null);
  assert.ok(r.conditioning.mPerPx>.0001);
  assert.equal(r.holdout.worstPx,0);
});

test('fits at a synthetic prior search edge and priors pointed away are not treated as recovered views',()=>{
  const s=base({prior:{pos:[...camera.pos],rotDeg:[...camera.rotDeg],fov:camera.fov+8},bounds:{fovDeg:8}});
  let r=fit(s);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'solution-on-search-boundary');
  s.prior={pos:[...camera.pos],rotDeg:[8,0,205],fov:70};
  r=fit(s);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'no-prior-start-with-positive-depth');
});

test('verify portable wire precision at narrow high-resolution close-up rather than using hidden extra digits',()=>{
  const c={pos:[.00051,.00051,-.00051],rotDeg:[.04351,.02651,.03251],fov:13.25051,imageSize:[7500,7500]};
  const coords=reference.map(([x,y,z])=>[x*.022,y*.105,z*.026]);
  const s={imageSize:c.imageSize,marks:marksFor(c,coords),
    prior:{pos:[0,0,0],rotDeg:[.05,.03,.03],fov:13.5},
    bounds:{positionM:.3,angleDeg:4,fovDeg:2},limits:{maxErrorPx:.05,maxHoldoutPx:.05}};
  const r=fit(s);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.reason,'portable-precision-exceeds-pixel-limit');
  assert.equal(r.fit.worstPx,0);
  assert.ok(r.portableErrors.fit.worstPx>.05);
  assert.equal(r.camera,null);
});

test('reject duplicated, malformed and accessor input without evaluating arbitrary user properties',()=>{
  const s=base();
  let called=0;
  Object.defineProperty(s.marks[1],'world',{get(){called++;throw Error('not accessible')}});
  assert.throws(()=>fit(s),/plain value/);assert.equal(called,0);
  const d=base();d.marks.at(-1).world=d.marks[0].world;
  assert.throws(()=>fit(d),/distinct world points/);
  const e=base();delete e.marks.at(-1).role;
  assert.throws(()=>fit(e),/2\.\.8 independent check/);
  assert.throws(()=>fit(base({imageSize:[100,100]})),/bounded raster/);
});

test('real disconnected camera recovery supplies a second view to triangulate a previously unmarked stage point',async()=>{
  const name='auteur-calibration-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?calibration');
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
    const help=await call('help',{goal:'cam.calibrateMarks'});
    assert.match(help.content[0].text,/Offline reverse projection/);
    const example=await run(api[0].example);
    assert.equal(example.state,'calibrated');
    assert.ok(example.holdout.worstPx<.01);
    // Synthetic bus-shelter: the new bracket for the map wasn't one of the
    // surveying controls. The other camera shifts right by three metres.
    const delta=axesFromRotation(camera.rotDeg).right.map(x=>3*x);
    const known={...camera,pos:camera.pos.map((v,i)=>v+delta[i])};
    const bracket=[.35,7,.25];
    const l=pixel(camera,bracket),r=pixel(known,[bracket[0]-3,bracket[1],bracket[2]]);
    const actual=worldOf(camera,bracket);
    const result=await run(`
      const fit=cam.calibrateMarks(${JSON.stringify(base())});
      if(!fit.camera) return fit;
      const anchor=landmarks.triangulate({views:{recovered:fit.camera,known:${JSON.stringify(known)}},
        marks:{bracket:{recovered:${JSON.stringify(l)},known:${JSON.stringify(r)}}}});
      return {fit,bracket:anchor.points.bracket};`);
    assert.equal(result.fit.state,'calibrated');
    assert.equal(result.bracket.state,'fitted');
    result.bracket.pos.forEach((x,i)=>near(x,actual[i]));
    const coords=Array.from({length:24},(_,i)=>[2.2*Math.sin(i*1.2),7+(i%7)*.8,2*Math.cos(i*.94)]);
    const dense=await run('return cam.calibrateMarks('+JSON.stringify(base({marks:marksFor(camera,coords,16)}))+')');
    assert.equal(dense.state,'calibrated');
    assert.equal(dense.fit.rows.length,16);
    assert.equal(dense.holdout.rows.length,8);
  } finally { close(); }
});
