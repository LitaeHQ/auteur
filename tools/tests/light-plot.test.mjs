import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/light_plot.mjs';

const lp=install({GtaError:Error}).globals.lightPlot;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const point=(pos=[0,0,0],normal=[0,-1,0],albedo=[1,1,1],ambient=[0,0,0])=>({pos,normal,albedo,ambient});
const lamp=(center=[0,-2,0],normal=[0,1,0],sizeM=[1,1],rgb=[1,1,1])=>({center,normal,right:[1,0,0],sizeM,rgb});
const lit=min=>({min:[min,min,min],max:[2,2,2]});
const z=[0,0,0];
const box=(pos,min,max,rot=z)=>({frame:{pos,rot},min,max});
const basic=()=>({patches:{face:point()},
  fixtures:{key:{draw:1,levels:[0,.5,1],options:{main:lamp()}}},
  targets:{face:lit(.1)}});
const get=(p,r='face',k='main')=>lp.response(p,'key',k,r);

test('finite Lambertian response approximately follows inverse square and matte linear tint',()=>{
  const s=basic();s.patches.far=point([0,2,0],[0,-1,0],[.5,.3,.2]);
  s.fixtures.key.options.main=lamp([0,-2,0],[0,1,0],[.02,.02],[4,8,2]);
  const p=lp.plan(s),a=get(p).fine.rgb,b=get(p,'far').fine.rgb;
  a.forEach((v,i)=>near(v,.0004*[4,8,2][i]/4,5e-8));
  b.forEach((v,i)=>near(v,.0004*[4,8,2][i]*[.5,.3,.2][i]/16,5e-8));
  assert.equal(p.state,'blocked');assert.equal(p.nearMiss.why,'rgb-low');
  assert.equal(get(p).fine.clear,49);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('wrong face side and wrong lamp side contribute zero, distinctly from shadow blockage',()=>{
  const s=basic();s.patches.back=point([0,0,0],[0,1,0]);
  s.fixtures.key.options.backward=lamp([0,-2,0],[0,-1,0]);
  const p=lp.plan(s);
  assert.equal(p.state,'planned');assert.equal(p.choice.key.option,'main');
  for(const [role,id] of [['back','main'],['face','backward']]){
    const q=get(p,role,id).fine;
    assert.equal(q.clear,0);assert.equal(q.shadowed,0);assert.equal(q.backfacing,49);
    assert.deepEqual(q.rgb,[0,0,0]);
  }
});

test('a baffle blocks one authored lighting mark; the route around it uses the next stock placement',()=>{
  const s=basic();s.targets.face=lit(.06);
  s.fixtures.key.options.side=lamp([1.5,-2,0]);
  s.blockers={screen:box([0,-1,0],[-.4,-.01,-.4],[.4,.01,.4],[0,0,15])};
  const p=lp.plan(s);
  assert.equal(p.state,'planned');assert.equal(p.choice.key.option,'side');
  assert.equal(get(p).fine.shadowed,49);
  assert.equal(get(p,'face','side').fine.shadowed,0);
  assert.ok(p.patches.face.range[0][0]>=.06);
});

test('an emitter strip visible in a coarse grid but shadowed in a finer grid cannot pass the narrow band',()=>{
  const s=basic();s.samples=2;
  s.fixtures.key.levels=[0,1];
  s.blockers={slat:box([0,-1,0],[-.023,-.01,-.3],[.023,.01,.3])};
  let p=lp.plan(s),q=get(p);
  assert.equal(q.coarse.shadowed,0);assert.equal(q.fine.shadowed,5);
  assert.ok(q.coarse.rgb[0]>q.fine.rgb[0]);
  s.targets.face=lit((q.coarse.rgb[0]+q.fine.rgb[0])/2);
  p=lp.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.rejections['rgb-low'],2);
  assert.ok(p.nearMiss.margin<0);
});

test('search chooses lowest eligible draw and conservatively rejects unknown zero contrast denominator',()=>{
  const s=basic(),ok=lp.plan(s);
  assert.equal(ok.choice.key.level,.5);
  assert.equal(ok.draw,.5);
  const b=lp.plan({...s,maxDraw:.49});
  assert.equal(b.state,'blocked');assert.ok(b.rejections.draw>=2);
  s.patches.dark=point([0,0,0],[0,1,0]);
  s.contrast=[{bright:'face',dark:'dark',ratio:[2,10]}];s.targets={};
  const p=lp.plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.nearMiss.why,'contrast-undefined');
});

test('unsupported near/overscale options fail closed and retain the independent trace',()=>{
  const s=basic();
  s.fixtures.key.options.tooClose=lamp([0,-.02,0]);
  s.fixtures.key.options.hot=lamp([0,-2,0],[0,1,0],[1,1],[90,90,90]);
  const p=lp.plan(s);
  assert.equal(p.state,'planned');assert.equal(p.choice.key.option,'main');
  assert.deepEqual(new Set(p.excluded.map(x=>x.why)),new Set(['receiver-too-close-to-emitter','response-outside-cue-range']));
  assert.equal(get(p,'face','tooClose').state,'excluded');
  const q=get(p);q.full[0][0]=200;p.cueModel.fixtures.key.full.face[0]=100;
  assert.ok(get(p).full[0][0]<1);
  assert.throws(()=>get({...p}),/original/);
});

test('malformed scene data and accessor properties are refused without invoking them',()=>{
  const t=basic();t.fixtures.key.levels=[.5,1];
  assert.throws(()=>lp.plan(t),/start at zero/);
  const a=basic(),b=basic();a.patches.face.normal=z;
  assert.throws(()=>lp.plan(a),/nonzero/);
  let ran=false;
  Object.defineProperty(b.patches.face,'pos',{get(){ran=true;return z;}});
  assert.throws(()=>lp.plan(b),/data fields/);assert.equal(ran,false);
});

test('real disconnected MCP turns geometry-derived lighting into a protected dimmer cue',async()=>{
  const n='auteur-light-plot-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='lightPlot.plan').example.replace('return p','');
    const r=await call('run',{code:src+`
      const cue=lightCue.plan({...p.cueModel,durationS:4,maxDraw:p.maxDraw,
        protect:{wall:{min:[0,0,0],max:[.09,.09,.09]}},
        beats:[{id:"reveal",fromS:1.5,toS:2.5,patches:{face:{min:[.12,.10,.08],max:[.24,.22,.2]}}}]});
      const hold=lightCue.frame(cue,2);
      const control=lightCue.frame(cue,0);
      return {plan:p.state,rig:p.choice,patch:p.patches.face.fine,hold,control,
        visual:p.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);
    assert.equal(q.plan,'planned');assert.equal(q.rig.key.option,'frontal');
    assert.equal(q.rig.key.level,.5);assert.equal(q.hold.levels.key,.5);
    assert.equal(q.control.levels.key,0);
    near(q.hold.patches.face.linearRGB[0],q.patch[0],.001);
  } finally {close();}
});
