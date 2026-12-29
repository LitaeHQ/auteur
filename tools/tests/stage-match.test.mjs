import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as makeLayout } from '../../mcp/lang/modules/set_layout.mjs';
import { install as makeRoute } from '../../mcp/lang/modules/blocking_routes.mjs';
import { install as makeMotion } from '../../mcp/lang/modules/stage_motion.mjs';
import { install as makeProxy } from '../../mcp/lang/modules/playblast.mjs';
import { install } from '../../mcp/lang/modules/stage_match.mjs';

const cfg={GtaError:Error};
const globals={setLayout:makeLayout(cfg).globals.setLayout,
  blocking:makeRoute({...cfg,globals:{}}).into.blocking,stage:makeMotion(cfg).globals.stage};
const match=install({...cfg,globals}).globals.stageMatch;
const model='mint_am_junction_box';
const bounds={min:[-.3,-.25,0],max:[.3,.25,.7]};
const mov=p=>[30-p[1],20+p[0],p[2]+2];
const pair=(from,check=false)=>({from,to:mov(from),...(check?{check}: {})});
const marks={apron:pair([0,0,1]),wing:pair([4,0,1]),rear:pair([0,3,1]),check:pair([4,3,1],true)};
const layout={
  anchors:{deck:{pos:[1,1,1],yawDeg:10},upper:{from:'deck',offset:[0,1,0]},spare:{pos:[0,2,1],yawDeg:-10}},
  assets:{crate:{model,source:'model',box:bounds}},
  props:{box:{asset:'crate',anchor:'upper',offset:[1,0,0],yawDeg:25},
    other:{asset:'crate',anchor:'spare',offset:[0,0,0],scale:1.1}},
  keepOut:{
    local:{anchor:'deck',offset:[-4,2,0],box:bounds},
    stale:{pos:[100,100,1],box:bounds},
  },
};
const motion={origin:[0,0,1],headingDeg:15,props:{prop:{model,offset:[0,-2,0],radiusM:.6}},
  beats:[{poses:{prop:{offset:[1,-2,0],yawDeg:60}}}],keepOut:[{pos:[-100,100,1],radiusM:1}]};
const route={
  origin:[0,0,1],headingDeg:-10,durationTicks:40,
  marks:{a:[-3,0],b:[3,0]},edges:[['a','b']],
  roles:{guest:{from:'a',to:'b',speedMps:2}},obstacles:[{min:[-1,2],max:[1,3]}],
};
const cameras={wide:{pos:[0,-6,3],target:[0,0,2],fov:48},
  rotated:{pos:[0,-6,3],rotDeg:[4,2,-20],fov:48}};
const bundle={layout:{spec:layout,anchor:'upper',worldKeepOut:{}},
  motion:{spec:motion,worldKeepOut:[]},route:{spec:route,obstacles:'carry'},views:cameras};
const close=(a,b,tol=1e-6)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<tol),JSON.stringify({a,b}));

test('fit a proper rigid level transform and reserve a separate never-fit check',()=>{
  const p=match.plan({marks});
  assert.equal(p.state,'matched');
  assert.equal(p.transform.yawDeg,90);
  assert.equal(p.transform.zOffsetM,2);
  assert.deepEqual(p.fit.map(r=>r.id),['apron','rear','wing']);
  assert.deepEqual(p.checks,[{id:'check',errorM:0,xyM:0,zM:0}]);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  const stale={...marks,check:{...marks.check,to:[28,24,3]}};
  const no=match.plan({marks:stale});
  assert.equal(no.reason,'held_out_residual');
  assert.equal(no.transform,undefined);
  assert.equal(no.hypotheses[0].worstFit.m,0);
  assert.throws(()=>match.transfer(no,bundle),/original matched/);
});

test('reject a mirrored layout, rescaled stage, unequal height change and duplicated or collinear marks',()=>{
  const remap=(fn)=>Object.fromEntries(Object.entries(marks).map(([k,r])=>[k,{...r,to:fn(r.from,k)}]));
  assert.equal(match.plan({marks:remap(([x,y,z])=>[x,-y,z])}).reason,'paired_marks_reverse_handedness');
  assert.equal(match.plan({marks:remap(p=>p.map((x,i)=>i===2?x:2*x))}).reason,'fit_residual');
  assert.equal(match.plan({marks:remap((p,k)=>[...mov(p).slice(0,2),mov(p)[2]+(k==='apron'?1:0)])}).reason,'fit_residual');
  assert.equal(match.plan({marks:{...marks,check:{...marks.wing,check:true}}}).reason,'marks_not_horizontally_separated');
  assert.equal(match.plan({marks:{apron:pair([0,0,1]),one:pair([1,0,2]),two:pair([2,0,3]),check:pair([0,2,1],true)}})
    .reason,'fit_marks_lack_spread');
});

test('an optional disputed fit mark may be omitted only with separated checks and unique exclusion',()=>{
  const asked={...marks,mid:pair([2,1,1]),odd:{...pair([3,5,1]),to:[22,24,1]}};
  assert.equal(match.plan({marks:asked}).state,'blocked');
  const p=match.plan({marks:asked,maxOutliers:1});
  assert.equal(p.state,'matched',JSON.stringify(p.hypotheses));
  assert.equal(p.disputed.id,'odd');
  assert.equal(p.fit.length,4);
  const noCheck=match.plan({marks:{...asked,check:{...asked.check,to:[34,25,4]}},maxOutliers:1});
  assert.equal(noCheck.state,'blocked');
  assert.throws(()=>match.plan({marks,maxOutliers:1}),/at least five/);
});

test('two plausible exclusions must not silently choose a stage orientation',()=>{
  const exact=(from,check=false)=>({from,to:[...from],...(check?{check}: {})});
  const m={a:exact([0,0,0]),b:exact([1.5,0,0]),c:exact([0,1.2,0]),d:exact([1.5,1.2,0]),
    east:{from:[20,0,0],to:[20,.8,0]},west:{from:[-20,0,0],to:[-20,.8,0]},check:exact([.67,-.55,0],true)};
  const p=match.plan({marks:m,maxFitM:.12,maxOutliers:1});
  assert.equal(p.state,'ambiguous',JSON.stringify(p.hypotheses));
  assert.equal(p.transform,undefined);
  assert.deepEqual(p.hypotheses.filter(x=>x.state==='supported').map(x=>x.excluded),['east','west']);
});

test('actual destination layout, motion, route, and camera drafts retain distances, yaw and beat timing',()=>{
  const p=match.plan({marks}), r=match.transfer(p,bundle);
  assert.equal(r.state,'planned',JSON.stringify(r.sections));
  const read=id=>match.draft(r,id).spec;
  const L=read('layout'), old=globals.setLayout.plan(layout), crafted=globals.setLayout.plan(L);
  for(const name of Object.keys(old.marks)) {
    close(crafted.marks[name].pos,mov(old.marks[name].pos));
    assert.equal(crafted.marks[name].scale,old.marks[name].scale);
    assert.ok(Math.abs(crafted.marks[name].headingDeg-(old.marks[name].headingDeg+90)%360)<1e-5);
  }
  assert.deepEqual(Object.keys(L.keepOut),['local']);
  const T=read('motion'), plan=globals.stage.motionPlan(T), from=globals.stage.motionPlan(motion);
  assert.equal(T.headingDeg,105);
  assert.deepEqual(T.keepOut,[]);
  close(plan.moves[0].poses.prop.pos,mov(from.moves[0].poses.prop.pos),.002);
  assert.equal(plan.duration,from.duration);
  const R=read('route'), routed=globals.blocking.routeCast(R), before=globals.blocking.routeCast(route);
  assert.equal(R.headingDeg,80);
  assert.deepEqual(R.obstacles,route.obstacles);
  assert.equal(routed.finishTick,before.finishTick);
  close(routed.routes.guest.keyframes[1].at,mov(before.routes.guest.keyframes[1].at));
  const cam=read('views');
  close(cam.wide.pos,mov(cameras.wide.pos));
  close(cam.wide.target,mov(cameras.wide.target));
  assert.deepEqual(cam.rotated.rotDeg,[4,2,70]);
  cam.wide.fov=115;
  assert.equal(read('views').wide.fov,48);
});

test('destination world keep-outs and local route replacements can block the whole attached draft',()=>{
  const p=match.plan({marks});
  const target=mov(globals.setLayout.plan(layout).marks.box.pos);
  const veto=match.transfer(p,{...bundle,layout:{...bundle.layout,worldKeepOut:{veto:{pos:target,box:bounds}}}});
  assert.equal(veto.state,'blocked');
  assert.equal(veto.sections.layout.firstConflict.keepOut,'veto');
  assert.equal(veto.sections.views.state,'planned');
  assert.throws(()=>match.draft(veto,'views'),/fully planned/);
  const localVeto=match.transfer(p,{route:{spec:route,obstacles:[{min:[-1,-1],max:[1,1]}]}});
  assert.equal(localVeto.state,'blocked');
  assert.equal(localVeto.sections.route.obstacles,'destination-local');
  assert.throws(()=>match.transfer(p,{layout:{spec:layout,anchor:'deck'}}),/explicit destination/);
  assert.throws(()=>match.transfer(p,{motion:{spec:motion}}),/explicit destination/);
  assert.throws(()=>match.transfer(p,{route:{spec:route}}),/destination-local/);
  assert.throws(()=>match.transfer({...p},bundle),/original matched/);
  const packet=match.transfer(p,{views:cameras});
  assert.throws(()=>match.draft({...packet},'views'),/original fully/);
});

test('co-moving the set and a camera preserves each labeled pixel in the synthetic preview',()=>{
  const p=match.plan({marks}), out=match.transfer(p,bundle);
  const layout2=match.draft(out,'layout').spec, view2=match.draft(out,'views').spec.wide;
  const s={images:[]}, preview=makeProxy({...cfg,globals:{},s}).globals.playblast.sheet;
  function show(spec,view) {
    const plan=globals.setLayout.plan(spec);
    const boxes=Object.fromEntries(Object.entries(plan.marks).map(([id,b])=>[id,
      {pos:b.pos,rotDeg:b.box.frame.rot,min:b.box.min,max:b.box.max}]));
    return preview({boxes,view,frames:[{atS:0}]});
  }
  const a=show(layout,cameras.wide), b=show(layout2,view2);
  assert.deepEqual(b.frames,a.frames);
  assert.equal(s.images[0].data,s.images[1].data);
  assert.equal(b.visualConfirmed,null);
});

test('real disconnected MCP turns reconstructed destination marks into a new set and camera preview',{timeout:300000},async()=>{
  const n='stage-match-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  const views={left:{pos:[26,10,3],rotDeg:[0,0,0],fov:90,imageSize:[1000,1000]},
    right:{pos:[34,10,3],rotDeg:[0,0,0],fov:90,imageSize:[1000,1000]}};
  const observed=Object.fromEntries(Object.entries(marks).map(([id,r])=>[id,
    Object.fromEntries(Object.entries(views).map(([name,{pos}])=>{
      const [x,y,z]=r.to.map((v,k)=>v-pos[k]);
      return [name,[500+500*x/y,500-500*z/y]];
    }))]));
  try {
    assert.match((await client.call('help',{goal:'stageMatch.plan'})).content[0].text,/maxCheckM/);
    const q=await client.call('run',{code:`
    const seen=landmarks.triangulate({views:${JSON.stringify(views)},marks:${JSON.stringify(observed)}});
    const marks=${JSON.stringify(marks)};
    for(const id of Object.keys(marks)) marks[id].to=seen.points[id].pos;
    const m=stageMatch.plan({marks});
    const r=stageMatch.transfer(m,${JSON.stringify(bundle)});
    const view=stageMatch.draft(r,"views").spec.wide;
    const L=setLayout.plan(stageMatch.draft(r,"layout").spec);
    const boxes=Object.fromEntries(Object.entries(L.marks).map(([id,b])=>[id,{pos:b.pos,rotDeg:b.box.frame.rot,min:b.box.min,max:b.box.max}]));
    const preview=playblast.sheet({boxes,view,frames:[{atS:0}]});
    return [seen.state,m.state,m.transform.yawDeg,r.state,L.state,preview.source,preview.image,r.visualConfirmed];
    `});
    const msg=q.content.find(c=>c.type==='text').text;
    assert.equal(!!q.isError,false,msg);
    assert.equal(q._meta.requests,0);
    assert.match(msg,/=> \["fitted","matched",90,"planned","planned","supplied-proxy",1,null\]/);
    assert.equal(q.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1);
  } finally {client.close();}
});
