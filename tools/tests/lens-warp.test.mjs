import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/lens_warp.mjs';

const lw=install({GtaError:Error}).globals.lensWarp,rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));
const view={pos:[0,0,0],rotDeg:[0,0,0],fov:90,size:[1000,1000]};
const pattern=[[-4,-3],[5,-3],[-1,2],[-7,6],[3,4],[-6,0],[7,6],[-3,1]];
const fitParams={maxFitPx:.2,maxCheckPx:.2};
const good=[-.18,.04];
const centered=[.5,.5];

function rotate(p,k,angle) {
  const a=(k+1)%3,b=(k+2)%3,c=Math.cos(angle*rad),s=Math.sin(angle*rad),q=[...p];
  q[a]=p[a]*c-p[b]*s;q[b]=p[a]*s+p[b]*c;return q;
}
const fromCam=(v,[x,y,z])=>rotate(rotate(rotate(v,1,y),0,x),2,z);
const plus=(a,b)=>a.map((v,i)=>v+b[i]);

// Independent algebra, not the projection exported by the fit module.
// Use variable depth so these fixtures can also support 3D camera fitting.
function mark(v,name,[x,z],i,k) {
  const w=v.size[0],h=v.size[1],cx=(v.opticalCenter??centered)[0]*w,cy=(v.opticalCenter??centered)[1]*h;
  const q=(x*x+z*z)/(100*(w*w/h/h+1));
  const scale=1+k[0]*q+k[1]*q*q,depth=7+i*.5;
  return {id:name+i,view:name,world:plus(v.pos,fromCam([x*depth/10,depth,z*depth/10],v.rotDeg)),
    pixel:[cx+x*h/20*scale,cy-z*h/20*scale],use:i<6?'fit':'check'};
}
const mk=(v,name,k,pts=pattern)=>pts.map((xy,i)=>mark(v,name,xy,i,k));
const spec=(k=good)=>({views:{stage:view},marks:mk(view,'stage',k),...fitParams});

test('one/two-term chooser fits only the training marks and preserves interpretable errors',()=>{
  let p=lw.fit(spec()),opts=spec([0,0]);
  assert.equal(p.state,'fitted');assert.equal(p.model.id,'k1k2');
  near(p.model.k1,-.18);near(p.model.k2,.04);
  near(p.model.invertibility.minSlope,.66);
  assert.deepEqual(p.candidates.map(c=>c.id),['ideal','k1','k1k2']);
  assert.ok(p.checks.maxPx<1e-8);
  assert.equal(lw.fit(opts).model.id,'ideal');
  assert.equal(lw.fit(spec([.074,0])).model.id,'k1');
  opts=spec();
  const old=opts.marks[7].pixel;
  opts.marks[7].pixel=[old[0],old[1]+8];
  p=lw.fit(opts);
  assert.equal(p.state,'blocked');assert.equal(p.issues[0].why,'withheld-pixel-mismatch');
  assert.equal(p.issues[0].mark,'stage7');assert.equal(p.selectedBeforeChecks,'k1k2');
  assert.equal(p.model,undefined);
});

test('holdout does not choose a stronger lens even if that would pass',()=>{
  const p=lw.fit({...spec(),maxFitPx:.6,maxCheckPx:.005});
  assert.equal(p.state,'blocked');
  assert.equal(p.selectedBeforeChecks,'k1');
  assert.deepEqual(p.candidates.map(c=>c.id),['ideal','k1']);
  assert.equal(p.issues[0].why,'withheld-pixel-mismatch');
});

test('shared profile from translated/rotated views transfers across equal-aspect raster sizes',()=>{
  const other={...view,pos:[12,-3,8],rotDeg:[13,-12,128],size:[800,800],opticalCenter:[.53,.47]};
  const input={views:{stage:view,other},marks:[...mk(view,'stage',good),...mk(other,'other',good)],...fitParams};
  const p=lw.fit(input);
  assert.equal(p.state,'fitted');near(p.model.k1,good[0]);near(p.model.k2,good[1]);
  assert.equal(p.coverage.length,2);
  assert.ok(p.model.domainRadius>1&&p.model.supportRadius<.8);
  const target={...other,rotDeg:[23,37,48],pos:[-12,9,3],size:[1280,1280]};
  for(let n=0;n<100;n++){
    const xy=[7*Math.cos(n)*Math.cos(n*.1),7*Math.sin(n)*Math.cos(n*.2)];
    const m=mark(target,'novel',xy,0,good);
    const q=lw.project(p,target,[m.world]).rows[0];
    assert.equal(q.state,'modeled');equalPair(q.pixel,m.pixel);
    const r=lw.rectify(p,target,[m.pixel]).rows[0];
    equalPair(r.ideal,q.ideal);near(r.radius,q.radius);
  }
  assert.throws(()=>lw.project(p,{...target,size:[1280,960]},[[0,5,0]]),/aspect/);
  assert.throws(()=>lw.project(p,{...target,fov:50},[[0,5,0]]),/vertical fov/);
  assert.throws(()=>lw.project(p,{...target,opticalCenter:[.7,.5]},[[0,5,0]]),/larger/);
});

test('sensor radius is invertible through validated range but is not all independently witnessed',()=>{
  const p=lw.fit(spec());
  const r=lw.project(p,view,[[0,7,0],[8.8,10,8.8],[0,-3,0],[230,10,0]]);
  assert.equal(r.rows[0].radialCoverage,'within-witness-radius');assert.equal(r.rows[0].radius,0);
  assert.equal(r.rows[1].radialCoverage,'beyond-witness-radius');
  assert.deepEqual(r.rows.slice(2).map(x=>x.reason),['depth','radius']);
  const q=lw.rectify(p,view,[[500,500],r.rows[1].pixel,[999,999]]);
  assert.deepEqual(q.rows[0].ideal,[500,500]);
  equalPair(q.rows[1].ideal,r.rows[1].ideal);
  assert.equal(q.rows[2].reason,'distorted-radius');
});

test('fit refuses a fold at an interior radius even when slopes at disk ends are positive',()=>{
  const k=[-1.2,.65];
  assert.ok(1+3*k[0]+5*k[1]>0);
  const p=lw.fit({...spec(k),maxFitPx:.001,maxCheckPx:.001});
  assert.equal(p.state,'blocked');assert.equal(p.candidates[2].id,'k1k2');
  assert.equal(p.candidates[2].why,'noninvertible-or-unsupported-gain');
  assert.ok(p.candidates[2].minSlope<.01);
});

test('checks must see edge and distinct rays, and cannot be forged by mutating a copy',()=>{
  const input=spec(),p=lw.fit(input),b=lw.project(p,view,[[5,10,3]]);
  p.model.k1=-9;input.marks[0].pixel[0]=0;
  assert.deepEqual(lw.project(p,view,[[5,10,3]]),b);
  assert.throws(()=>lw.project({...p},view,[[0,5,0]]),/original fitted/);
  assert.throws(()=>lw.rectify(p,view,[[0,1e15]]),/bounded/);
  const goodSpec=spec(),clone=structuredClone(goodSpec),m=clone.marks[0];
  clone.marks[6].world=m.world.map(x=>2*x);
  assert.throws(()=>lw.fit(clone),/duplicates an ideal ray/);
  const short=spec();
  short.marks[6]=mark(view,'stage',[1,-1],6,good);
  assert.equal(lw.fit(short).issues[0].why,'insufficient-independent-edge-marks');
});

test('validation only reads data and does not invoke other supplied behavior',()=>{
  let called=false;
  const s=spec();
  Object.defineProperty(s.marks[0],'pixel',{get(){called=true;return [10,10];}});
  assert.throws(()=>lw.fit(s),/data fields/);
  const a=spec();
  Object.defineProperty(a.marks[0].world,0,{get(){called=true;return 0;}});
  assert.throws(()=>lw.fit(a),/bounded coordinates/);
  const b=spec();
  b.marks=new Proxy(b.marks,{get(){called=true;return null;}});
  assert.throws(()=>lw.fit(b),/6..64/);
  assert.equal(called,false);
});

test('real disconnected MCP: rectify a new set of marks before pose recovery',async()=>{
  const n='auteur-warp-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const fitInput=spec();
    const reality={...view,pos:[.6,-.5,.3],rotDeg:[4,-3,-5],size:[1200,1200]};
    const points=pattern.map((v,i)=>mark(reality,'capture',v,i,good));
    const prior={pos:[.4,-.3,.5],rotDeg:[2,-4,-4],fov:90};
    const args={imageSize:reality.size,prior,bounds:{fovDeg:0},limits:{maxErrorPx:.35,maxHoldoutPx:.35}};
    const r=await call('run',{code:`
      const p=lensWarp.fit(${JSON.stringify(fitInput)});
      const marks=${JSON.stringify(points.map(m=>({id:m.id,world:m.world,pixel:m.pixel,role:m.use})))};
      const setup=${JSON.stringify(args)};
      const lensView={...setup.prior,size:setup.imageSize};
      const corrected=lensWarp.rectify(p,lensView,marks.map(m=>m.pixel));
      const raw=cam.calibrateMarks({...setup,marks});
      const rect=cam.calibrateMarks({...setup,marks:marks.map((m,i)=>({...m,pixel:corrected.rows[i].ideal}))});
      return {model:p.model.id,raw:raw.state,rect:rect.state,camera:rect.camera,checks:p.checks.maxPx};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.equal(q.model,'k1k2');
    assert.notEqual(q.raw,'calibrated');
    assert.equal(q.rect,'calibrated',msg);
    equalPair(q.camera.pos,reality.pos,.0011);equalPair(q.camera.rotDeg,reality.rotDeg,.0011);
    near(q.checks,0,.001);
  } finally {close();}
});
