import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {checks,install} from '../../mcp/lang/modules/projection_map.mjs';

const {projectionMap}=install({GtaError:Error}).globals;
const hero={pos:[0,0,0],target:[0,1,0],fov:90,aspect:1};
const quad=(x,y,r,b)=>[[x,y],[r,y],[r,b],[x,b]];
const fromUV=([u,v],d)=>[(2*u-1)*d,d,(1-2*v)*d];
const face=(use,bounds,d)=>({use,outline:quad(...bounds).map(p=>fromUV(p,d))});
const art={logo:quad(.2,.2,.8,.8)};
const finite=(use,d,tilt)=>({use,outline:[[-6,d-6*tilt,5],[6,d+6*tilt,5],[6,d+6*tilt,-5],[-6,d-6*tilt,-5]]});
const exact=(a,b)=>assert.ok(Math.abs(a-b)<2e-8,a+' != '+b);
const honest=r=>{
  assert.equal(r.source,'supplied');assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);assert.equal(r.worldVisibility,null);assert.equal(r.pixelEvidence,null);
};
const get=r=>r.regions[0];

test('partitions full graphic coverage into paint, front blockers, unknown overlapping planes, gaps and cropped UV',()=>{
  const s={hero,art:{logo:quad(-.1,.2,.9,.8)},surfaces:{
    wall:face('receive',[.2,0,.7,1],8),
    sign:face('block',[.4,0,.5,1],4),
    'flat-tie':face('receive',[.6,0,.65,1],8),
    behind:face('block',[.45,0,.5,1],9),
  }};
  const p=projectionMap.plan(s,{region:'logo',limit:2});
  honest(p);
  assert.equal(p.state,'partial');
  assert.deepEqual(get(p),{region:'logo',state:'partial',mapped:.35,blocked:.1,ambiguousDepth:.05,uncovered:.4,offFrame:.1,receivingFaces:['wall']});
  assert.equal(p.mesh.total,6);
  assert.equal(p.mesh.nextOffset,2);
  assert.ok(p.mesh.triangles.every(t=>t.world.every(q=>q[1]===8)));
  const next=projectionMap.plan(s,{region:'logo',offset:2,limit:8});
  assert.equal(next.mesh.nextOffset,null);
  assert.equal(next.mesh.triangles.length,4);
  const a=projectionMap.preview(s,hero);honest(a);
  exact(get(a).targetAgreement,.35);
  exact(get(a).offTargetViewArea,0);
  exact(get(a).targetInFrame,.9);
});

test('intersecting planes cut at the changing depth order; map UVs back to both precise world surfaces',()=>{
  const s={hero,art,surfaces:{left:finite('receive',6,.35),right:finite('receive',6,-.35)}};
  const p=projectionMap.plan(s,{region:'logo',limit:8});
  assert.equal(p.state,'planned');exact(get(p).mapped,1);
  assert.deepEqual(get(p).receivingFaces,['left','right']);
  assert.equal(p.mesh.total,4);
  for(const tri of p.mesh.triangles)for(const [i,w] of tri.world.entries()){
    const slope=tri.surface==='left'?.35:-.35;
    exact(w[1],6+slope*w[0]);exact(tri.depthM[i],w[1]);exact(tri.uv[i][0],.5+w[0]/(2*w[1]));exact(tri.uv[i][1],.5-w[2]/(2*w[1]));
    assert.ok(tri.surface==='left'?tri.uv[i][0]<=.500000001:tri.uv[i][0]>=.499999999);
  }
  const tri=p.mesh.triangles[0], axis=i=>tri.world.reduce((sum,w)=>sum+w[i],0)/3;
  const linear=tri.uv.reduce((sum,q)=>sum+q[0],0)/3;
  const projective=tri.uv.reduce((sum,q,i)=>sum+q[0]*tri.depthM[i],0)/tri.depthM.reduce((a,b)=>a+b,0);
  exact(projective,.5+axis(0)/(2*axis(1)));
  assert.ok(Math.abs(linear-projective)>.005);
  const reverse=projectionMap.plan({...s,surfaces:{right:s.surfaces.right,left:s.surfaces.left}},{region:'logo',limit:8});
  assert.deepEqual(reverse,p);
});

test('audit the same physical hero graphics from a side angle without repasting',()=>{
  const s={hero,art,surfaces:{
    left:face('receive',[0,0,.5,1],5),
    right:face('receive',[.5,0,1,1],9),
  }};
  const plan=projectionMap.plan(s);
  exact(get(plan).mapped,1);
  const front=projectionMap.preview(s,hero);exact(get(front).inFrameIoU,1);exact(get(front).targetAgreement,1);
  const side=projectionMap.preview(s,{...hero,pos:[2.5,0,0],target:[0,7,0]});
  honest(side);
  exact(get(side).heroMapped,1);
  assert.ok(get(side).inFrameIoU<.94 && get(side).inFrameIoU>.4);
  assert.ok(get(side).offTargetViewArea>0);
  const occluded=projectionMap.preview({...s,surfaces:{...s.surfaces,
    wing:{use:'block',outline:[[2.2,-2,4],[2.2,1,4],[2.2,1,-4],[2.2,-2,-4]]},
  }},{...hero,pos:[2.5,0,0],target:[0,7,0]});
  exact(get(occluded).heroMapped,1);
  assert.ok(get(occluded).shownViewArea<get(side).shownViewArea);
  const away=projectionMap.preview(s,{...hero,target:[0,-1,0]});
  exact(get(away).shownViewArea,0);assert.equal(get(away).bounds,null);
});

test('a nearer third surface resolves the hidden tie; near-plane and wide frustum remain finite',()=>{
  const s={hero,art,surfaces:{a:face('receive',[0,0,1,1],8),b:face('block',[0,0,1,1],8)}};
  const tie=projectionMap.plan(s);
  exact(get(tie).ambiguousDepth,1);assert.equal(tie.state,'blocked');
  const nearer=projectionMap.plan({...s,surfaces:{...s.surfaces,c:face('receive',[0,0,1,1],4)}});
  exact(get(nearer).ambiguousDepth,0);exact(get(nearer).mapped,1);
  const spanning={use:'receive',outline:[[-3,-1,5],[6,8,5],[6,8,-5],[-3,-1,-5]]};
  const near=projectionMap.plan({hero:{...hero,nearM:.1},art,surfaces:{spanning}},{region:'logo'});
  assert.equal(near.state,'planned');
  assert.ok(near.mesh.triangles.flatMap(t=>t.world).every(p=>p[1]>=.1 && Math.abs(p[1]-p[0]-2)<1e-8));
  const away=projectionMap.plan({...s,surfaces:{a:face('receive',[0,0,1,1],-.2)}});
  exact(get(away).uncovered,1);
});

test('analytic area agrees with an independent ray-grid oracle for irregular crossing, hidden and coincident rectangles',()=>{
  const models=[
    {id:'back',use:'receive',bounds:[.05,.05,.95,.8],d:11,k:.1,m:.2},
    {id:'wall',use:'receive',bounds:[.1,.1,.7,.95],d:5,k:.42,m:-.1},
    {id:'pillar',use:'block',bounds:[.35,.2,.9,.75],d:5,k:-.41,m:.13},
    {id:'edge',use:'block',bounds:[.36,.3,.44,.53],d:5,k:.42,m:-.1},
    {id:'patch',use:'receive',bounds:[.6,.02,.8,.2],d:4,k:0,m:-.41},
  ];
  const dAt=(f,u,v)=>f.d/(1-f.k*(2*u-1)-f.m*(1-2*v));
  const surfaces=Object.fromEntries(models.map(m=>[m.id,{use:m.use,
    outline:quad(...m.bounds).map(([u,v])=>fromUV([u,v],dAt(m,u,v)))}]));
  const p=projectionMap.plan({hero,surfaces,art:{logo:quad(0,0,1,1)}});
  assert.equal(p.state,'partial');
  const want={mapped:0,blocked:0,ambiguousDepth:0,uncovered:0}, n=201;
  for(let ix=0;ix<n;ix++)for(let iy=0;iy<n;iy++){
    const u=(ix+.312)/n,v=(iy+.613)/n;
    const r=models.filter(({bounds:[l,t,r,b]})=>u>=l&&u<=r&&v>=t&&v<=b)
      .map(m=>({use:m.use,d:dAt(m,u,v)})).sort((a,b)=>a.d-b.d);
    if(!r.length)want.uncovered++;
    else if(r.length>1&&Math.abs(r[1].d-r[0].d)<1e-10)want.ambiguousDepth++;
    else if(r[0].use==='receive')want.mapped++;
    else want.blocked++;
  }
  for(const [k,v] of Object.entries(want)){
    assert.ok(v>0,k);
    assert.ok(Math.abs(get(p)[k]-v/(n*n))<.005,JSON.stringify({k,model:get(p)[k],oracle:v/(n*n)}));
  }
});

test('reject nonplanar, concave, overlapping or nondata inputs; bounded work never returns a trusted partial answer',()=>{
  const s={hero,art,surfaces:{a:face('receive',[0,0,1,1],8)}};
  assert.throws(()=>projectionMap.plan({...s,surfaces:{a:{use:'receive',outline:[[-2,8,2],[2,8,2],[2,9,-2],[-2,8,-2]]}}}),/must be planar/);
  assert.throws(()=>projectionMap.plan({...s,art:{logo:[[.2,.2],[.8,.2],[.48,.5],[.8,.8],[.2,.8]]}}),/strictly convex/);
  assert.throws(()=>projectionMap.plan({...s,art:{...art,cover:quad(.4,.4,.6,.6)}}),/overlap/);
  assert.throws(()=>projectionMap.plan({...s,get art(){throw new Error('not called');}}),/enumerable data/);
  assert.throws(()=>projectionMap.plan({...s,hero:{...hero,up:[0,1,0]}}),/parallel/);
  assert.throws(()=>projectionMap.plan(s,{region:'other'}),/known region/);
  const dense={...s,maxOps:100,surfaces:Object.fromEntries(Array.from({length:12},(_,i)=>['wall-'+i,finite('receive',4+i*.3,(i-5)*.09)]))};
  for(const r of [projectionMap.plan(dense),projectionMap.preview(dense,hero)]){
    honest(r);assert.equal(r.state,'incomplete');assert.equal(r.reason,'work-budget');assert.equal(r.regions,null);assert.ok(r.work<=100);
  }
});

test('normal disconnected MCP reads supplied set faces, maps a two-depth graphic and measures the second view',{timeout:45_000},async()=>{
  const name='auteur-offline-projection-map-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args){
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try{
    assert.match(await ask('help',{goal:'projectionMap.plan'}),/frontmost regions/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:`
      const set=setLayout.plan({anchors:{axis:{pos:[0,0,0]}},
        assets:{panel:{model:"wood_display",source:"model",box:{min:[-3,-.05,-5],max:[3,.05,5]}}},
        props:{near:{asset:"panel",anchor:"axis",offset:[-3,5,0]},far:{asset:"panel",anchor:"axis",offset:[3,9,0]}}});
      const surface=role=>{
        const {box:b}=set.marks[role],{pos:p}=b.frame;
        return {use:"receive",outline:[[b.min[0],b.max[2]],[b.max[0],b.max[2]],[b.max[0],b.min[2]],[b.min[0],b.min[2]]]
          .map(([x,z])=>[p[0]+x,p[1]+b.min[1],p[2]+z])};
      };
      const hero={pos:[0,0,0],target:[0,1,0],fov:90,aspect:1};
      const s={hero,surfaces:{near:surface("near"),far:surface("far")},art:{logo:[[.25,.25],[.75,.25],[.75,.75],[.25,.75]]}};
      const plan=projectionMap.plan(s,{region:"logo",limit:8});
      const side=projectionMap.preview(s,{...hero,pos:[2.5,0,0],target:[0,7,0]});
      return {plan,side};
    `});
    const result=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    honest(result.plan);honest(result.side);
    assert.equal(result.plan.state,'planned');
    assert.equal(result.plan.mesh.total,4);
    assert.deepEqual(result.plan.regions[0].receivingFaces,['far','near']);
    assert.equal(result.side.regions[0].heroMapped,1);
    assert.ok(result.side.regions[0].inFrameIoU<.94);
    const many=await ask('run',{code:`
      const quad=(l,t,r,b)=>[[l,t],[r,t],[r,b],[l,b]], hero={pos:[0,0,0],target:[0,1,0],fov:90,aspect:1};
      const surfaces=Object.fromEntries(Array.from({length:12},(_,i)=>["receiver-long-name-"+i,{use:"receive",
        outline:quad(i/12,0,(i+1)/12,1).map(([u,v])=>[(2*u-1)*8,8,(1-2*v)*8])}]));
      const art=Object.fromEntries(Array.from({length:8},(_,i)=>["graphic-region-"+i,quad(.02,.01+i/8,.98,(i+1)/8-.01)]));
      return projectionMap.plan({hero,surfaces,art},{region:"graphic-region-7",limit:8});
    `});
    const page=JSON.parse(many.slice(many.indexOf('=> ')+3,many.lastIndexOf('\n(')));
    assert.equal(page.state,'planned');assert.equal(page.regions.length,8);
    assert.equal(page.mesh.total,24);assert.equal(page.mesh.triangles.length,8);assert.equal(page.mesh.nextOffset,8);

  }finally{close();}
});
