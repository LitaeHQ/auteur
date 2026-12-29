import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/landmark_bounds.mjs';

const make=opts=>{
  const s={images:[]};return install({GtaError:Error,s,...opts}).globals.landmarkBounds;
};
const w=640,h=480,fov=60,f=h/(2*Math.tan(Math.PI/6)),mark=[.2,8,1.3];
const cam=(pos,rotDeg=[0,0,0],lens={fov})=>({pos,rotDeg,imageSize:[w,h],...lens});
const standard=()=>({left:cam([-1,0,0]),right:cam([1,0,0]),other:cam([0,0,.8])});
const rotate=(p,[a,b,c])=>{
  const sin=x=>Math.sin(x*Math.PI/180),cos=x=>Math.cos(x*Math.PI/180);
  const x1=p[0]*cos(b)+p[2]*sin(b),y1=p[1],z1=-p[0]*sin(b)+p[2]*cos(b);
  const x2=x1,y2=y1*cos(a)-z1*sin(a),z2=y1*sin(a)+z1*cos(a);
  return [x2*cos(c)-y2*sin(c),x2*sin(c)+y2*cos(c),z2];
};
const project=(c,p)=>{
  const d=p.map((v,i)=>v-c.pos[i]);
  const m=d=>d.reduce((s,v,i)=>s+v*(pvec[i]??0),0);
  let pvec=rotate([1,0,0],c.rotDeg);const x=m(d);
  pvec=rotate([0,1,0],c.rotDeg);const z=m(d);
  pvec=rotate([0,0,1],c.rotDeg);const y=m(d);
  const [fx,fy,cx,cy]=c.intrinsics??[f,f,w/2,h/2];
  return [cx+fx*x/z,cy-fy*y/z];
};
const fixture=(point=mark,views=standard(),error=.25,witness=2)=>({views,marks:[{
  id:'sign',observations:Object.entries(views).map(([view,c],i)=>({view,role:i<2?'fit':'witness',
    pixel:project(c,point),errorPx:i<2?error:witness})),
}]});
const assertVector=(a,b,tol)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,[a,b,tol]));

test('works in metric stereo and exposes exact analytic depth bounds rather than only a plausible center',()=>{
  const tool=make(),fit=tool.solve(fixture()),x=fit.marks[0];
  assert.equal(fit.state,'bounded');assert.equal(x.state,'bounded');assert.equal(x.witnesses[0].status,'contains_entire_fit_hull');
  assert.equal(x.reason,null);assertVector(x.point,mark,.001);
  assert.equal(fit.visualConfirmed,null);assert.equal(fit.executed,false);
  const disparity=2*f/8;
  const knownMin=2*f/(disparity+.5),knownMax=2*f/(disparity-.5);
  assertVector([x.box[0][1],x.box[1][1]],[knownMin,knownMax],1e-6);
  assert.ok(x.vertexCount>=8);
  let offset=0,all=[];
  while(offset!==null){
    const page=tool.vertices(fit,'sign',{offset,limit:2});all.push(...page.vertices);offset=page.next;
  }
  assert.equal(all.length,x.vertexCount);
  for(const a of all)for(const o of fixture().marks[0].observations.filter(a=>a.role==='fit')){
    const pp=project(standard()[o.view],a);
    assert.ok(pp.every((v,i)=>Math.abs(v-o.pixel[i])<o.errorPx+1e-5));
  }
});

test('withheld disagreements and mere overlap cannot turn into accepted landmarks; good marks stay available',()=>{
  const tool=make(),s=fixture(),bad=fixture([.4,8.5,1.5]).marks[0];
  bad.id='wrong';bad.observations[2].pixel[0]+=10;s.marks.push(bad);
  const partial=fixture([.1,10,1.7],standard(),.6,.15).marks[0];
  partial.id='littleWitness';s.marks.push(partial);
  const a=tool.solve(s);
  assert.equal(a.state,'partial');assert.equal(a.accepted,1);
  assert.equal(a.marks[1].reason,'witness_disagrees');assert.equal(a.marks[1].point,undefined);
  assert.equal(a.marks[2].reason,'witness_not_confirming');
  assert.equal(a.marks[2].witnesses[0].status,'only_partial_overlap');
  assert.throws(()=>tool.vertices(a,'wrong'),/not independently witnessed/);
  assert.throws(()=>tool.view(a,standard().other,['littleWitness']),/only select witnessed/);
});

test('a repeated camera, weak parallax, impossible fit and a depth-truncated hull are all distinct refusals',()=>{
  const tool=make(),s=fixture();
  const fake=structuredClone(s);fake.views.other=cam([-1,0,0]);fake.marks[0].observations[2].pixel=project(fake.views.other,mark);
  assert.equal(tool.solve(fake).marks[0].witnesses[0].status,'not_independent');
  const parallel=standard();parallel.right=cam([-.99,0,0]);
  assert.equal(tool.solve(fixture(mark,parallel)).marks[0].reason,'insufficient_fit_parallax');
  const conflict=fixture();conflict.marks[0].observations[1].pixel[1]+=5;
  assert.equal(tool.solve(conflict).marks[0].reason,'fit_pixel_cones_disjoint');
  const truncated=tool.solve({...s,depthM:[.12,8]});
  assert.equal(truncated.marks[0].reason,'touches_depth_guard');
  assert.equal(tool.solve({...s,maxSpanM:.01}).marks[0].reason,'mark_uncertainty_too_wide');
});

test('rotated and shifted-principal cameras preserve coordinate convention and bound all witness pixels',()=>{
  const tool=make(),spec=fixture([.4,7,1.8],{
    left:cam([-1.3,-.4,.15],[8,-6,-12],{intrinsics:[430,390,307,252]}),
    right:cam([1.2,.35,-.3],[11,4,10],{intrinsics:[450,420,344,224]}),
    other:cam([.2,-1,1.4],[2,-8,1],{intrinsics:[550,460,312,225]})},[.35,.20],2.7);
  const r=tool.solve(spec),m=r.marks[0];
  assert.equal(r.state,'bounded');assertVector(m.point,[.4,7,1.8],.004);
  const check=tool.view(r,cam([1,-3,1.6],[6,2,2]));
  const pages=tool.vertices(r,'sign',{limit:24});
  const [a,b]=check.marks[0].pixelBounds;
  for(const p of pages.vertices){
    const pp=project(cam([1,-3,1.6],[6,2,2]),p);
    assert.ok(pp.every((v,i)=>v>=a[i]-1e-5&&v<=b[i]+1e-5));
  }
});

test('new views report frame edge and behind-camera conditions without suggesting a pixel center',()=>{
  const tool=make(),r=tool.solve(fixture()),away=tool.view(r,cam([0,14,0]));
  assert.equal(away.marks[0].status,'behind_or_near');assert.equal(away.marks[0].centerPx,undefined);
  const near=tool.view(r,cam([0,7.98,0]));
  assert.equal(near.marks[0].status,'crosses_near_plane');
  const c=cam([0,0,0],[0,0,0],{intrinsics:[400,400,-10,240]});
  const edge=tool.view(r,c);
  assert.equal(edge.marks[0].status,'edge_or_outside');
  assert.ok(edge.marks[0].pixelBounds[0][0]<0&&edge.marks[0].pixelBounds[1][0]>0);
});

test('plain-data bounds and private same-script receipts are enforced',()=>{
  let session={};
  const tool=make({E:{als:{getStore:()=>session}}}),r=tool.solve(fixture());
  assert.throws(()=>tool.view({...r},standard().other),/original witnessed/);
  session={};
  assert.throws(()=>tool.vertices(r,'sign'),/this script/);
  const bad=fixture();bad.marks[0].observations[0].view={toString(){throw Error('must not run');}};
  assert.throws(()=>tool.solve(bad),/distinct named calibrated views/);
  const dup=fixture();dup.marks[0].observations[2].view='left';
  assert.throws(()=>tool.solve(dup),/distinct named/);
  const getter={...fixture()};
  Object.defineProperty(getter,'marks',{enumerable:true,get(){throw Error('must not run');}});
  assert.throws(()=>tool.solve(getter),/unexpected scope field/);
});

test('public disconnected MCP discovers three steps, works in metric stereo and reports zero game traffic',{timeout:300000},async()=>{
  const token='offline-landmark-bounds-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'landmarkBounds.solve'});
    assert.match(help.content[0].text,/landmarkBounds\.solve/);
    const r=await call('run',{code:'const m=landmarkBounds.solve('+JSON.stringify(fixture())+');'
      +' const v=landmarkBounds.view(m,'+JSON.stringify(cam([0,-2,0]))+');'
      +' const q=landmarkBounds.vertices(m,"sign",{limit:2});'
      +' return {state:m.state,mark:m.marks[0],newView:v.marks[0],total:q.total,visualConfirmed:v.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(t,/nested too deep|\(cut:/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.state,'bounded');assert.equal(v.newView.status,'in_frame');assert.equal(v.visualConfirmed,null);
    assertVector(v.mark.point,mark,.001);assert.ok(v.total>=8);
    assertVector(v.newView.centerPx,project(cam([0,-2,0]),mark),.01);
  } finally { close(); }
});
