import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install, checks } from '../../mcp/lang/modules/landmarks.mjs';
import { axesFromRotation, toLocal } from '../../mcp/lang/modules/spatial.mjs';

const {landmarks}=install({GtaError:Error}).globals;
const camera=(x=0,y=0,z=1)=>({pos:[x,y,z],rotDeg:[0,0,0],fov:90,imageSize:[1000,1000]});
const viewPair={left:camera(-2),right:camera(2)}, point=[0,10,1];
const pix=(c,p)=>{
  const loc=toLocal({pos:c.pos,...axesFromRotation(c.rotDeg)},p), f=c.imageSize[1]/(2*Math.tan(c.fov*Math.PI/360));
  return [c.imageSize[0]/2+f*loc[0]/loc[1],c.imageSize[1]/2-f*loc[2]/loc[1]];
};
const observations=(cameras,p)=>Object.fromEntries(Object.entries(cameras).map(([v,c])=>[v,pix(c,p)]));
const base={views:viewPair,marks:{pivot:observations(viewPair,point)}};
const claims=r=>{
  assert.equal(r.source,'supplied');assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);assert.equal(r.worldClearance,null);assert.equal(r.semanticVerdict,null);
};

test('separated calibrated images establish a geometrically consistent supplied world landmark',()=>{
  const r=landmarks.triangulate(base);
  claims(r);
  assert.equal(r.state,'fitted');
  assert.deepEqual(r.points.pivot.pos,point);
  assert.equal(r.points.pivot.support,2);
  assert.ok(r.rows[0].angleDeg>20);
  assert.ok(r.rows[0].linearizedMPerPx>0);
  assert.deepEqual(r.rows[0].views.map(s=>s.reprojected),[[600,500],[400,500]]);
  assert.ok(r.rows[0].views.every(s=>s.used&&s.depthM===10&&s.errorPx===0));
});

test('different lenses, image sizes, rolled cameras, and a no-roll look-at all share world coordinates',()=>{
  const views={
    a:{...camera(0,20,4),rotDeg:[-4,9,-74],fov:55,imageSize:[1920,1080]},
    b:{...camera(20,1,1),rotDeg:[4,-12,-12],fov:72,imageSize:[1080,1920]},
    c:{...camera(10,18,3),target:[25,30,3],fov:60,imageSize:[1600,900]},
  };
  delete views.c.rotDeg;
  const point=[25,30,3];
  const marks={fixed:{a:pix(views.a,point),b:pix(views.b,point),c:[800,450]}};
  const r=landmarks.triangulate({views,marks});
  assert.equal(r.state,'fitted');
  assert.deepEqual(r.points.fixed.pos,point);
  assert.equal(r.points.fixed.worstPx,0);
});

test('near-identical cameras, insufficient ray angle and unstable depth cannot guess a world point',()=>{
  const close={left:camera(),right:camera(.01)};
  const baseline=landmarks.triangulate({views:close,marks:{p:observations(close,point)}});
  assert.equal(baseline.points.p.reason,'insufficient-baseline');
  assert.equal(baseline.points.p.pos,null);
  const parallel=landmarks.triangulate({...base,marks:{p:{left:[500,500],right:[500,500]}}});
  assert.equal(parallel.points.p.reason,'insufficient-parallax');
  const behind=landmarks.triangulate({...base,marks:{p:{left:[400,500],right:[600,500]}}});
  assert.equal(behind.points.p.pos,null);
  assert.equal(behind.rows[0].failedHypotheses['behind-or-near-camera'],1);
  const highDepth=landmarks.triangulate({...base,maxDepthM:8});
  assert.equal(highDepth.rows[0].failedHypotheses['outside-depth-range'],1);
  const unstable=landmarks.triangulate({...base,maxMPerPx:.0001});
  assert.equal(unstable.points.pivot.reason,'unstable-depth-per-pixel');
  assert.equal(unstable.points.pivot.pos,null);
  assert.ok(unstable.rows[0].closest.linearizedMPerPx>.0001);
});

test('do not average a contradictory camera, and discard it only with explicit three-view support',()=>{
  const views={left:camera(-4),nearLeft:camera(-2),nearRight:camera(2),right:camera(4)};
  const map=observations(views,[1,11,2]);map.right[0]+=70;map.right[1]+=40;
  const spec={views,marks:{p:map}};
  const strict=landmarks.triangulate(spec);
  assert.equal(strict.points.p.state,'inconsistent');
  assert.equal(strict.points.p.pos,null);
  assert.equal(strict.rows[0].closest.views.length,4);
  const tolerant=landmarks.triangulate({...spec,maxOutliers:1});
  assert.equal(tolerant.points.p.state,'fitted');
  assert.deepEqual(tolerant.points.p.pos,[1,11,2]);
  assert.deepEqual(tolerant.rows[0].rejectedViews,['right']);
  assert.ok(tolerant.rows[0].views.at(-1).errorPx>70);
  const onlyThree=landmarks.triangulate({views,marks:{p:{left:map.left,nearLeft:map.nearLeft,right:map.right}},
    maxOutliers:1});
  assert.equal(onlyThree.points.p.pos,null);
  assert.equal(onlyThree.rows[0].tests,1);
});

test('a repeated camera centre does not supply an independent vote to drop a dissenting view',()=>{
  const views={left:camera(-2),repeat:camera(-2),right:camera(2),dissent:camera(4)};
  const marks=observations(views,point);
  marks.dissent[1]+=60;
  const r=landmarks.triangulate({views,marks:{p:marks},maxOutliers:1});
  assert.equal(r.points.p.state,'inconclusive');
  assert.equal(r.points.p.pos,null);
  assert.equal(r.points.p.reason,'outlier-rejection-needs-separated-views');
  assert.equal(r.rows[0].failedHypotheses['outlier-rejection-needs-separated-views'],1);
});

test('equally supported distinct depths are left as alternatives rather than choosing a pleasing depth',()=>{
  const views={first:camera(),second:camera(.26),third:camera(-6),fourth:camera(6)};
  const near=[0,20,1],far=[0,22,1];
  const middle=(pix(views.second,near)[0]+pix(views.second,far)[0])/2;
  const marks={same:{first:pix(views.first,near),second:[middle,500],
    third:pix(views.third,near),fourth:pix(views.fourth,far)}};
  const r=landmarks.triangulate({views,marks,maxOutliers:1,maxErrorPx:1});
  assert.equal(r.points.same.state,'ambiguous');
  assert.equal(r.points.same.pos,null);
  assert.ok(r.rows[0].spreadM>1.8);
  assert.deepEqual(r.rows[0].alternatives.map(s=>s.support),[3,3]);
  assert.deepEqual(new Set(r.rows[0].alternatives.flatMap(s=>s.rejectedViews)),new Set(['third','fourth']));
});

test('page detail without omitting an unresolved mark from the overall decision',()=>{
  const marks={...base.marks,...Object.fromEntries(Array.from({length:10},(_,i)=>['p'+i,base.marks.pivot])),unknown:{left:[451,527]}};
  const first=landmarks.triangulate({...base,marks});
  assert.equal(first.state,'partial');
  assert.equal(Object.keys(first.points).length,12);
  assert.equal(first.rows.length,4);
  assert.equal(first.next,4);
  assert.equal(first.points.unknown.state,'inconclusive');
  const last=landmarks.triangulate({...base,marks,start:10});
  assert.equal(last.next,null);
  assert.equal(last.rows[1].reason,'need-two-marked-views');
  for(const x of [{...base,views:{...viewPair,left:{...viewPair.left,target:[0,10,1]}}},
    {...base,marks:{pivot:{left:[-1,2],right:[500,500]}}},{...base,limit:10}])
    assert.throws(()=>landmarks.triangulate(x),/landmarks:/);
});

test('actual disconnected MCP reconstructs a stage anchor, applies it to a draft, and retains inconsistent marks',{timeout:45_000},async()=>{
  const name='auteur-offline-landmarks-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try{
    assert.match(await ask('help',{goal:'landmarks.triangulate'}),/pixel reprojection/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:'const inputs='+JSON.stringify(base)+';'+
      'inputs.marks.disagree={left:[600,560],right:[400,460]};'+String.raw`
      const r=landmarks.triangulate(inputs);
      const spec={anchors:{floor:{pos:[0,0,0]}},
        assets:{figure:{source:"model",model:"ceramic_figure",box:{min:[-.4,-.4,0],max:[.4,.4,1.2]}}},
        props:{subject:{asset:"figure",anchor:"floor",offset:[1,0,0]}}};
      const draft=setLayout.rebase(spec,{anchor:"floor",at:r.points.pivot.pos,yawDeg:90});
      return {r,anchor:draft.plan.anchors.floor.pos,subject:draft.plan.marks.subject.pos,final:draft.plan.worldClearance};
    `});
    const result=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    claims(result.r);
    assert.equal(result.r.state,'partial');
    assert.equal(result.r.points.disagree.state,'inconsistent');
    assert.equal(result.r.points.disagree.pos,null);
    assert.deepEqual(result.anchor,point);
    assert.deepEqual(result.subject,[0,11,1]);
    assert.equal(result.final,null);
  }finally{close();}
});

test('dense long-label slates keep all point verdicts and only paginate whole detail records',()=>{
  const views=Object.fromEntries(Array.from({length:8},(_,i)=>['camera_with_a_long_calib_marker'+i,
    {...camera(i-3),fov:67.246,imageSize:[1740,1020]}]));
  const marks=Object.fromEntries(Array.from({length:12},(_,i)=>['mark_with_a_long_label_'+i,
    observations(views,[.0132*i,(123.456+.00001*i)/10,Math.sin(i/9)+1.141])]));
  let start=0,seen=[];
  do {
    const p=landmarks.triangulate({views,marks,maxOutliers:2,start});
    assert.ok(JSON.stringify(p,null,1).length<14000);
    assert.equal(p.state,'fitted');
    assert.equal(Object.keys(p.points).length,12);
    assert.ok(p.rows.every(r=>r.views.length===8));
    if(start===0) assert.equal(p.pageLimited,true);
    seen.push(...p.rows.map(r=>r.label));
    start=p.next;
  }while(start!==null);
  assert.deepEqual(seen,Object.keys(marks));
});
